#!/usr/bin/env node
// Copies the Sigstore bundle actions/attest wrote to the release asset path core downloads.
// Core (src/infra/provenance.ts) needs one JSON bundle with a DSSE envelope; the action may
// write JSON Lines, so keep the first bundle and fail closed on anything else.
import fs from "node:fs";

const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error("usage: write-bundle.mjs <bundle-path> <out.sigstore.json>");
  process.exit(2);
}
const text = fs.readFileSync(from, "utf8").trim();
let bundle;
try {
  bundle = JSON.parse(text);
} catch {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  if (lines.length !== 1) {
    console.error(`write-bundle: expected one bundle, found ${lines.length} lines`);
    process.exit(1);
  }
  bundle = JSON.parse(lines[0]);
}
if (!bundle?.dsseEnvelope?.payload || !String(bundle.mediaType ?? "").startsWith("application/vnd.dev.sigstore.bundle")) {
  console.error("write-bundle: not a Sigstore bundle with a DSSE envelope");
  process.exit(1);
}
fs.writeFileSync(to, `${JSON.stringify(bundle)}\n`);
