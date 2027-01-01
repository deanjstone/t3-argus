#!/usr/bin/env bash
# Print one digest of the patch series and overlay this repo would build with.
# A release build is recorded under this digest, so a repeat of a known result is skipped.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$REPO_ROOT"
find patches overlay -type f | LC_ALL=C sort | while IFS= read -r file; do
  printf '%s  %s\n' "$(sha256sum -- "$file" | cut -d ' ' -f 1)" "$file"
done | sha256sum | cut -c 1-12
