#!/usr/bin/env bash
# Check out UPSTREAM_TAG into .upstream/, apply patches + overlay, and build apps/web/dist.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib.sh
source "$SCRIPT_DIR/lib.sh"

usage() {
  cat <<'EOF'
usage: scripts/build.sh [options]

Options:
  --prepare-only   Checkout upstream and apply patches + overlay, without installing or building
  --install        Force `vp i` even when dependencies match UPSTREAM_TAG
  --check          Run `vp run check` after installing dependencies
  --clean          Remove managed .upstream/ and dist/ before building from scratch
  --force          Discard unexported commits or edits in .upstream/
  --allow-low-memory  Build even when MemAvailable is below the threshold (owner-approved only)
  -h, --help       Show this help
EOF
}

prepare_only=0
force_install=0
run_check=0
clean_first=0
force_reset=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --prepare-only) prepare_only=1; shift ;;
    --install) force_install=1; shift ;;
    --check) run_check=1; shift ;;
    --clean) clean_first=1; shift ;;
    --force) force_reset=1; shift ;;
    --allow-low-memory) export T3_ARGUS_ALLOW_LOW_MEMORY=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) echo "build.sh: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

tag="$(read_upstream_tag)"

if [ "$clean_first" = "1" ]; then
  if [ -e "$UPSTREAM_DIR" ]; then
    check_upstream_clean_or_force "$force_reset"
  fi
  echo "t3-argus: removing $UPSTREAM_DIR and $DIST_DIR..."
  rm -rf -- "$UPSTREAM_DIR" "$DIST_DIR"
fi

# T3_ARGUS_BASE_TAG names the tag the patches were made against. Fetching it lets `git am -3`
# find the old blobs; without it a shallow checkout of $tag reports false conflicts.
ensure_upstream_checkout "$tag" "${T3_ARGUS_BASE_TAG:-}" "$force_reset"
apply_patches
apply_overlay

if [ "$prepare_only" = "1" ]; then
  echo "t3-argus: prepared $UPSTREAM_DIR at $tag"
  exit 0
fi

check_memory_headroom

ensure_dependencies "$tag" "$force_install"

if [ "$run_check" = "1" ]; then
  echo "t3-argus: running vp run check..."
  (cd "$UPSTREAM_DIR" && NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=1536}" vp run check)
fi

echo "t3-argus: building @t3tools/web..."
(cd "$UPSTREAM_DIR/apps/web" && NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=1536}" MIMALLOC_ALLOW_THP=0 vp build)

if [ ! -f "$UPSTREAM_DIR/apps/web/dist/index.html" ]; then
  echo "t3-argus: build finished without apps/web/dist/index.html" >&2
  exit 1
fi

tmp_dist="${DIST_DIR}.staging.$$"
rm -rf -- "$tmp_dist"
cp -R -- "$UPSTREAM_DIR/apps/web/dist" "$tmp_dist"
rm -rf -- "$DIST_DIR"
mv -- "$tmp_dist" "$DIST_DIR"

echo "t3-argus: build complete"
echo "  dist: $DIST_DIR"
echo "  upstream dist: $UPSTREAM_DIR/apps/web/dist"
echo "  In T3 Code desktop: View -> Use Custom Frontend... -> $DIST_DIR"
