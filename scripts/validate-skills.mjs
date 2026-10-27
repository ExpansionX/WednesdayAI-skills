#!/usr/bin/env node
// Validates every skills/<id> package: SKILL.md frontmatter identity and
// description, plus a private package.json carrying the release version and
// the optional WednesdayAI compatibility floor. package.json exists only for
// release-please; it is never published and is excluded from the tarball.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseFrontmatter } from "./frontmatter.mjs";

const FLOOR_PATTERN = /^>=\d+\.\d+\.\d+$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+/;

export function validateSkills(root) {
  const failures = [];
  const skillsDir = join(root, "skills");
  if (!existsSync(skillsDir)) {
    failures.push("no skills/ directory found");
    return failures;
  }
  const ids = readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => d.name);
  if (ids.length === 0) {
    failures.push("no skill directories under skills/");
    return failures;
  }
  for (const id of ids) {
    const skillMdPath = join(skillsDir, id, "SKILL.md");
    if (!existsSync(skillMdPath)) {
      failures.push(`${id}/SKILL.md missing`);
    } else {
      const fm = parseFrontmatter(readFileSync(skillMdPath, "utf8"));
      if (!fm) {
        failures.push(`${id}/SKILL.md: no frontmatter block`);
      } else {
        if (fm.name !== id) {
          failures.push(`${id}/SKILL.md: frontmatter name "${fm.name}" != directory "${id}"`);
        }
        if (typeof fm.description !== "string" || !fm.description) {
          failures.push(`${id}/SKILL.md: missing description`);
        }
      }
    }
    const pkgPath = join(skillsDir, id, "package.json");
    if (!existsSync(pkgPath)) {
      failures.push(`${id}/package.json missing`);
      continue;
    }
    let pkg;
    try {
      pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    } catch (e) {
      failures.push(`${id}/package.json is not valid JSON: ${e.message}`);
      continue;
    }
    if (pkg.name !== id) {
      failures.push(`${id}/package.json name "${pkg.name}" != "${id}"`);
    }
    if (pkg.private !== true) {
      failures.push(`${id}/package.json must have private: true (it is never published)`);
    }
    if (typeof pkg.version !== "string" || !VERSION_PATTERN.test(pkg.version)) {
      failures.push(`${id}/package.json version must be a semver string`);
    }
    const floor = pkg.wednesdayai?.minWednesdayVersion;
    if (floor !== undefined && (typeof floor !== "string" || !FLOOR_PATTERN.test(floor))) {
      failures.push(`${id}/package.json wednesdayai.minWednesdayVersion must match >=x.y.z`);
    }
  }
  return failures;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const failures = validateSkills(process.cwd());
  if (failures.length > 0) {
    for (const failure of failures) console.error(`validate-skills: ${failure}`);
    process.exit(1);
  }
  const count = readdirSync(join(process.cwd(), "skills"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".")).length;
  console.log(`validate-skills: OK (${count} skill(s))`);
  process.exit(0);
}
