#!/usr/bin/env node
// Skills catalog tooling. Core (src/agents/skills/catalog.ts) reads catalog.json from main and
// installs a skill only when its tarball matches the pinned sha256 and carries a Sigstore
// provenance bundle signed by .github/workflows/release.yml@refs/heads/main.
//
//   node scripts/catalog.mjs check                 validate skills/, versions.json, catalog.json
//   node scripts/catalog.mjs pending <tags-file>   JSON list of {id, version, tag} not yet released
//                                                  or not yet pinned in catalog.json
//   node scripts/catalog.mjs pack <id> <out-dir>   deterministic <id>-<version>.tgz; prints JSON
//   node scripts/catalog.mjs entry <id> <version> <sha256> <SKILL.md>
//                                                  upsert the catalog.json entry for <id> from
//                                                  the released tarball's own SKILL.md
// pack needs GNU tar (macOS: brew install gnu-tar, then put gtar first on PATH as tar).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

export const REPO = "ExpansionX/WednesdayAI-skills";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Same rules as core src/agents/skills/catalog.ts: one bad entry drops the whole feed there.
const SKILL_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;
const MIN_VERSION_RE = /^>=\d+\.\d+\.\d+$/;

export function readFrontmatter(markdown) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (!match) {
    return null;
  }
  const data = parseYaml(match[1]);
  return data && typeof data === "object" ? data : null;
}

export function tagFor(id, version) {
  return `${id}-v${version}`;
}

export function releaseUrls(id, version) {
  const base = `https://github.com/${REPO}/releases/download/${tagFor(id, version)}`;
  return {
    url: `${base}/${id}-${version}.tgz`,
    provenanceUrl: `${base}/${id}-${version}.sigstore.json`,
  };
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function loadRepo(root = ROOT) {
  const skillsDir = path.join(root, "skills");
  const ids = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .toSorted();
  return {
    root,
    skillsDir,
    ids,
    versions: readJson(path.join(root, "versions.json")),
    catalog: readJson(path.join(root, "catalog.json")),
  };
}

function listFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

export function checkSkillDir(skillsDir, id) {
  const errors = [];
  const dir = path.join(skillsDir, id);
  if (!SKILL_ID_RE.test(id)) {
    errors.push(`${id}: directory name is not a valid skill id`);
  }
  const skillMd = path.join(dir, "SKILL.md");
  if (!fs.existsSync(skillMd)) {
    return [...errors, `${id}: missing SKILL.md`];
  }
  let fm = null;
  try {
    fm = readFrontmatter(fs.readFileSync(skillMd, "utf8"));
  } catch (err) {
    return [...errors, `${id}: SKILL.md frontmatter is not valid YAML: ${err.message}`];
  }
  if (!fm) {
    return [...errors, `${id}: SKILL.md has no frontmatter`];
  }
  if (fm.name !== id) {
    errors.push(`${id}: frontmatter name "${fm.name}" must equal the directory name`);
  }
  if (typeof fm.description !== "string" || fm.description.trim() === "") {
    errors.push(`${id}: frontmatter description is missing`);
  }
  // Core verifies a tarball by loading it: the stage root must hold exactly one skill.
  // Extra root Markdown or a nested SKILL.md loads as a second skill and fails the install.
  for (const file of listFiles(dir)) {
    const rel = path.relative(dir, file);
    if (rel !== "SKILL.md" && path.basename(rel) === "SKILL.md") {
      errors.push(`${id}: nested ${rel} would load as a second skill`);
    }
    if (!rel.includes(path.sep) && rel.endsWith(".md") && rel !== "SKILL.md") {
      errors.push(`${id}: root Markdown ${rel} would load as a second skill; move it to references/`);
    }
  }
  return errors;
}

export function checkCatalogEntry(entry) {
  const errors = [];
  const id = entry?.id;
  if (typeof id !== "string" || !SKILL_ID_RE.test(id)) {
    return [`catalog: invalid id ${JSON.stringify(id)}`];
  }
  for (const key of ["name", "description"]) {
    if (typeof entry[key] !== "string" || entry[key].length === 0) {
      errors.push(`catalog ${id}: ${key} is empty`);
    }
  }
  if (typeof entry.version !== "string" || !VERSION_RE.test(entry.version)) {
    errors.push(`catalog ${id}: invalid version`);
  }
  if (typeof entry.sha256 !== "string" || !SHA256_RE.test(entry.sha256)) {
    errors.push(`catalog ${id}: sha256 must be 64 lowercase hex`);
  }
  for (const key of ["url", "provenanceUrl"]) {
    let ok = false;
    try {
      ok = new URL(entry[key]).protocol === "https:";
    } catch {
      ok = false;
    }
    if (!ok) {
      errors.push(`catalog ${id}: ${key} must be an https URL`);
    }
  }
  if (entry.minWednesdayVersion !== undefined && !MIN_VERSION_RE.test(entry.minWednesdayVersion)) {
    errors.push(`catalog ${id}: minWednesdayVersion must look like >=x.y.z`);
  }
  return errors;
}

export function check(repo) {
  const errors = [];
  for (const id of repo.ids) {
    errors.push(...checkSkillDir(repo.skillsDir, id));
    const version = repo.versions[id];
    if (typeof version !== "string" || !VERSION_RE.test(version)) {
      errors.push(`${id}: versions.json has no valid version`);
    }
  }
  for (const id of Object.keys(repo.versions)) {
    if (!repo.ids.includes(id)) {
      errors.push(`versions.json: ${id} has no skills/${id} directory`);
    }
  }
  const { catalog } = repo;
  if (typeof catalog?.version !== "number" || catalog.version < 1 || !Array.isArray(catalog.skills)) {
    errors.push("catalog.json: expected { version: >=1, skills: [] }");
    return errors;
  }
  const seen = new Set();
  for (const entry of catalog.skills) {
    errors.push(...checkCatalogEntry(entry));
    if (seen.has(entry.id)) {
      errors.push(`catalog ${entry.id}: listed twice`);
    }
    seen.add(entry.id);
    if (!repo.ids.includes(entry.id)) {
      errors.push(`catalog ${entry.id}: no skills/${entry.id} directory`);
    }
  }
  return errors;
}

// A version is pending until it is both released and pinned: a run that released a skill but
// failed before the catalog write-back is picked up again by the next run.
export function pending(repo, existingTags) {
  const tags = new Set(existingTags);
  const pinned = new Map(repo.catalog.skills.map((e) => [e.id, e.version]));
  return repo.ids
    .map((id) => ({ id, version: repo.versions[id], tag: tagFor(id, repo.versions[id]) }))
    .filter((row) => !tags.has(row.tag) || pinned.get(row.id) !== row.version);
}

// Byte-identical output for the same tree: sorted entries, fixed mtime and owner, no gzip
// timestamp. Root directory is <id>/, which core's resolvePackedRootDir accepts.
export function pack(repo, id, outDir) {
  const version = repo.versions[id];
  if (!version) {
    throw new Error(`${id}: not in versions.json`);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(path.resolve(outDir), `${id}-${version}.tgz`);
  const tar = execFileSync(
    "tar",
    [
      "--sort=name",
      "--mtime=1980-01-01 00:00:00Z",
      "--owner=0",
      "--group=0",
      "--numeric-owner",
      "--format=posix",
      "--pax-option=exthdr.name=%d/PaxHeaders/%f,delete=atime,delete=ctime",
      "-cf",
      "-",
      "-C",
      repo.skillsDir,
      id,
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  const gz = execFileSync("gzip", ["-n", "-9"], { input: tar, maxBuffer: 64 * 1024 * 1024 });
  fs.writeFileSync(file, gz);
  const sha256 = createHash("sha256").update(gz).digest("hex");
  return { id, version, file, sha256, bytes: gz.length };
}

// version and skillMd come from the released artifact, never from the checkout: main may have
// moved on (or dropped the skill) since the release was built.
export function upsertEntry(repo, { id, version, sha256, skillMd }) {
  const fm = readFrontmatter(skillMd);
  if (fm?.name !== id) {
    throw new Error(`${id}: released SKILL.md is named "${fm?.name}"`);
  }
  const entry = {
    id,
    name: id,
    description: String(fm.description).trim(),
    version,
    ...releaseUrls(id, version),
    sha256,
  };
  const problems = checkCatalogEntry(entry);
  if (problems.length > 0) {
    throw new Error(problems.join("\n"));
  }
  const skills = repo.catalog.skills.filter((e) => e.id !== id);
  skills.push(entry);
  skills.sort((a, b) => a.id.localeCompare(b.id));
  repo.catalog = { ...repo.catalog, skills };
  return entry;
}

function main(argv) {
  const [command, ...args] = argv;
  const repo = loadRepo();
  switch (command) {
    case "check": {
      const errors = check(repo);
      for (const e of errors) {
        console.error(`catalog check: ${e}`);
      }
      if (errors.length > 0) {
        process.exit(1);
      }
      console.log(`catalog check: ${repo.ids.length} skills, ${repo.catalog.skills.length} catalogued`);
      return;
    }
    case "pending": {
      const tags = args[0] ? fs.readFileSync(args[0], "utf8").split(/\s+/).filter(Boolean) : [];
      console.log(JSON.stringify(pending(repo, tags)));
      return;
    }
    case "pack": {
      const [id, outDir] = args;
      console.log(JSON.stringify(pack(repo, id, outDir ?? "dist")));
      return;
    }
    case "entry": {
      const [id, version, sha256, skillMdPath] = args;
      const skillMd = fs.readFileSync(skillMdPath, "utf8");
      const entry = upsertEntry(repo, { id, version, sha256, skillMd });
      writeJson(path.join(repo.root, "catalog.json"), repo.catalog);
      console.log(`${entry.id}@${entry.version}`);
      return;
    }
    default:
      console.error("usage: catalog.mjs check | pending <tags-file> | pack <id> <out-dir> | entry <id> <version> <sha256> <SKILL.md>");
      process.exit(2);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
