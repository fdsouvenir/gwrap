# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

gwrap is an Electron desktop wrapper for Google Messages, Gmail, and Calendar on Linux. It runs Google web apps in dedicated BrowserWindow instances with system tray integration, native notifications, and multi-account support.

## Commands

- `npm run compile` — Compile TypeScript into `build/`
- `npm test` — Run Vitest unit tests
- `npm start` — Run the app locally with `--no-sandbox`, matching this checkout's current Electron helper permissions
- `npm run start:sandboxed` — Run without `--no-sandbox`; requires a root-owned mode `4755` Electron `chrome-sandbox` helper or compatible user namespace sandboxing
- `npm run restart` — Terminate an existing checkout-launched instance and start fresh code
- `npm run build` — Build distributable packages (deb, AppImage) via electron-builder

## Architecture

**src/main/bootstrap.ts** — Entry point. Manages app lifecycle, system tray menu, single-instance lock, and account management.

**src/main/app-instance.ts** — `AppInstance` class wraps a BrowserWindow for each Google service. Handles window creation, IPC-based notifications, external link filtering, bounds persistence, recovery, and hide-to-tray close behavior.

**src/main/store.ts** — JSON file store for accounts and window bounds, persisted under Electron `userData`. Instantiate it after `app.ready` since it depends on `app.getPath("userData")`.

**src/preload/webview.ts** — Preload script injected into Google webviews. Replaces the web Notification API with IPC calls to the main process so notifications go through Electron's native API. Uses a `--target-id` additional argument to namespace IPC channels per instance.

### Key patterns

- Each app instance gets its own Electron session partition (`persist:*`) for isolated cookies/storage
- Window close is intercepted to hide-to-tray instead of quitting; actual quit requires `app.isQuitting` flag
- User agent is stripped of Electron identifier to avoid Google blocking
- `contextIsolation: true` is used, with preload bridges exposing narrow IPC APIs
- `npm start` may surface an already-running single instance; quit from tray or use `npm run restart` when validating fresh local changes
