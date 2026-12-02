# Repository Guidelines

gwrap is an Electron desktop wrapper for Google Messages, Gmail, and Calendar on Linux. It runs each Google web app in a dedicated `BrowserWindow` with system tray integration, native notifications, and multi-account support.

## Project Structure & Architecture

Main-process code lives in `src/main/`, preload scripts in `src/preload/`, and shared types in `src/shared/types.ts`. Static HTML/CSS/JS pages (load error, manage accounts) live in `assets/`; app and tray icons live in `icons/`. TypeScript compiles into `build/` and distributables go to `dist/`; neither is committed.

- `src/main/bootstrap.ts` — Entry point. Owns app lifecycle, the single-instance lock, quit handling, and wiring between the window manager, tray, and account management.
- `src/main/window-manager.ts` — `WindowManager` coordinates the set of app targets (Messages plus per-account Gmail/Calendar) and their `AppInstance`s.
- `src/main/app-instance.ts` — `AppInstance` wraps a `BrowserWindow` per target. Handles window creation, native notification activation, external link filtering, bounds persistence, load-failure recovery, and hide-to-tray close behavior.
- `src/main/constants.ts` — Target descriptors (URLs, trusted internal origins, icons, partitions) and shared constants.
- `src/main/url-policy.ts` / `src/main/external-links.ts` — Decide which URLs stay in-app versus open in the system browser. Security boundary; change with care.
- `src/main/permissions.ts` — Per-session permission request/check handlers. Security boundary.
- `src/main/tray.ts` — `TrayController` builds and rebuilds the tray menu.
- `src/main/manage-accounts-window.ts` — Account management window and its validated `manage-accounts:*` IPC handlers.
- `src/main/store.ts` — JSON store (`settings.json`) for accounts and window bounds under Electron `userData`. Instantiate only after `app.ready`, since it calls `app.getPath("userData")`.
- `src/main/context-menu.ts` — Chrome-like right-click menu (Electron has none built in). Shown only when the page does not cancel `contextmenu`, so Google's own menus take precedence.
- `src/main/logger.ts` — File logger at `~/.config/gwrap/logs/gwrap.log`, initialized at module load in `bootstrap.ts` so startup and relaunch events are captured. Log link destinations with `originForLog()`, never full URLs.
- `src/main/retry.ts`, `account-utils.ts` — Offline retry and account ID helpers.
- `src/preload/webview.ts` — Preload for Google pages. Keeps Chromium's native `Notification` implementation and only adds window activation on click (synchronous `notification-click:<target-id>` IPC) plus offline retry (`window-action:<target-id>`). Reads its target from the `--target-id=` additional argument.
- `src/preload/manage-accounts.ts` — Narrow bridge for the account management window.

### Key patterns

- Session partitions isolate storage per account, not per window: Messages uses `persist:gmessages`; Gmail and Calendar for the same account share that account's `persist:account-<uuid>` partition.
- All windows use `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`, with preload bridges exposing only narrow, sender-validated IPC.
- Window close hides to tray; a real quit requires `global.__GWARP_QUITTING__` (spelled this way in code).
- An uncaught main-process exception is logged, shown in a dialog, and exits the app; a startup failure does the same instead of leaving a trayless process.
- The user agent is stripped of the Electron identifier to avoid Google blocking.
- All launch paths pass `--ozone-platform=x11` (`npm start`, `launch-desktop.sh`, and the packaged `executableArgs`), so the app runs under X11/XWayland even on Wayland sessions.

## Build, Test, and Development Commands

- `npm ci` — Restore locked dependencies when `node_modules/` is absent or stale.
- `npm run compile` — Compile TypeScript into `build/`.
- `npm test` — Run Vitest unit tests.
- `npm start` — Compile and run the app from the repository root with the Electron sandbox enabled.
- `npm run start:sandboxed` — Alias of `npm start`.
- `npm run restart` — Terminate an Electron instance launched from this checkout and start freshly compiled code.
- `npm run build` — Build Linux distributables (`deb`, `AppImage`) with `electron-builder`.
- `npm run install:desktop` — Build, then install the Debian package with `sudo dpkg -i` and replace the user desktop entry (backing up any existing one).

Because of the single-instance lock, `npm start` surfaces an already-running app instead of starting new code; quit from the tray or use `npm run restart` to verify fresh changes.

**Agents:** do not run `npm run install:desktop` or any `sudo` step (including the `chrome-sandbox` setup below) without explicit user approval — these modify the system outside the repository.

## Coding Style & Naming Conventions

TypeScript compiled to CommonJS, 2-space indentation, double quotes, semicolons, and small focused helper functions, matching `src/main/*.ts` and `src/preload/*.ts`. Use `camelCase` for variables and functions, `UPPER_SNAKE_CASE` for configuration constants, and descriptive kebab-case file names such as `manage-accounts-window.ts`.

Keep Electron-specific logic in the main process unless it must run in preload. Put icons under `icons/` and static pages/styles/scripts under `assets/`, referenced via repository-relative paths.

## Testing Guidelines

Tests use Vitest under `tests/`, named `*.test.ts` or `*.test.js`. Verify changes by:

- running `npm run compile` and `npm test`
- running `npm start` and exercising Messages, Gmail, and Calendar windows
- checking tray actions, hide-to-tray behavior, and native notification clicks
- running `npm run build` for packaging-sensitive changes

## Commit & Pull Request Guidelines

Use short imperative commit subjects such as `Add Gmail rename flow` or `Fix external link handling`, and keep unrelated changes out of the same commit. Pushes to `main`, pull requests, and `v*` tags run `.github/workflows/release.yml`; a `vX.Y.Z` tag must match `package.json` and have `release-notes/X.Y.Z.md`, and publishes a GitHub release.

Pull requests should include a concise summary, manual verification steps, and screenshots when UI or tray behavior changes. Link related issues and call out packaging or runtime risks explicitly.

To check which build is running, read the latest `app-starting` line in the log: installed builds show `"packaged":true` and `execPath` `/opt/gwrap/gwrap`.

## Configuration Notes

Do not commit local data, build artifacts, or `node_modules/`. This machine may have both a user-level desktop entry pointing at `scripts/launch-desktop.sh` and a packaged system entry pointing at `/opt/gwrap/gwrap` (the launch script prefers `/opt/gwrap/gwrap` when present); confirm which one you are testing when debugging launch behavior. For development sandboxing without user namespaces, `node_modules/electron/dist/chrome-sandbox` must be root-owned with mode `4755` (a `sudo` step — ask the user).
