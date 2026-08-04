# gwrap

gwrap is a Linux desktop wrapper for Google Messages, Gmail, and Google Calendar. It runs the web apps in Electron windows, keeps separate persistent sessions for configured accounts, and exposes the windows through a system-tray menu.

## What it is for

Use gwrap when you want Google Messages and selected Gmail or Calendar accounts to behave like separate desktop windows on Linux. Google Messages is always available; Gmail and Calendar windows are enabled per account from **Manage Accounts**. Window positions and account settings are stored in Electron's local user-data directory.

## Requirements

- Linux
- Node.js and npm

## Basic usage

Clone the repository, install dependencies, and start the app:

```sh
git clone https://github.com/fdsouvenir/gwrap.git
cd gwrap
npm install
npm start
```

The app opens Google Messages and adds a **gwrap** tray icon. Use the tray menu to open Messages, manage accounts, or open an enabled Gmail or Calendar account. Sign in inside each app window; each configured account uses its own persistent Electron partition.

Run the tests:

```sh
npm test
```

Build Linux packages:

```sh
npm run build
```

The Electron Builder configuration produces Debian and AppImage targets.

## Source layout

- `src/main/` — Electron startup, windows, tray menu, account storage, notifications, and retry handling
- `src/preload/` — isolated bridges for webview and account-management windows
- `assets/` — account-management UI
- `tests/` — Vitest coverage for account utilities
