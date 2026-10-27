import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const validateScript = join(dirname(fileURLToPath(import.meta.url)), "validate-skills.mjs");

function tempRoot() {
  return mkdtempSync(join(tmpdir(), "wai-validate-skills-test-"));
}

function writeSkill(root, id, { skillMd, pkg }) {
  const dir = join(root, "skills", id);
  mkdirSync(dir, { recursive: true });
  if (skillMd !== null) {
    writeFileSync(join(dir, "SKILL.md"), skillMd);
  }
  if (pkg !== null) {
    writeFileSync(join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
  }
}

const goodSkillMd = "---\nname: healthcheck\ndescription: Checks the host.\n---\n\n# body\n";
const goodPkg = {
  name: "healthcheck",
  version: "0.0.0",
  private: true,
  description: "Checks the host.",
  wednesdayai: { minWednesdayVersion: ">=0.5.0" },
};

function runScript(root) {
  return spawnSync("node", [validateScript], { cwd: root, encoding: "utf8" });
}

test("a valid skill passes", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck", { skillMd: goodSkillMd, pkg: goodPkg });
    const res = runScript(root);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /OK \(1 skill/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("frontmatter name must match the directory", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck", {
      skillMd: "---\nname: other\ndescription: Checks the host.\n---\n",
      pkg: goodPkg,
    });
    const res = runScript(root);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /name "other" != directory "healthcheck"/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a missing or empty description fails", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck", { skillMd: "---\nname: healthcheck\n---\n", pkg: goodPkg });
    const res = runScript(root);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /missing description/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("package.json must carry the id, private and a version", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck", { skillMd: goodSkillMd, pkg: null });
    let res = runScript(root);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /package.json missing/);

    writeSkill(root, "healthcheck", {
      skillMd: goodSkillMd,
      pkg: { name: "other", version: "0.0.0", private: false },
    });
    res = runScript(root);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /name "other" != "healthcheck"/);
    assert.match(res.stderr, /private: true/);

    writeSkill(root, "healthcheck", {
      skillMd: goodSkillMd,
      pkg: { name: "healthcheck", private: true },
    });
    res = runScript(root);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /version must be a semver string/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("minWednesdayVersion must match >=x.y.z", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck", {
      skillMd: goodSkillMd,
      pkg: { ...goodPkg, wednesdayai: { minWednesdayVersion: "0.5.0" } },
    });
    const res = runScript(root);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /must match >=x\.y\.z/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a repo without skills/ fails", () => {
  const root = tempRoot();
  try {
    const res = runScript(root);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /no skills\/ directory found/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
