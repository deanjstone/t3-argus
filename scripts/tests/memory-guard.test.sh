#!/usr/bin/env bash
# Tests for check_memory_headroom in scripts/lib.sh: build.sh refuses a local build when memory is short.
# shellcheck disable=SC2031 # The tests set env vars inside $(...) on purpose; the subshell value is the test input.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/../.."
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT

failures=0
meminfo="$WORK/meminfo"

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

write_meminfo() {
  local available_kb="$1"
  printf 'MemTotal:       5925000 kB\nMemAvailable:   %s kB\n' "$available_kb" >"$meminfo"
}

# Runs check_memory_headroom in a subshell with the given environment; prints its exit status.
run_guard() {
  (
    # shellcheck source=scripts/lib.sh
    source "$REPO_ROOT/scripts/lib.sh"
    check_memory_headroom
  ) >/dev/null 2>&1
  echo $?
}

write_meminfo 1500000
check "short memory refuses" "1" "$(T3_ARGUS_MEMINFO="$meminfo" T3_ARGUS_MIN_AVAILABLE_MB=2000 run_guard)"

write_meminfo 3000000
check "enough memory passes" "0" "$(T3_ARGUS_MEMINFO="$meminfo" T3_ARGUS_MIN_AVAILABLE_MB=2000 run_guard)"

write_meminfo 1500000
check "override flag passes short memory" "0" "$(T3_ARGUS_MEMINFO="$meminfo" T3_ARGUS_MIN_AVAILABLE_MB=2000 T3_ARGUS_ALLOW_LOW_MEMORY=1 run_guard)"

check "unreadable meminfo does not block" "0" "$(T3_ARGUS_MEMINFO="$WORK/missing" T3_ARGUS_MIN_AVAILABLE_MB=2000 run_guard)"

write_meminfo 1500000
refusal="$(
  export T3_ARGUS_MEMINFO="$meminfo" T3_ARGUS_MIN_AVAILABLE_MB=2000
  # shellcheck disable=SC2031 # REPO_ROOT is read-only here; the subshell only sources lib.sh
  source "$REPO_ROOT/scripts/lib.sh"
  check_memory_headroom 2>&1 || true
)"
case "$refusal" in
  *"--allow-low-memory"*) echo "ok: refusal names the override flag" ;;
  *) echo "FAIL: refusal names the override flag" >&2; echo "  output: $refusal" >&2; failures=$((failures + 1)) ;;
esac

if [ "$failures" -gt 0 ]; then
  echo "memory-guard tests: $failures failed" >&2
  exit 1
fi
echo "memory-guard tests: all passed"
