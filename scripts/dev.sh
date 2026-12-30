#!/usr/bin/env bash
# Prepare .upstream/ with patches + overlay and run `vp run dev:web` for live desktop reloads.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib.sh
source "$SCRIPT_DIR/lib.sh"

usage() {
  cat <<'EOF'
usage: scripts/dev.sh [--no-prepare] [--install] [--force] [-- <dev:web args...>]

Prepares .upstream/ at UPSTREAM_TAG, applies patches + overlay, ensures dependencies,
and runs `vp run dev:web` (web-only Vite dev server; leaves desktop backend untouched).

Options:
  --no-prepare   Reuse the existing .upstream/ working tree as-is (keeps uncommitted edits)
  --install      Force `vp i` before starting dev:web
  --force        Discard unexported commits or edits in .upstream/ when preparing
  -h, --help     Show this help
EOF
}

no_prepare=0
force_install=0
force_reset=0
extra_args=()

while [ "$#" -gt 0 ]; do
  case "$1" in
    --no-prepare) no_prepare=1; shift ;;
    --install) force_install=1; shift ;;
    --force) force_reset=1; shift ;;
    -h | --help) usage; exit 0 ;;
    --) shift; extra_args+=("$@"); break ;;
    *) extra_args+=("$1"); shift ;;
  esac
done

tag="$(read_upstream_tag)"

if [ "$no_prepare" = "0" ]; then
  ensure_upstream_checkout "$tag" "" "$force_reset"
  apply_patches
  apply_overlay
elif [ ! -d "$UPSTREAM_DIR/.git" ]; then
  echo "dev.sh: --no-prepare passed but $UPSTREAM_DIR does not exist" >&2
  exit 1
fi

ensure_dependencies "$tag" "$force_install"

echo "t3-argus: starting vp run dev:web (paste the Local URL into View -> Use Custom Frontend...)"
cd "$UPSTREAM_DIR"
exec env NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=1536}" vp run dev:web ${extra_args[@]+"${extra_args[@]}"}
