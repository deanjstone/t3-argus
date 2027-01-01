#!/usr/bin/env bash
# Tests for scripts/release-plan.sh: decides whether a scheduled run builds a new upstream tag.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLAN="$SCRIPT_DIR/../release-plan.sh"
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT

failures=0
current="v0.1.19-nightly.20270101.7137"
digest="abc123"

candidates_file="$WORK/candidates.txt"
known_file="$WORK/known.txt"

check() {
  local name="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then
    echo "ok: $name"
  else
    echo "FAIL: $name" >&2
    echo "  expected: $expected" >&2
    echo "  actual:   $actual" >&2
    failures=$((failures + 1))
  fi
}

run_plan() {
  bash "$PLAN" --current "$current" --candidates "$candidates_file" --known "$known_file" --digest "$digest"
}

# No new tag: candidates hold only older nightlies and a non-nightly release.
printf 'v0.1.19-nightly.20270101.7100\nv0.1.18\nandroid-beta-884\n' >"$candidates_file"
: >"$known_file"
check "no new tag stops" "none no nightly at or above $current" "$(run_plan)"

# The pinned tag already built under this digest: nothing to do.
printf '%s\n' "$current" >"$candidates_file"
printf '%s %s built\n' "$current" "$digest" >"$known_file"
check "pinned tag already built stops" "none $current already recorded for these patches" "$(run_plan)"

# Repair: the pinned tag failed under old patches, was repaired in place, and has no record under this digest.
printf '%s %s failed:apply patches\n' "$current" "oldpatches" >"$known_file"
check "repaired pinned tag builds" "build $current" "$(run_plan)"

# A newer nightly with no record builds.
printf '%s\nv0.1.19-nightly.20270101.7140\nv0.1.19-nightly.20270101.7111\n' "$current" >"$candidates_file"
: >"$known_file"
check "clean new tag builds" "build v0.1.19-nightly.20270101.7140" "$(run_plan)"

# The newest tag is chosen even when listed first.
printf 'v0.1.19-nightly.20270101.7111\nv0.1.19-nightly.20270102.7150\n' >"$candidates_file"
check "newest candidate wins" "build v0.1.19-nightly.20270102.7150" "$(run_plan)"

# A repeat: the same tag with the same patch digest is already built.
printf 'v0.1.19-nightly.20270102.7150 %s built\n' "$digest" >"$known_file"
check "repeat of a built tag skips" "none v0.1.19-nightly.20270102.7150 already recorded for these patches" "$(run_plan)"

# A known failure with the same patches is not retried.
printf 'v0.1.19-nightly.20270102.7150 %s failed:apply\n' "$digest" >"$known_file"
check "repeat of a failed tag skips" "none v0.1.19-nightly.20270102.7150 already recorded for these patches" "$(run_plan)"

# Recovery: a failure under older patches does not block a build under new patches.
printf 'v0.1.19-nightly.20270102.7150 oldpatches failed:apply\n' >"$known_file"
check "recovery after a patch change builds" "build v0.1.19-nightly.20270102.7150" "$(run_plan)"

# A missing candidates file is an error, not a silent skip.
if bash "$PLAN" --current "$current" --candidates "$WORK/missing.txt" --known "$known_file" --digest "$digest" >/dev/null 2>&1; then
  echo "FAIL: missing candidates file must exit non-zero" >&2
  failures=$((failures + 1))
else
  echo "ok: missing candidates file exits non-zero"
fi

if [ "$failures" -gt 0 ]; then
  echo "release-plan tests: $failures failure(s)" >&2
  exit 1
fi
echo "release-plan tests: PASS"
