#!/usr/bin/env bash
# Decide whether a scheduled run builds a newer upstream nightly tag. Pure: no network, no git.
#
# usage: scripts/release-plan.sh --current <tag> --candidates <file> --known <file> --digest <digest>
#
#   --current     UPSTREAM_TAG pinned in this repo
#   --candidates  upstream tag names, one per line (from `git ls-remote --tags`)
#   --known       one line per earlier outcome: "<tag> <digest> <built|failed:<step>>"
#   --digest      digest of patches/ and overlay/ this run would build with
#
# Prints one line and exits 0:
#   build <tag>                      the newest nightly (newer, or the pinned tag repaired) with no record under this digest
#   none <reason>                    nothing to do
# Exits 2 on bad arguments or unreadable input.
set -euo pipefail

usage() {
  cat <<'EOF'
usage: scripts/release-plan.sh --current <tag> --candidates <file> --known <file> --digest <digest>
EOF
}

current=""
candidates_file=""
known_file=""
digest=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --current) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; current="$2"; shift 2 ;;
    --candidates) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; candidates_file="$2"; shift 2 ;;
    --known) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; known_file="$2"; shift 2 ;;
    --digest) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; digest="$2"; shift 2 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "release-plan.sh: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [ -z "$current" ] || [ -z "$candidates_file" ] || [ -z "$known_file" ] || [ -z "$digest" ]; then
  usage >&2
  exit 2
fi
for input in "$candidates_file" "$known_file"; do
  if [ ! -r "$input" ]; then
    echo "release-plan.sh: cannot read $input" >&2
    exit 2
  fi
done

# The nightly channel only: vMAJOR.MINOR.PATCH-nightly.DATE.BUILD.
nightly_pattern='^v[0-9]+\.[0-9]+\.[0-9]+-nightly\.[0-9]+\.[0-9]+$'

newest="$(grep -E "$nightly_pattern" "$candidates_file" | sort -V | tail -n 1 || true)"
newest_is_current_or_newer=0
if [ -n "$newest" ]; then
  highest="$(printf '%s\n%s\n' "$current" "$newest" | sort -V | tail -n 1)"
  [ "$highest" = "$newest" ] && newest_is_current_or_newer=1
fi

if [ "$newest_is_current_or_newer" = "0" ]; then
  echo "none no nightly at or above $current"
  exit 0
fi

if awk -v tag="$newest" -v digest="$digest" '$1 == tag && $2 == digest { found = 1 } END { exit found ? 0 : 1 }' "$known_file"; then
  echo "none $newest already recorded for these patches"
  exit 0
fi

echo "build $newest"
