#!/usr/bin/env bash
# Local and CI verification for t3-argus: shellcheck, overlay hygiene, and clean patch application.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/lib.sh
source "$REPO_ROOT/scripts/lib.sh"

echo "t3-argus check: shellcheck..."
shellcheck -x -P "$REPO_ROOT" "$REPO_ROOT"/scripts/*.sh "$REPO_ROOT"/scripts/tests/*.sh

tag="$(read_upstream_tag)"
echo "t3-argus check: UPSTREAM_TAG=$tag"

if grep -rnE 'project-graph|projectGraph' "$REPO_ROOT/overlay" >/dev/null 2>&1; then
  echo "t3-argus check: refused: overlay/ references project-graph (not supported on stock T3 server)" >&2
  exit 1
fi

tmp_upstream="$(mktemp -d)"
trap 'rm -rf -- "$tmp_upstream"' EXIT

echo "t3-argus check: verifying clean patch + overlay application at $tag..."
T3_ARGUS_UPSTREAM_DIR="$tmp_upstream/upstream" bash "$REPO_ROOT/scripts/build.sh" --prepare-only

echo "t3-argus check: release script tests..."
bash "$REPO_ROOT/scripts/tests/release-plan.test.sh"
bash "$REPO_ROOT/scripts/tests/failure-report.test.sh"
bash "$REPO_ROOT/scripts/tests/memory-guard.test.sh"

echo "t3-argus check: PASS"
