# WednesdayAI Skills

Skills for WednesdayAI, versioned and released from this repository and
installed from the verified skills catalog. Every release tarball carries a
Sigstore provenance bundle produced by GitHub Actions, so clients can verify
what they install.

## Layout

```
skills/<id>/         One skill per directory
  SKILL.md           The skill (frontmatter name must equal <id>)
  package.json       Release metadata only: version + compat floor; private,
                     never published, excluded from the tarball
scripts/             Validation, packing and catalog tooling
catalog.json         The hosted catalog feed (written by release CI only)
```

## Adding a skill

1. Create `skills/<id>/SKILL.md` with `name: <id>` and a non-empty `description`.
2. Create `skills/<id>/package.json`:

   ```json
   {
     "name": "<id>",
     "version": "0.0.0",
     "private": true,
     "description": "<SKILL.md description>",
     "wednesdayai": { "minWednesdayVersion": ">=0.5.0" }
   }
   ```

3. `node scripts/validate-skills.mjs` must pass. Release-please versions each
   skill independently; merging the release PR publishes the tarball, attests
   it, and writes the catalog entry.

## Installing

```bash
wednesdayai skills install <id>
```

The install fetches the release tarball pinned by `catalog.json` (sha256 plus
provenance URL) and verifies it before staging.

## Verifying a release by hand

```bash
gh release download <id>-v<version> -p '<id>-<version>.tgz' -p '<id>-<version>.sigstore.json'
gh attestation verify <id>-<version>.tgz \
  --bundle <id>-<version>.sigstore.json \
  --repo ExpansionX/WednesdayAI-skills \
  --cert-identity https://github.com/ExpansionX/WednesdayAI-skills/.github/workflows/release.yml@refs/heads/main
```

The bundle ships as a release asset because the GitHub attestations API
returns `bundle: null` with a compressed `bundle_url` and rate-limits
unauthenticated clients to 60 requests per hour.
