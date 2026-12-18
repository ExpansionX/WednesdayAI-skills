#!/usr/bin/env bash
# Downloads a published release's tarball and Sigstore bundle and verifies the pair exactly as
# core will: SLSA v1 provenance signed by this repo's release.yml on refs/heads/main, with the
# tarball as subject. Prints the tarball's sha256 on success; exits non-zero otherwise.
#   scripts/verify-release.sh <id> <version> <tag> <out-dir>
set -euo pipefail
id="$1" version="$2" tag="$3" dir="$4"
repo="${GITHUB_REPOSITORY:?}"
tgz="${id}-${version}.tgz"
bundle="${id}-${version}.sigstore.json"
rm -rf "$dir" && mkdir -p "$dir"
gh release download "$tag" --repo "$repo" --pattern "$tgz" --pattern "$bundle" --dir "$dir" >&2
gh attestation verify "$dir/$tgz" \
  --bundle "$dir/$bundle" \
  --repo "$repo" \
  --signer-workflow "$repo/.github/workflows/release.yml" \
  --source-ref refs/heads/main \
  --predicate-type https://slsa.dev/provenance/v1 >&2
sha256sum "$dir/$tgz" | cut -d' ' -f1
