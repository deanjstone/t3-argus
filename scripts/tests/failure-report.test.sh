#!/usr/bin/env bash
# Tests for scripts/failure-report.sh: the body of the single failure issue.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPORT="$SCRIPT_DIR/../failure-report.sh"
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT

failures=0
detail_file="$WORK/detail.txt"
commits_file="$WORK/commits.txt"
printf 'CONFLICT (content): Merge conflict in apps/web/src/components/sidebar/Sidebar.tsx\n' >"$detail_file"
printf 'abc1234 refactor: move sidebar props\n' >"$commits_file"

body="$(bash "$REPORT" --tag v0.1.19-nightly.20270102.7150 --step "apply patches" --patch 0005-feat-web-add-project-thread-grouping.patch --detail-file "$detail_file" --commits-file "$commits_file" --digest abc123 --last-good v0.1.19-nightly.20270101.7137)"

expect_contains() {
  local name="$1" needle="$2"
  if printf '%s' "$body" | grep -qF -- "$needle"; then
    echo "ok: $name"
  else
    echo "FAIL: $name (missing: $needle)" >&2
    failures=$((failures + 1))
  fi
}

expect_contains "names the upstream tag" "v0.1.19-nightly.20270102.7150"
expect_contains "names the failing step" "apply patches"
expect_contains "names the patch" "0005-feat-web-add-project-thread-grouping.patch"
expect_contains "carries the conflict text" "CONFLICT (content): Merge conflict in apps/web/src/components/sidebar/Sidebar.tsx"
expect_contains "lists upstream commits since last good tag" "abc1234 refactor: move sidebar props"
expect_contains "records the last good tag" "v0.1.19-nightly.20270101.7137"
expect_contains "records the patch digest for repeat detection" "abc123"
expect_contains "carries the machine marker the next run reads" "<!-- t3-argus-failure: v0.1.19-nightly.20270102.7150 abc123 failed:apply patches -->"

if bash "$REPORT" --tag x >/dev/null 2>&1; then
  echo "FAIL: missing required arguments must exit non-zero" >&2
  failures=$((failures + 1))
else
  echo "ok: missing required arguments exit non-zero"
fi

if [ "$failures" -gt 0 ]; then
  echo "failure-report tests: $failures failure(s)" >&2
  exit 1
fi
echo "failure-report tests: PASS"
