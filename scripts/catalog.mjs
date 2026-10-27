#!/usr/bin/env node
// Catalog feed for published skills. The catalog lists only published, verified
// artifacts: every entry pins the release tarball URL, its sha256 and the
// provenance bundle URL. The bundle ships as a release asset because the GitHub
// attestations API returns bundle: null with a compressed bundle_url and
// rate-limits unauthenticated clients to 60 requests per hour.
// Commands:
//   entry <id> <sha256>                      build one entry (stdout)
//   record <entry.json> [--catalog <path>]   upsert an entry (default ./catalog.json)
//   check [--catalog <path>]                 validate the catalog (CI gate)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseFrontmatter } from "./frontmatter.mjs";

export const SKILLS_REPO = "ExpansionX/WednesdayAI-skills";
const REQUIRED_FIELDS = ["id", "name", "description", "version", "url", "sha256", "provenanceUrl"];
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const USAGE =
  "usage: catalog.mjs entry <id> <sha256>\n" +
  "       catalog.mjs record <entry.json> [--catalog <path>]\n" +
  "       catalog.mjs check [--catalog <path>]";

export function releaseAssetUrls(id, version) {
  const base = `https://github.com/${SKILLS_REPO}/releases/download/${id}-v${version}`;
  return { url: `${base}/${id}-${version}.tgz`, provenanceUrl: `${base}/${id}-${version}.sigstore.json` };
}

export function buildEntry(root, id, sha256) {
  const skillMdPath = join(root, "skills", id, "SKILL.md");
  const pkgPath = join(root, "skills", id, "package.json");
  if (!existsSync(skillMdPath) || !existsSync(pkgPath)) {
    throw new Error(`catalog: no skills/${id} package (need SKILL.md and package.json)`);
  }
  const fm = parseFrontmatter(readFileSync(skillMdPath, "utf8"));
  if (!fm) throw new Error(`catalog: skills/${id}/SKILL.md has no frontmatter`);
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const { url, provenanceUrl } = releaseAssetUrls(id, pkg.version);
  const entry = {
    id,
    name: fm.name,
    description: fm.description,
    version: pkg.version,
    url,
    sha256,
    provenanceUrl,
  };
  const floor = pkg.wednesdayai?.minWednesdayVersion;
  if (floor !== undefined) entry.minWednesdayVersion = floor;
  return entry;
}

export function sortById(entries) {
  return [...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function canonicalize(catalog) {
  return JSON.stringify(catalog, null, 2) + "\n";
}

export function upsertEntry(catalog, entry) {
  const skills = sortById([...catalog.skills.filter((e) => e.id !== entry.id), entry]);
  return { ...catalog, skills };
}

function emptyCatalog() {
  return { version: 1, skills: [] };
}

export function checkCatalog(root, catalogPath) {
  const failures = [];
  const fail = (msg) => failures.push(msg);
  const label = (entry) => `entry "${entry?.id ?? "<none>"}"`;
  const raw = readFileSync(catalogPath, "utf8");
  let catalog;
  try {
    catalog = JSON.parse(raw);
  } catch (e) {
    fail(`catalog.json is not valid JSON: ${e.message}`);
    return failures;
  }
  if (catalog.version !== 1) fail("version must be 1");
  if (!Array.isArray(catalog.skills)) {
    fail("skills must be an array");
    return failures;
  }
  const ids = [];
  for (const entry of catalog.skills) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      fail("each skill entry must be an object");
      continue;
    }
    for (const field of REQUIRED_FIELDS) {
      if (typeof entry[field] !== "string" || !entry[field]) fail(`${label(entry)} missing field "${field}"`);
    }
    if (typeof entry.sha256 === "string" && !SHA256_PATTERN.test(entry.sha256)) {
      fail(`${label(entry)} sha256 must be 64 lowercase hex characters`);
    }
    for (const field of ["url", "provenanceUrl"]) {
      if (typeof entry[field] === "string" && entry[field]) {
        try {
          const parsed = new URL(entry[field]);
          if (parsed.protocol !== "https:") fail(`${label(entry)} ${field} must be https`);
        } catch {
          fail(`${label(entry)} ${field} must be a valid URL`);
        }
      }
    }
    if (entry.minWednesdayVersion !== undefined && (typeof entry.minWednesdayVersion !== "string" || !entry.minWednesdayVersion)) {
      fail(`${label(entry)} minWednesdayVersion must be a non-empty string when present`);
    }
    if (typeof entry.id === "string" && entry.id) {
      ids.push(entry.id);
      if (!existsSync(join(root, "skills", entry.id, "SKILL.md"))) {
        fail(`no skills/${entry.id} directory`);
      }
    }
  }
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) {
    fail(`duplicate id "${id}"`);
  }
  const canonical = canonicalize({ ...catalog, skills: sortById(catalog.skills) });
  if (raw !== canonical) fail("catalog.json is not in canonical sorted form (record rewrites it)");
  return failures;
}

function parseArgv(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--catalog") {
      const value = argv[++i];
      if (!value) return null;
      flags.catalog = value;
    } else if (argv[i].startsWith("--")) {
      return null;
    } else {
      positional.push(argv[i]);
    }
  }
  return { positional, flags };
}

export function run(argv, root = process.cwd()) {
  const parsed = parseArgv(argv);
  if (!parsed) {
    console.error(USAGE);
    return 1;
  }
  const [command, ...rest] = parsed.positional;
  const catalogPath = resolve(root, parsed.flags.catalog ?? "catalog.json");
  try {
    if (command === "entry") {
      const [id, sha256] = rest;
      if (!id || !sha256) {
        console.error(USAGE);
        return 1;
      }
      process.stdout.write(JSON.stringify(buildEntry(root, id, sha256), null, 2) + "\n");
      return 0;
    }
    if (command === "record") {
      const [entryPath] = rest;
      if (!entryPath) {
        console.error(USAGE);
        return 1;
      }
      const entry = JSON.parse(readFileSync(entryPath, "utf8"));
      if (typeof entry.id !== "string" || !entry.id) {
        console.error("catalog: entry file has no id");
        return 1;
      }
      let catalog = emptyCatalog();
      if (existsSync(catalogPath)) catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
      writeFileSync(catalogPath, canonicalize(upsertEntry(catalog, entry)));
      console.log(`catalog: recorded ${entry.id} ${entry.version ?? ""}`.trimEnd());
      return 0;
    }
    if (command === "check") {
      const failures = checkCatalog(root, catalogPath);
      if (failures.length > 0) {
        for (const failure of failures) console.error(`catalog: ${failure}`);
        return 1;
      }
      console.log("catalog: OK");
      return 0;
    }
  } catch (err) {
    console.error(`catalog: ${err.message}`);
    return 1;
  }
  console.error(USAGE);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(run(process.argv.slice(2)));
}
