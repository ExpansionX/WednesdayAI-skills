#!/usr/bin/env node
// Packs a skill into a release tarball with a single top-level directory (the
// id), which the client's resolvePackedRootDir accepts, and prints the sha256
// hex as the last line for the release workflow to capture. package.json and
// CHANGELOG.md exist only for release-please and are excluded from the tarball.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function packSkill({ root, id }) {
  const skillDir = join(root, "skills", id);
  if (!existsSync(join(skillDir, "SKILL.md"))) {
    throw new Error(`pack-skill: no skills/${id}/SKILL.md`);
  }
  let version;
  try {
    version = JSON.parse(readFileSync(join(skillDir, "package.json"), "utf8")).version;
  } catch {
    throw new Error(`pack-skill: skills/${id}/package.json is not valid JSON`);
  }
  if (typeof version !== "string" || !version) {
    throw new Error(`pack-skill: skills/${id}/package.json has no version`);
  }
  const staging = join(root, "staging");
  rmSync(staging, { recursive: true, force: true });
  const stageDir = join(staging, id);
  mkdirSync(stageDir, { recursive: true });
  cpSync(skillDir, stageDir, {
    recursive: true,
    filter: (src) => {
      const base = basename(src);
      return base !== "package.json" && base !== "CHANGELOG.md";
    },
  });
  const dist = join(root, "dist");
  mkdirSync(dist, { recursive: true });
  const tgzPath = join(dist, `${id}-${version}.tgz`);
  execFileSync("tar", ["-czf", tgzPath, "-C", staging, id]);
  const sha256 = createHash("sha256").update(readFileSync(tgzPath)).digest("hex");
  return { tgzPath, version, sha256 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const id = process.argv[2];
    if (!id) {
      console.error("usage: pack-skill.mjs <id>");
      process.exit(1);
    }
    const { tgzPath, sha256 } = packSkill({ root: process.cwd(), id });
    console.log(relative(process.cwd(), tgzPath));
    console.log(sha256);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
