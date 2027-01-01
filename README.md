# t3-argus

Standalone custom frontend overlay and patch harness for [T3 Code](https://github.com/pingdotgg/t3code), loaded via T3 Code desktop's **View → Use Custom Frontend…** workflow.

## Architecture

`t3-argus` stays a standalone non-fork repository containing only custom code:

- `UPSTREAM_TAG` — pinned `pingdotgg/t3code` release tag.
- `overlay/` — new files copied onto upstream `apps/web/` (bundled fonts, Project Dashboard components and tests, route file).
- `patches/` — ordered git patches for modified upstream files, applied cleanly via `git am -3`.
- `scripts/build.sh` — checks out `UPSTREAM_TAG` into a gitignored `.upstream/` cache, applies `patches/` and `overlay/`, installs dependencies with `vp i`, and builds `apps/web/dist` (mirrored to `dist/`).
- `scripts/dev.sh` — prepares `.upstream/` and runs `vp run dev:web` for live HMR in T3 Code desktop without touching the desktop backend.
- `scripts/refresh.sh` — bumps `UPSTREAM_TAG` with 3-way conflict resolution (`git am -3`) or re-exports `patches/` and `overlay/` from `.upstream/`.
- `scripts/check.sh` — local and CI check (`shellcheck`, overlay hygiene, and clean `git am -3` patch + overlay verification against `UPSTREAM_TAG`).

## Prerequisites

- [Vite+](https://viteplus.dev/guide/) (`vp`) — provides the pinned Node.js and pnpm toolchain for upstream T3 Code.
- `git` and `bash`.

## Build and use in T3 Code desktop

1. Build the custom frontend:

   ```sh
   scripts/build.sh
   ```

   Pass `--check` to also run `vp run check` before building, or `--clean` to rebuild from a fresh `.upstream/` checkout.

   `build.sh` refuses to start when `MemAvailable` is below 2000 MB. Pass `--allow-low-memory` to override it. Agents do not build on the laptop: see [AGENTS.md](AGENTS.md) and read the CI build instead.

2. In T3 Code desktop, open **View → Use Custom Frontend…** (on Windows/Linux, tap **Alt** to show the menu).
3. Paste the absolute path to this repo's `dist/` directory (or choose **Browse…**), then choose **Trust and Use**.
   - Existing connections, preferences, and T3 Connect sign-in stay intact (`VITE_HTTP_URL`, `VITE_WS_URL`, and `.env` are left untouched).
   - T3 Code watches `dist/` and reloads automatically when rebuilt.
4. To switch back at any time, choose **View → Restore Bundled Frontend**.

## Get a ready-made build (Windows, no build tools)

CI builds `dist/` on a GitHub-hosted runner for every PR and every push to `main`, and uploads it as a workflow artifact named `t3-argus-<upstream tag>-<commit>`. The artifact keeps the upstream tag in its name; it must match the version shown in **About T3 Code**.

1. On GitHub, open the [Build workflow runs](https://github.com/deanjstone/t3-argus/actions/workflows/build.yml) and pick the run for the commit you want.
2. Download the artifact with the GitHub CLI, or from the run page:

   ```powershell
   gh run download <run-id> -R deanjstone/t3-argus -n <artifact-name> -D $HOME\t3-argus-dist
   ```

3. Check that `index.html` sits at the root of the folder you downloaded, then follow steps 2 to 4 above, pointing **Use Custom Frontend…** at that folder.

## Cookout board button (optional)

The app rail shows a **Cookout** button when a board address is set on this machine. It opens the board in the built-in browser of the open thread, else the last thread that was open. It never creates a thread; with no thread it uses the normal browser.

Set the address once in the T3 Code frontend's developer console (no key or token goes here):

```js
localStorage.setItem("t3argus:cookout-board-address", "https://<your board address>");
```

Remove it with `localStorage.removeItem("t3argus:cookout-board-address")`. Only `http` and `https` addresses are accepted; any other value hides the button.

## Live development workflow

For hot module replacement while editing:

```sh
scripts/dev.sh
```

Paste the printed **Local** URL into **View → Use Custom Frontend…**. Pass `--no-prepare` to reuse your current `.upstream/` edits without resetting, or `-- --share` to expose over Tailscale.

After making edits in `.upstream/`, commit modified upstream files on top of `UPSTREAM_TAG` and export them back into `patches/` and `overlay/`:

```sh
scripts/refresh.sh --export
```

## Bumping `UPSTREAM_TAG`

When T3 Code desktop updates, read the version from **About T3 Code** (prepend `v` to form the release tag) and run:

```sh
scripts/refresh.sh --tag <new-release-tag>
```

If a patch conflicts during `git am -3`, resolve it inside `.upstream/`, run `git -C .upstream am --continue`, then export the refreshed patches and verify:

```sh
scripts/refresh.sh --export
scripts/build.sh --check
```

## Scheduled release builds

`.github/workflows/release.yml` runs every 6 hours (`17 */6 * * *`) on GitHub-hosted runners. Upstream cut 2 to 4 nightlies a day in late December 2026, so a 6-hour poll sees each one within 6 hours. The job allows 45 minutes; the build time of the verified runs is recorded on [t3-argus#14](https://github.com/deanjstone/t3-argus/issues/14).

**Runs by itself, with no model:**

1. Lists upstream tags and this repo's release and failure records, then `scripts/release-plan.sh` picks the newest nightly. Nothing newer, or one already built or failed under the same patches (`scripts/patch-digest.sh`), stops the run.
2. Fetches the pinned tag and the new tag, so `git am -3` has the old blobs (`T3_ARGUS_BASE_TAG`). The new tag goes into `UPSTREAM_TAG` on the runner only; nothing is committed.
3. Applies patches and overlay, runs `scripts/check.sh`, then `scripts/build.sh --check`. The smoke test starts the built upstream T3 server (`apps/server` `serve`) on the built frontend, signs in through the server's pairing URL, chooses the first-run "start without" options, and runs `scripts/smoke.mjs` (fixed assertions: app rail, sidebar, Dashboard, Settings, no console errors). A static file server cannot stand in for the server: the app needs it to render the shell.
4. **Pass:** publishes release `t3-argus-<upstream tag>-<digest>` with `t3-argus-dist-<tag>.tar.gz`, `SHA256SUMS` and the upstream commit. Keeps the last five.
5. **Fail:** opens one issue titled `t3-argus: scheduled release build failing`, or edits it. It lists the failing step, the patch, the conflict text and upstream commits that touched the file since the last good tag. Nothing is published for a failed tag.

**Needs a person:**

- Reading a failure issue and deciding the fix (a refresh of the patches with `scripts/refresh.sh --tag`, or an overlay change).
- Installing the frontend on a machine (installer not yet written; see below).

Local tests: `scripts/tests/release-plan.test.sh` and `scripts/tests/failure-report.test.sh`, both run by `scripts/check.sh`.

### What T3 does when the installed version moves ahead of the custom frontend

- The desktop app loads the saved folder; it does not check that the folder matches the installed version ([custom frontends](https://github.com/pingdotgg/t3code/blob/main/docs/user/custom-frontends.md), "Switch back or recover").
- If the saved folder is missing, or its identity changes at startup, the app opens the bundled frontend. The View menu still shows the saved source.
- Upstream says older frontends need a rebuild from a version that supports desktop defaults.
- The installed version is not read from `apps/desktop/package.json`: it reads `0.1.18` while the pinned tag is `v0.1.19-nightly…`. The About-box source is not yet identified.
- Safe state for the gap: **View → Restore Bundled Frontend** until a build for the installed tag exists.

## Stream 1 features

- **Typography & surfaces** (ported from MIT-licensed code in [DominikScholz/dscode](https://github.com/DominikScholz/dscode); retains T3 Code's own icons and wordmark):
  - Bundled `Aspekta` (UI) and `Azeret Mono` (code) variable WOFF2 fonts (SIL OFL 1.1).
  - Quieter blue-tinted dark palette, recessed rail CSS variables, and unified panel/popup surface tokens (`index.css`, `menu.tsx`, `command.tsx`, `select.tsx`, `dialog-styles.ts`).
- **Project Dashboard** (`/dashboard`):
  - Groups connected projects into **Active → Working → Snoozed → Settled**, sorted by last activity.
  - Shared click / Shift+click section filter bar and left-aligned project cards with per-section thread counts.
  - Accessible from the sidebar footer, Command Palette (`Open dashboard`), and dismissible with `Escape`.

## Stream 2 features

- **Layer 2A — App rail & sidebar chrome** (`overlay/src/components/sidebar/AppRail.tsx`, `patches/0004-...`):
  - Adds a slim desktop `AppRail` left of the thread sidebar (supporting `?nav=seamless`, `?nav=rail`, and `?nav=menu`), moving Threads, Dashboard, Issues, Pull requests, Workflows, Usage, Wrapped, and Settings onto the rail while keeping T3 branding and mobile footer navigation.
- **Layer 2B — Project thread grouping & sidebar nav slot** (`patches/0005-...`):
  - Adds `groupThreadsByProject` in `Sidebar.logic.ts` with unit tests in `Sidebar.logic.test.ts` and renders `SidebarNavMenu` when `?nav=menu` is active.
- **Layer 2C — Chat chrome alignment** (`patches/0006-...`):
  - Adds `--chat-window-offset` tracking and stacking isolation (`isolate`) in `ChatCanvas.tsx` so the chat canvas aligns cleanly beside the app rail and sidebar.
