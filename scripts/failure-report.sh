#!/usr/bin/env bash
# Print the body of the one failure issue for a scheduled release build. Pure: the workflow
# supplies the facts, so an agent later reads one conflict instead of a whole release.
#
# usage: scripts/failure-report.sh --tag <upstream tag> --step <step> --detail-file <file>
#          --commits-file <file> --digest <digest> --last-good <tag> [--patch <name>]
#
#   --commits-file  upstream commits that touched the failing file since --last-good, one per line
set -euo pipefail

usage() {
  cat <<'EOF'
usage: scripts/failure-report.sh --tag <tag> --step <step> --detail-file <file> --commits-file <file> --digest <digest> --last-good <tag> [--patch <name>]
EOF
}

tag=""
step=""
detail_file=""
commits_file=""
digest=""
last_good=""
patch="(none: the step does not name a patch)"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --tag) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; tag="$2"; shift 2 ;;
    --step) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; step="$2"; shift 2 ;;
    --patch) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; patch="$2"; shift 2 ;;
    --detail-file) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; detail_file="$2"; shift 2 ;;
    --commits-file) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; commits_file="$2"; shift 2 ;;
    --digest) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; digest="$2"; shift 2 ;;
    --last-good) [ "$#" -ge 2 ] || { usage >&2; exit 2; }; last_good="$2"; shift 2 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "failure-report.sh: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [ -z "$tag" ] || [ -z "$step" ] || [ -z "$detail_file" ] || [ -z "$commits_file" ] || [ -z "$digest" ] || [ -z "$last_good" ]; then
  usage >&2
  exit 2
fi
for input in "$detail_file" "$commits_file"; do
  if [ ! -r "$input" ]; then
    echo "failure-report.sh: cannot read $input" >&2
    exit 2
  fi
done

cat <<EOF
<!-- t3-argus-failure: $tag $digest failed:$step -->
Scheduled release build failed for upstream \`$tag\`.

| Field | Value |
|---|---|
| Upstream tag | \`$tag\` |
| Last good tag | \`$last_good\` |
| Failing step | $step |
| Patch | \`$patch\` |
| Patch digest | \`$digest\` |

## Conflict or failure text

\`\`\`
$(cat "$detail_file")
\`\`\`

## Upstream commits since \`$last_good\` that touched the failing file

\`\`\`
$(cat "$commits_file")
\`\`\`

Later failing releases update this issue. Nothing is published for a tag that fails; the last good build stays live.
EOF
