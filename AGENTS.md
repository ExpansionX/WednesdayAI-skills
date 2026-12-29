# AGENTS.md

Installable skills for WednesdayAI (https://github.com/ExpansionX/WednesdayAI-core). Each skill
is a folder under `skills/<id>/` with a `SKILL.md`. Core installs them with
`wednesdayai skills install <id>` from `catalog.json` on `main`, after checking the tarball's
sha256 and a Sigstore provenance bundle signed by `.github/workflows/release.yml@refs/heads/main`
(core: `src/agents/skills/catalog.ts`, `src/agents/skills/catalog-install.ts`).

Skills that belong to a plugin ship inside that plugin's package, not here. Skills about running
WednesdayAI itself (`wednesdayai`, `wednesdayai-<feature>`) ship bundled with core.

## How we build

Build the smallest version that works, ship it, then improve it from real use. Don't add limits,
locks, warnings or approval steps David didn't ask for. Only something David asked for that
doesn't work, or a likely data loss, leak or injury, holds up a release. Every other concern is
one line in the Shohin backlog. Children's safety in Pebble and Pip stays as David set it.

## Layout

- `skills/<id>/SKILL.md` plus optional `references/`, `scripts/`, `bin/`. `name:` in the
  frontmatter equals `<id>`. No other root `.md` file and no nested `SKILL.md`: core loads the
  tarball and refuses one that holds more than one skill.
- `versions.json`: the version of each skill. Bump it to publish a change.
- `catalog.json`: written by the release workflow only. Never hand-edit it.
- `scripts/catalog.mjs`: `check`, `pending`, `pack`, `entry` (see the file header).

## Commands

- install: `npm ci` (Node 26)
- check: `npm run check` · tests: `npm test`
- pack one skill locally: `node scripts/catalog.mjs pack <id> dist` (GNU tar; on macOS
  `brew install gnu-tar` and put its `gnubin` first on `PATH`)

## Releasing

Merge to `main` with a bumped version in `versions.json`. The `release` workflow packs a
byte-identical tarball rooted at `<id>/`, attests it, verifies the attestation, creates the
release `<id>-v<version>` with `<id>-<version>.tgz` and `<id>-<version>.sigstore.json`, and
commits the pinned entry to `catalog.json`. A skill stays pending until it is both released and
pinned, so a failed leg leaves that skill uncatalogued and the next run (any push to `main`, or
"Run workflow") finishes it. The catalog job pushes to `main` with `GITHUB_TOKEN`: if `main` is
ever protected, allow `github-actions[bot]` to bypass the rule.

## Never

- Rename `.github/workflows/release.yml` or make the repository private: core pins the signer
  identity and trusts only public Sigstore.
- Re-use a released version for different content: bump instead.
- Commit tokens, phone numbers or live config.
- Add PR CI workflows: run `npm run check` and `npm test` locally and state the SHA in the PR.
