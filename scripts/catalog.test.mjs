import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const catalogScript = join(dirname(fileURLToPath(import.meta.url)), "catalog.mjs");

function tempRoot() {
  return mkdtempSync(join(tmpdir(), "wai-skill-catalog-test-"));
}

function writeSkill(root, id, { minWednesdayVersion = ">=0.5.0", version = "0.1.0" } = {}) {
  const dir = join(root, "skills", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "SKILL.md"),
    `---\nname: ${id}\ndescription: ${id} test skill.\n---\n\n# body\n`,
  );
  const pkg = { name: id, version, private: true };
  if (minWednesdayVersion) {
    pkg.wednesdayai = { minWednesdayVersion };
  }
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
}

function writeCatalog(root, catalog) {
  writeFileSync(join(root, "catalog.json"), JSON.stringify(catalog, null, 2) + "\n");
}

function entryFor(id, overrides = {}) {
  return {
    id,
    name: `${id} test skill.`,
    description: `${id} test skill.`,
    version: "0.1.0",
    url: `https://github.com/ExpansionX/WednesdayAI-skills/releases/download/${id}-v0.1.0/${id}-0.1.0.tgz`,
    sha256: "a".repeat(64),
    provenanceUrl: `https://github.com/ExpansionX/WednesdayAI-skills/releases/download/${id}-v0.1.0/${id}-0.1.0.sigstore.json`,
    ...overrides,
  };
}

function writeEntryFile(root, name, entry) {
  writeFileSync(join(root, name), JSON.stringify(entry, null, 2) + "\n");
}

function runScript(root, args) {
  return spawnSync("node", [catalogScript, ...args], { cwd: root, encoding: "utf8" });
}

test("entry emits the pinned release fields and the compat floor", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck");
    const res = runScript(root, ["entry", "healthcheck", "b".repeat(64)]);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(JSON.parse(res.stdout), {
      id: "healthcheck",
      name: "healthcheck",
      description: "healthcheck test skill.",
      version: "0.1.0",
      url: "https://github.com/ExpansionX/WednesdayAI-skills/releases/download/healthcheck-v0.1.0/healthcheck-0.1.0.tgz",
      sha256: "b".repeat(64),
      provenanceUrl:
        "https://github.com/ExpansionX/WednesdayAI-skills/releases/download/healthcheck-v0.1.0/healthcheck-0.1.0.sigstore.json",
      minWednesdayVersion: ">=0.5.0",
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("entry omits minWednesdayVersion when the package has none", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck", { minWednesdayVersion: null });
    const res = runScript(root, ["entry", "healthcheck", "b".repeat(64)]);
    assert.equal(res.status, 0, res.stderr);
    const entry = JSON.parse(res.stdout);
    assert.ok(!("minWednesdayVersion" in entry));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("record upserts by id and writes canonical sorted form", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "beta");
    writeSkill(root, "alpha");
    writeCatalog(root, { version: 1, skills: [entryFor("beta"), entryFor("alpha")] });
    writeEntryFile(root, "entry.json", entryFor("beta", { version: "0.2.0", name: "beta test skill." }));
    let res = runScript(root, ["record", "entry.json"]);
    assert.equal(res.status, 0, res.stderr);
    let catalog = JSON.parse(readFileSync(join(root, "catalog.json"), "utf8"));
    assert.deepEqual(catalog.skills.map((e) => e.id), ["alpha", "beta"]);
    assert.equal(catalog.skills[1].version, "0.2.0");

    writeSkill(root, "gamma", { minWednesdayVersion: null });
    const gamma = entryFor("gamma");
    delete gamma.minWednesdayVersion;
    writeEntryFile(root, "entry.json", gamma);
    res = runScript(root, ["record", "entry.json"]);
    assert.equal(res.status, 0, res.stderr);
    catalog = JSON.parse(readFileSync(join(root, "catalog.json"), "utf8"));
    assert.deepEqual(catalog.skills.map((e) => e.id), ["alpha", "beta", "gamma"]);
    assert.equal(readFileSync(join(root, "catalog.json"), "utf8"), JSON.stringify(catalog, null, 2) + "\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("record targets an explicit catalog path with --catalog", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "alpha");
    writeEntryFile(root, "entry.json", entryFor("alpha"));
    const res = runScript(root, ["record", "entry.json", "--catalog", "other-catalog.json"]);
    assert.equal(res.status, 0, res.stderr);
    const catalog = JSON.parse(readFileSync(join(root, "other-catalog.json"), "utf8"));
    assert.deepEqual(catalog.skills.map((e) => e.id), ["alpha"]);
    let missing = false;
    try {
      readFileSync(join(root, "catalog.json"), "utf8");
    } catch {
      missing = true;
    }
    assert.ok(missing);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("record and check accept an absolute --catalog path", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "alpha");
    const outCatalog = join(mkdtempSync(join(tmpdir(), "wai-skill-catalog-abs-")), "catalog.json");
    writeEntryFile(root, "entry.json", entryFor("alpha"));
    let res = runScript(root, ["record", "entry.json", "--catalog", outCatalog]);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(JSON.parse(readFileSync(outCatalog, "utf8")).skills.map((e) => e.id), ["alpha"]);
    res = runScript(root, ["check", "--catalog", outCatalog]);
    assert.equal(res.status, 0, res.stderr);
    rmSync(dirname(outCatalog), { recursive: true, force: true });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("check fails on a non-hex sha256", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "alpha");
    writeCatalog(root, { version: 1, skills: [entryFor("alpha", { sha256: "Z".repeat(64) })] });
    const res = runScript(root, ["check"]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /sha256 must be 64 lowercase hex/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("check fails on a non-https url", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "alpha");
    writeCatalog(root, {
      version: 1,
      skills: [entryFor("alpha", { url: "http://github.com/ExpansionX/WednesdayAI-skills/releases/download/x" })],
    });
    const res = runScript(root, ["check"]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /https/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("check fails when the skill directory is gone", () => {
  const root = tempRoot();
  try {
    writeCatalog(root, { version: 1, skills: [entryFor("gone")] });
    const res = runScript(root, ["check"]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /no skills\/gone directory/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("check fails on non-canonical order", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "alpha");
    writeSkill(root, "beta");
    writeCatalog(root, { version: 1, skills: [entryFor("beta"), entryFor("alpha")] });
    const res = runScript(root, ["check"]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /canonical/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("check passes on a pinned catalog", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck");
    writeCatalog(root, { version: 1, skills: [entryFor("healthcheck")] });
    const res = runScript(root, ["check"]);
    assert.equal(res.status, 0, res.stderr);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
