import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  check,
  checkCatalogEntry,
  loadRepo,
  pack,
  pending,
  releaseUrls,
  upsertEntry,
} from "./catalog.mjs";

const SCRIPT = fileURLToPath(new URL("./catalog.mjs", import.meta.url));

function fixture(skills, versions, catalog = { version: 1, skills: [] }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "skills-catalog-"));
  for (const [id, files] of Object.entries(skills)) {
    for (const [rel, body] of Object.entries(files)) {
      const file = path.join(root, "skills", id, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
    }
  }
  fs.writeFileSync(path.join(root, "versions.json"), JSON.stringify(versions));
  fs.writeFileSync(path.join(root, "catalog.json"), JSON.stringify(catalog));
  return root;
}

const skillMd = (name, description = "Does a thing.") =>
  `---\nname: ${name}\ndescription: ${description}\nmetadata:\n  { "openclaw": { "emoji": "x", }, }\n---\n\n# ${name}\n`;

test("check passes a well-formed repo", () => {
  const root = fixture({ alpha: { "SKILL.md": skillMd("alpha") } }, { alpha: "1.0.0" });
  assert.deepEqual(check(loadRepo(root)), []);
});

test("check reports layouts core would refuse to install", () => {
  const root = fixture(
    {
      alpha: { "SKILL.md": skillMd("beta") },
      gamma: { "SKILL.md": skillMd("gamma"), "NOTES.md": "x", "sub/SKILL.md": skillMd("sub") },
      delta: { "README.md": "no skill" },
    },
    { alpha: "1.0.0", gamma: "1.0.0", ghost: "1.0.0" },
  );
  const errors = check(loadRepo(root)).join("\n");
  assert.match(errors, /alpha: frontmatter name "beta"/);
  assert.match(errors, /gamma: root Markdown NOTES\.md/);
  assert.match(errors, /gamma: nested sub\/SKILL\.md/);
  assert.match(errors, /delta: missing SKILL\.md/);
  assert.match(errors, /delta: versions\.json has no valid version/);
  assert.match(errors, /versions\.json: ghost has no skills\/ghost/);
});

test("catalog entries follow core's rules", () => {
  const good = {
    id: "alpha",
    name: "alpha",
    description: "d",
    version: "1.0.0",
    ...releaseUrls("alpha", "1.0.0"),
    sha256: "a".repeat(64),
  };
  assert.deepEqual(checkCatalogEntry(good), []);
  assert.match(checkCatalogEntry({ ...good, sha256: "A".repeat(64) }).join(), /sha256/);
  assert.match(checkCatalogEntry({ ...good, url: "http://x/y.tgz" }).join(), /url must be an https URL/);
  assert.match(checkCatalogEntry({ ...good, version: "../1" }).join(), /invalid version/);
  assert.match(checkCatalogEntry({ ...good, minWednesdayVersion: "~1.0.0" }).join(), /minWednesday/);
});

test("pending lists versions not yet released or not yet pinned", () => {
  const pinned = (id, version) => ({
    id,
    name: id,
    description: "d",
    version,
    ...releaseUrls(id, version),
    sha256: "a".repeat(64),
  });
  const root = fixture(
    {
      alpha: { "SKILL.md": skillMd("alpha") },
      beta: { "SKILL.md": skillMd("beta") },
      gamma: { "SKILL.md": skillMd("gamma") },
    },
    { alpha: "1.0.0", beta: "1.1.0", gamma: "1.0.0" },
    { version: 1, skills: [pinned("alpha", "1.0.0"), pinned("beta", "1.0.0")] },
  );
  assert.deepEqual(pending(loadRepo(root), ["alpha-v1.0.0", "beta-v1.0.0", "gamma-v1.0.0"]), [
    { id: "beta", version: "1.1.0", tag: "beta-v1.1.0" },
    { id: "gamma", version: "1.0.0", tag: "gamma-v1.0.0" },
  ]);
});

const gnuTar = (() => {
  try {
    return execFileSync("tar", ["--version"], { encoding: "utf8" }).includes("GNU tar");
  } catch {
    return false;
  }
})();

test("pack is byte-identical across runs and roots the tarball at <id>/", { skip: !gnuTar && "needs GNU tar" }, () => {
  const root = fixture(
    { alpha: { "SKILL.md": skillMd("alpha"), "references/a.md": "ref" } },
    { alpha: "2.0.0" },
  );
  const repo = loadRepo(root);
  const a = pack(repo, "alpha", path.join(root, "out-a"));
  fs.utimesSync(path.join(root, "skills/alpha/SKILL.md"), new Date(), new Date(2001, 1, 1));
  const b = pack(repo, "alpha", path.join(root, "out-b"));
  assert.equal(a.sha256, b.sha256);
  assert.equal(path.basename(a.file), "alpha-2.0.0.tgz");
  const listing = execFileSync("tar", ["-tzf", a.file], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(listing, ["alpha/", "alpha/SKILL.md", "alpha/references/", "alpha/references/a.md"]);
});

test("upsertEntry pins the released artifact, not the checkout", () => {
  // The checkout has moved on to beta 1.3.0; the release being pinned is 1.2.0.
  const root = fixture(
    { alpha: { "SKILL.md": skillMd("alpha") }, beta: { "SKILL.md": skillMd("beta", "Newer.") } },
    { alpha: "1.0.0", beta: "1.3.0" },
  );
  const repo = loadRepo(root);
  const released = skillMd("beta", "Beta skill.");
  upsertEntry(repo, { id: "beta", version: "1.2.0", sha256: "b".repeat(64), skillMd: released });
  upsertEntry(repo, { id: "alpha", version: "1.0.0", sha256: "a".repeat(64), skillMd: skillMd("alpha") });
  upsertEntry(repo, { id: "beta", version: "1.2.0", sha256: "c".repeat(64), skillMd: released });
  assert.deepEqual(
    repo.catalog.skills.map((e) => [e.id, e.sha256[0]]),
    [
      ["alpha", "a"],
      ["beta", "c"],
    ],
  );
  const beta = repo.catalog.skills[1];
  assert.equal(beta.description, "Beta skill.");
  assert.equal(
    beta.url,
    "https://github.com/ExpansionX/WednesdayAI-skills/releases/download/beta-v1.2.0/beta-1.2.0.tgz",
  );
  assert.equal(
    beta.provenanceUrl,
    "https://github.com/ExpansionX/WednesdayAI-skills/releases/download/beta-v1.2.0/beta-1.2.0.sigstore.json",
  );
  assert.throws(
    () => upsertEntry(repo, { id: "alpha", version: "1.0.0", sha256: "short", skillMd: skillMd("alpha") }),
    /sha256/,
  );
  assert.throws(
    () => upsertEntry(repo, { id: "alpha", version: "1.0.0", sha256: "a".repeat(64), skillMd: released }),
    /named "beta"/,
  );
});

test("the CLI check passes on this repo tree", () => {
  const out = execFileSync("node", [SCRIPT, "check"], { encoding: "utf8" });
  assert.match(out, /catalog check: \d+ skills/);
});
