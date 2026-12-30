#!/usr/bin/env bash
# Bump UPSTREAM_TAG and re-apply patches with 3-way conflict resolution, or export patches/overlay back from .upstream/.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib.sh
source "$SCRIPT_DIR/lib.sh"

usage() {
  cat <<'EOF'
usage:
  scripts/refresh.sh --tag <new-upstream-tag>   Bump UPSTREAM_TAG, fetch tag, apply patches via `git am -3` + overlay, and re-export patches
  scripts/refresh.sh --export                   Export commits above UPSTREAM_TAG in .upstream/ to patches/ and sync tracked overlay files

Options:
  --tag <tag>    Target pingdotgg/t3code release tag (e.g. v0.1.19-nightly.20261230.7019)
  --export       Export committed patch stack from .upstream/ into patches/
  --no-install   Skip `vp i` after bumping --tag
  --force        Discard unexported commits or edits in .upstream/ before bumping --tag
  -h, --help     Show this help
EOF
}

new_tag=""
do_export=0
no_install=0
force_reset=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --tag)
      [ "$#" -ge 2 ] || { usage >&2; exit 2; }
      new_tag="$2"
      shift 2
      ;;
    --export) do_export=1; shift ;;
    --no-install) no_install=1; shift ;;
    --force) force_reset=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) echo "refresh.sh: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [ -z "$new_tag" ] && [ "$do_export" = "0" ]; then
  usage >&2
  exit 2
fi

export_patches() {
  local base_tag="$1"
  if [ ! -d "$UPSTREAM_DIR/.git" ]; then
    echo "refresh.sh: $UPSTREAM_DIR does not exist; run scripts/build.sh --prepare-only first" >&2
    exit 1
  fi
  if [ -d "$UPSTREAM_DIR/.git/rebase-apply" ]; then
    echo "refresh.sh: refused: a git am session is still in progress in $UPSTREAM_DIR." >&2
    echo "Finish it with 'git -C $UPSTREAM_DIR am --continue' (or abort with --abort) before exporting." >&2
    exit 1
  fi

  local commit_count
  commit_count="$(git -C "$UPSTREAM_DIR" rev-list --count "refs/tags/$base_tag..HEAD")"
  mkdir -p "$PATCHES_DIR"

  if [ "$commit_count" -eq 0 ]; then
    find "$PATCHES_DIR" -maxdepth 1 -type f -name '*.patch' -delete
    record_prepared_head
    echo "t3-argus: no commits above $base_tag; patches/ cleared"
    return 0
  fi

  local tmp_patches
  tmp_patches="$(mktemp -d)"
  trap 'rm -rf -- "$tmp_patches"' RETURN

  echo "t3-argus: exporting $commit_count patch(es) from $base_tag..HEAD into $PATCHES_DIR..."
  git -C "$UPSTREAM_DIR" format-patch --no-signature --zero-commit --output-directory "$tmp_patches" "refs/tags/$base_tag..HEAD" >/dev/null
  find "$PATCHES_DIR" -maxdepth 1 -type f -name '*.patch' -delete
  cp -f -- "$tmp_patches"/*.patch "$PATCHES_DIR/"
  record_prepared_head
  ls -1 "$PATCHES_DIR"/*.patch
}

sync_overlay_back() {
  if [ ! -f "$OVERLAY_MANIFEST" ]; then
    return 0
  fi
  local rel src dst
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    case "$rel" in
      apps/web/*)
        src="$UPSTREAM_DIR/$rel"
        dst="$OVERLAY_DIR/${rel#apps/web/}"
        if [ -f "$src" ]; then
          mkdir -p "$(dirname "$dst")"
          cp -f -- "$src" "$dst"
        else
          rm -f -- "$dst"
        fi
        ;;
    esac
  done <"$OVERLAY_MANIFEST"
}

if [ -n "$new_tag" ]; then
  old_tag="$(read_upstream_tag)"
  echo "t3-argus: bumping UPSTREAM_TAG from $old_tag to $new_tag..."
  ensure_upstream_checkout "$new_tag" "$old_tag" "$force_reset"
  printf '%s\n' "$new_tag" >"$REPO_ROOT/UPSTREAM_TAG"

  if ! apply_patches; then
    echo "" >&2
    echo "t3-argus: UPSTREAM_TAG was updated to $new_tag, but patch application stopped on conflict." >&2
    echo "After resolving in $UPSTREAM_DIR and finishing 'git -C $UPSTREAM_DIR am --continue', run:" >&2
    echo "  scripts/refresh.sh --export" >&2
    exit 1
  fi

  apply_overlay
  export_patches "$new_tag"

  if [ "$no_install" = "0" ]; then
    ensure_dependencies "$new_tag" 1
  fi
  echo "t3-argus: refreshed to $new_tag. Next: run scripts/build.sh --check"
  exit 0
fi

if [ "$do_export" = "1" ]; then
  current_tag="$(read_upstream_tag)"
  export_patches "$current_tag"
  sync_overlay_back
  echo "t3-argus: exported patches and synced overlay files for $current_tag"
fi
