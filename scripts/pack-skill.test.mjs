import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { packSkill } from "./pack-skill.mjs";

const packScript = join(dirname(fileURLToPath(import.meta.url)), "pack-skill.mjs");

function tempRoot() {
  return mkdtempSync(join(tmpdir(), "wai-pack-skill-test-"));
}

function writeSkill(root, id) {
  const dir = join(root, "skills", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), `---\nname: ${id}\ndescription: Test skill.\n---\n\n# body\n`);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: id, version: "0.1.0", private: true }, null, 2) + "\n",
  );
  writeFileSync(join(dir, "CHANGELOG.md"), "# changelog\n");
  writeFileSync(join(dir, "EXTRA.md"), "extra\n");
}

test("packSkill produces a single-top-level-dir tarball without packaging files", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck");
    const { tgzPath, version, sha256 } = packSkill({ root, id: "healthcheck" });
    assert.equal(version, "0.1.0");
    assert.equal(tgzPath, join(root, "dist", "healthcheck-0.1.0.tgz"));
    assert.ok(existsSync(tgzPath));
    const entries = execFileSync("tar", ["-tzf", tgzPath], { encoding: "utf8" }).trim().split("\n");
    for (const entry of entries) {
      assert.ok(entry.startsWith("healthcheck/"), `unexpected top-level entry: ${entry}`);
      assert.ok(!entry.endsWith("/package.json"));
      assert.ok(!entry.endsWith("/CHANGELOG.md"));
    }
    assert.ok(entries.some((e) => e === "healthcheck/SKILL.md"));
    assert.ok(entries.some((e) => e === "healthcheck/EXTRA.md"));
    assert.equal(sha256, createHash("sha256").update(readFileSync(tgzPath)).digest("hex"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the CLI prints the tarball path and the sha256 as the last line", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck");
    const res = spawnSync("node", [packScript, "healthcheck"], { cwd: root, encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
    const lines = res.stdout.trim().split("\n");
    assert.equal(lines[0], "dist/healthcheck-0.1.0.tgz");
    assert.match(lines[lines.length - 1], /^[0-9a-f]{64}$/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("packing a skill without SKILL.md fails", () => {
  const root = tempRoot();
  try {
    mkdirSync(join(root, "skills", "empty"), { recursive: true });
    writeFileSync(join(root, "skills", "empty", "package.json"), JSON.stringify({ name: "empty", version: "0.0.0" }));
    const res = spawnSync("node", [packScript, "empty"], { cwd: root, encoding: "utf8" });
    assert.equal(res.status, 1);
    assert.match(res.stderr, /no skills\/empty\/SKILL\.md/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("repacking clears stale staging content", () => {
  const root = tempRoot();
  try {
    writeSkill(root, "healthcheck");
    packSkill({ root, id: "healthcheck" });
    const stale = join(root, "staging", "healthcheck", "STALE.md");
    writeFileSync(stale, "stale\n");
    packSkill({ root, id: "healthcheck" });
    assert.ok(!existsSync(stale));
    const entries = execFileSync(
      "tar",
      ["-tzf", join(root, "dist", "healthcheck-0.1.0.tgz")],
      { encoding: "utf8" },
    ).trim().split("\n");
    assert.ok(!entries.includes("healthcheck/STALE.md"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
