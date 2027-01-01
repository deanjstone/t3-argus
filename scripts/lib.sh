#!/usr/bin/env bash
# Shared helpers for t3-argus overlay + patch harness.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UPSTREAM_REPO_URL="${T3_ARGUS_UPSTREAM_URL:-https://github.com/pingdotgg/t3code.git}"
UPSTREAM_DIR="${T3_ARGUS_UPSTREAM_DIR:-$REPO_ROOT/.upstream}"
OVERLAY_DIR="$REPO_ROOT/overlay"
PATCHES_DIR="$REPO_ROOT/patches"
# shellcheck disable=SC2034 # Used by scripts that source lib.sh
DIST_DIR="$REPO_ROOT/dist"
MANAGED_MARKER="$UPSTREAM_DIR/.t3-argus-managed"
PREPARED_HEAD_FILE="$UPSTREAM_DIR/.t3-argus-prepared-head"
OVERLAY_MANIFEST="$UPSTREAM_DIR/.t3-argus-overlay-files"
INSTALL_STAMP="$UPSTREAM_DIR/.t3-argus-installed-tag"

read_upstream_tag() {
  local tag_file="$REPO_ROOT/UPSTREAM_TAG"
  if [ ! -f "$tag_file" ]; then
    echo "t3-argus: missing UPSTREAM_TAG at $tag_file" >&2
    exit 1
  fi
  local tag
  tag="$(tr -d '[:space:]' <"$tag_file")"
  if [ -z "$tag" ]; then
    echo "t3-argus: UPSTREAM_TAG is empty" >&2
    exit 1
  fi
  printf '%s\n' "$tag"
}

check_memory_headroom() {
  local meminfo="${T3_ARGUS_MEMINFO:-/proc/meminfo}"
  local min_mb="${T3_ARGUS_MIN_AVAILABLE_MB:-2000}"
  local available_kb
  available_kb="$(awk '/^MemAvailable:/ { print $2 }' "$meminfo" 2>/dev/null || true)"
  if [ -z "$available_kb" ]; then
    echo "t3-argus: cannot read MemAvailable from $meminfo; skipping memory check" >&2
    return 0
  fi
  local available_mb=$((available_kb / 1024))
  if [ "$available_mb" -ge "$min_mb" ]; then
    return 0
  fi
  if [ "${T3_ARGUS_ALLOW_LOW_MEMORY:-0}" = "1" ]; then
    echo "t3-argus: only ${available_mb} MB available (need ${min_mb} MB); continuing because low memory is allowed" >&2
    return 0
  fi
  echo "t3-argus: refused: only ${available_mb} MB available (need ${min_mb} MB). Do not build on the laptop; push the branch and read GitHub CI. Override with --allow-low-memory only if the owner approves." >&2
  return 1
}

resolve_vp() {
  if [ -n "${VP_BIN:-}" ] && [ -x "$VP_BIN" ]; then
    printf '%s\n' "$VP_BIN"
    return 0
  fi
  if command -v vp >/dev/null 2>&1; then
    command -v vp
    return 0
  fi
  local default_vp="$HOME/.local/share/vite-plus/bin/vp"
  if [ -x "$default_vp" ]; then
    printf '%s\n' "$default_vp"
    return 0
  fi
  echo "t3-argus: vp (Vite+) not found in PATH or $default_vp. Install from https://viteplus.dev/guide/" >&2
  exit 1
}

ensure_vp_on_path() {
  local vp_path
  vp_path="$(resolve_vp)"
  local vp_dir
  vp_dir="$(dirname "$vp_path")"
  case ":$PATH:" in
    *":$vp_dir:"*) ;;
    *) export PATH="$vp_dir:$PATH" ;;
  esac
}

ensure_upstream_excludes() {
  local exclude_file="$UPSTREAM_DIR/.git/info/exclude"
  if [ -f "$exclude_file" ] && ! grep -qF '.t3-argus-*' "$exclude_file"; then
    printf '\n# t3-argus harness metadata\n.t3-argus-*\n' >>"$exclude_file"
  fi
}

assert_managed_upstream() {
  if [ -e "$UPSTREAM_DIR" ] && [ ! -f "$MANAGED_MARKER" ]; then
    echo "t3-argus: refused: $UPSTREAM_DIR does not carry a .t3-argus-managed marker; will not modify or delete an unmanaged checkout." >&2
    exit 1
  fi
}

check_upstream_clean_or_force() {
  local force="${1:-0}"
  if [ ! -d "$UPSTREAM_DIR/.git" ]; then
    return 0
  fi
  assert_managed_upstream
  if [ "$force" = "1" ]; then
    return 0
  fi

  local current_head
  current_head="$(git -C "$UPSTREAM_DIR" rev-parse HEAD 2>/dev/null || true)"
  if [ -f "$PREPARED_HEAD_FILE" ]; then
    local prepared_head
    prepared_head="$(cat "$PREPARED_HEAD_FILE")"
    if [ -n "$prepared_head" ] && [ "$current_head" != "$prepared_head" ]; then
      echo "t3-argus: refused: $UPSTREAM_DIR HEAD ($current_head) has unexported commits (prepared HEAD was $prepared_head)." >&2
      echo "Run scripts/refresh.sh --export to save them, or pass --force to discard." >&2
      exit 1
    fi
  fi

  if [ -n "$(git -C "$UPSTREAM_DIR" status --porcelain --untracked-files=no 2>/dev/null || true)" ]; then
    echo "t3-argus: refused: $UPSTREAM_DIR has uncommitted changes to tracked files." >&2
    echo "Commit and run scripts/refresh.sh --export to save them, or pass --force to discard." >&2
    exit 1
  fi

  if [ -f "$OVERLAY_MANIFEST" ]; then
    local rel src dst
    while IFS= read -r rel; do
      [ -n "$rel" ] || continue
      src="$UPSTREAM_DIR/$rel"
      dst="$OVERLAY_DIR/${rel#apps/web/}"
      if [ -f "$src" ] && [ -f "$dst" ] && ! cmp -s "$src" "$dst"; then
        echo "t3-argus: refused: $src has unexported edits compared to $dst." >&2
        echo "Run scripts/refresh.sh --export to save them, or pass --force to discard." >&2
        exit 1
      fi
    done <"$OVERLAY_MANIFEST"
  fi
}

# Remove only files copied by an earlier apply_overlay run (never touches node_modules).
clean_previous_overlay() {
  if [ -f "$OVERLAY_MANIFEST" ]; then
    while IFS= read -r rel_path; do
      [ -n "$rel_path" ] || continue
      rm -f -- "$UPSTREAM_DIR/$rel_path"
    done <"$OVERLAY_MANIFEST"
    rm -f -- "$OVERLAY_MANIFEST"
  fi
}

ensure_upstream_checkout() {
  local tag="$1"
  local fetch_extra_tag="${2:-}"
  local force="${3:-0}"

  if [ ! -d "$UPSTREAM_DIR/.git" ]; then
    if [ -e "$UPSTREAM_DIR" ]; then
      assert_managed_upstream
    fi
    echo "t3-argus: cloning $UPSTREAM_REPO_URL at $tag into $UPSTREAM_DIR..."
    mkdir -p "$(dirname "$UPSTREAM_DIR")"
    git clone --depth 1 --branch "$tag" --single-branch "$UPSTREAM_REPO_URL" "$UPSTREAM_DIR"
    : >"$MANAGED_MARKER"
  else
    check_upstream_clean_or_force "$force"
  fi

  ensure_upstream_excludes

  # Abort any interrupted git am before resetting.
  if [ -d "$UPSTREAM_DIR/.git/rebase-apply" ]; then
    git -C "$UPSTREAM_DIR" am --abort >/dev/null 2>&1 || true
  fi

  if [ -n "$fetch_extra_tag" ] && ! git -C "$UPSTREAM_DIR" rev-parse --verify --quiet "refs/tags/$fetch_extra_tag" >/dev/null; then
    echo "t3-argus: fetching ancestor tag $fetch_extra_tag for 3-way merge..."
    git -C "$UPSTREAM_DIR" fetch --depth 1 origin "refs/tags/$fetch_extra_tag:refs/tags/$fetch_extra_tag"
  fi

  if ! git -C "$UPSTREAM_DIR" rev-parse --verify --quiet "refs/tags/$tag" >/dev/null; then
    echo "t3-argus: fetching tag $tag..."
    git -C "$UPSTREAM_DIR" fetch --depth 1 origin "refs/tags/$tag:refs/tags/$tag"
  fi

  clean_previous_overlay
  git -C "$UPSTREAM_DIR" checkout --detach --force "refs/tags/$tag" >/dev/null
  git -C "$UPSTREAM_DIR" reset --hard "refs/tags/$tag" >/dev/null
  record_prepared_head
}

record_prepared_head() {
  git -C "$UPSTREAM_DIR" rev-parse HEAD >"$PREPARED_HEAD_FILE"
}

apply_patches() {
  local -a patch_files=()
  if [ -d "$PATCHES_DIR" ]; then
    while IFS= read -r patch; do
      patch_files+=("$patch")
    done < <(find "$PATCHES_DIR" -maxdepth 1 -type f -name '*.patch' | sort)
  fi

  if [ "${#patch_files[@]}" -eq 0 ]; then
    echo "t3-argus: no patches in $PATCHES_DIR"
    record_prepared_head
    return 0
  fi

  echo "t3-argus: applying ${#patch_files[@]} patch(es) via git am -3..."
  if ! git -C "$UPSTREAM_DIR" -c user.name="t3-argus" -c user.email="t3-argus@local" am -3 "${patch_files[@]}"; then
    echo "t3-argus: patch series stopped on conflict." >&2
    echo "Resolve conflicts in $UPSTREAM_DIR, run 'git -C $UPSTREAM_DIR am --continue' until the series finishes, then run scripts/refresh.sh --export." >&2
    return 1
  fi
  record_prepared_head
}

apply_overlay() {
  clean_previous_overlay
  if [ ! -d "$OVERLAY_DIR" ]; then
    return 0
  fi

  local -a files=()
  while IFS= read -r rel; do
    files+=("$rel")
  done < <(cd "$OVERLAY_DIR" && find . -type f ! -name '.gitkeep' | sed 's|^\./||' | sort)

  if [ "${#files[@]}" -eq 0 ]; then
    echo "t3-argus: no overlay files in $OVERLAY_DIR"
    return 0
  fi

  echo "t3-argus: copying ${#files[@]} overlay file(s) into apps/web/..."
  : >"$OVERLAY_MANIFEST"
  local rel dest
  for rel in "${files[@]}"; do
    dest="$UPSTREAM_DIR/apps/web/$rel"
    mkdir -p "$(dirname "$dest")"
    cp -f -- "$OVERLAY_DIR/$rel" "$dest"
    printf 'apps/web/%s\n' "$rel" >>"$OVERLAY_MANIFEST"
  done
}

ensure_dependencies() {
  local tag="$1"
  local force_install="${2:-0}"
  ensure_vp_on_path

  if [ "$force_install" = "1" ] || [ ! -d "$UPSTREAM_DIR/node_modules" ] || [ ! -f "$INSTALL_STAMP" ] || [ "$(cat "$INSTALL_STAMP")" != "$tag" ]; then
    echo "t3-argus: installing upstream dependencies with vp i..."
    (cd "$UPSTREAM_DIR" && NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=1536}" vp i)
    printf '%s\n' "$tag" >"$INSTALL_STAMP"
  else
    echo "t3-argus: dependencies up to date for $tag (pass --install to force vp i)"
  fi
}
