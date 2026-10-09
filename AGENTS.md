# Repository Guidelines

## Project Structure & Module Organization
`src/main/bootstrap.ts` is the Electron entry point and owns app lifecycle, tray setup, and account management. Main-process runtime code lives in `src/main/`: `app-instance.ts` wraps each `BrowserWindow`, `window-manager.ts` coordinates app targets, `preload` IPC is handled by `src/preload/*.ts`, and `store.ts` persists account data under Electron `userData`. Shared types live in `src/shared/`. Static assets live in `assets/` and `icons/`. TypeScript output is generated into `build/`; distributables are generated into `dist/`. Neither should be committed.

## Build, Test, and Development Commands
- `npm start` runs the desktop app locally with Electron using the repository root as the app package. It keeps the Electron sandbox enabled.
- `npm run start:sandboxed` is an alias for the sandboxed development launch; it requires a correctly configured Electron `chrome-sandbox` helper or compatible user namespace sandboxing.
- `npm run restart` terminates an existing checkout-launched instance and starts the freshly compiled app.
- `npm run compile` compiles TypeScript into `build/`.
- `npm test` runs the Vitest unit tests.
- `npm run build` creates Linux distributables with `electron-builder` (`deb` and `AppImage`).
- `npm ci` restores locked dependencies when `node_modules/` is absent or stale.
- `npm run install:desktop` builds and installs the standalone Debian package and refreshes the user desktop entry.

Use `npm start` for manual checks after changes to tray behavior, window lifecycle, notifications, or Gmail account flows. Because the app uses an Electron single-instance lock, `npm start` will surface the already-running app if one exists; quit from the tray first or use `npm run restart` when you need to verify fresh code.

## Coding Style & Naming Conventions
This codebase uses TypeScript compiled to CommonJS modules and 2-space indentation. Prefer double quotes, semicolons, and small focused helper functions, matching `src/main/*.ts` and `src/preload/*.ts`. Use `camelCase` for variables and functions, `UPPER_SNAKE_CASE` for configuration constants, and descriptive file names such as `manage-accounts-window.ts`.

Keep Electron-specific logic in the main process unless it must run in preload. If you add assets, place them under `icons/` and reference them with repository-relative paths.

## Testing Guidelines
Automated coverage uses Vitest under `tests/`. Contributors should verify changes by:
- running `npm run compile`
- running `npm test`
- running `npm start`
- exercising Messages and Gmail windows
- checking tray actions, hide-to-tray behavior, and native notifications
- running `npm run build` for packaging-sensitive changes

If you add tests, keep them under `test/` or `tests/` and name files `*.test.js`.

## Commit & Pull Request Guidelines
This repository currently has no commit history, so use short imperative commit subjects such as `Add Gmail rename flow` or `Fix external link handling`. Keep unrelated changes out of the same commit.

Pull requests should include a concise summary, manual verification steps, and screenshots when UI or tray behavior changes. Link any related issue and call out packaging or runtime risks explicitly.

## Configuration Notes
`src/main/store.ts` depends on `app.getPath("userData")`, so instantiate it only after Electron is ready. Do not commit local data, build artifacts, or `node_modules/`. This machine may have both a user-level desktop entry pointing at `scripts/launch-desktop.sh` and a packaged system entry pointing at `/opt/gwrap/gwrap`; confirm which one you are testing when debugging launch behavior. For development sandboxing, configure `node_modules/electron/dist/chrome-sandbox` as root-owned mode `4755` before using `npm run start:sandboxed`.
