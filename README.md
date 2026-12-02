# gwrap

Linux desktop windows for Google Messages, Gmail, and Calendar, with separate persistent sign-ins for each configured account.

## Install on Ubuntu

Use Node.js 24 or newer and npm. From this checkout:

```sh
npm ci
npm run install:desktop
```

To obtain the source first, run `git clone https://github.com/fdsouvenir/gwrap.git` and `cd gwrap`.

This builds the Debian package and AppImage, installs the Debian package using `sudo`, and replaces the user's old checkout launcher with the packaged desktop entry. The previous entry is backed up next to it. The installed app runs from `/opt/gwrap` without Node.js, npm, or this checkout. Quit gwrap before reinstalling, then launch it from the applications menu. The installer does not remove account settings.

The Debian package configures an application-specific AppArmor profile on supported Ubuntu releases. Do not disable Ubuntu's user-namespace restrictions globally or launch gwrap with `--no-sandbox`. Prefer the Debian package on Ubuntu; an AppImage may require separate sandbox configuration.

## Develop

```sh
npm ci
npm start
```

`npm start` compiles the source and launches Electron with sandboxing. If the development Electron helper needs setup on this machine:

```sh
sudo chown root:root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

Dependency reinstalls can replace that helper. `npm run restart` restarts a checkout-launched instance; quit an installed instance from its tray first because all instances share a single-instance lock.

## Use

- Use the tray to open Messages, Gmail, Calendar, or Manage Accounts.
- Press **Alt** to reveal the application menu if the tray is unavailable.
- **Ctrl+,** opens Manage Accounts. **Ctrl+R** reloads the open app targets.
- Closing a primary app window hides it; Quit exits gwrap.
- Right-click shows a Chrome-like menu for links, images, text, and spelling wherever the Google app does not provide its own menu. Links open in your default browser.
- Notification clicks restore the matching app window on the current workspace. Linux launches use X11/XWayland because Electron's native Wayland windows cannot perform that workspace move. An explicit `--ozone-platform=wayland` override retains native Wayland behavior.
- Removing an account asks for confirmation, closes its windows, and clears its local sign-in and cached data. This does not delete the Google account.
- Camera/microphone access requires approval, scoped to the requesting Google app for the current gwrap session.
- Enable notifications in the Google web app and your desktop notification settings. Document notifications retain the browser's native events and close behavior; clicking one also surfaces its window. Service-worker notifications are not replaced with a custom shim. In isolated Electron 44 verification, `showNotification()` resolved but `getNotifications()` did not complete; service-worker delivery and click handling remain unverified.

## Recovery and troubleshooting

Settings are stored in `~/.config/gwrap/settings.json` with a previous valid snapshot in `settings.json.bak`. Interrupted writes use atomic replacement. A valid backup is recovered with a visible notice; damaged originals are preserved. If both files are invalid, startup stops with an error instead of overwriting them.

Logs are in `~/.config/gwrap/logs/gwrap.log` (tray → **Open Logs Folder**). Each launch records the version, Electron version, display backend, and whether it is the installed or checkout build; links sent to the browser and permission decisions are logged by origin only. Unexpected main-process errors are logged and shown in a dialog before gwrap quits. To diagnose a desktop startup failure, run `/opt/gwrap/gwrap` in a terminal. For a development launch, run `npm start`. A blank/offline page retries automatically and then offers a **Try again** button.

Account sessions live under Electron's user-data directory. Back up the whole directory while gwrap is closed before moving machines or making manual repairs. Legacy account metadata is migrated when current settings are absent; cross-application session directories are not automatically moved.

## Verify and package

```sh
npm run compile
npm test
npm run build
```

Tests cover URL boundaries, settings recovery/write failures, recovery timer cancellation, account IDs, context menus, and log redaction. Manual checks should include Google sign-in, notification delivery/clicks, popups, tray behavior, and a sandboxed installed launch on the target desktop.

`build/`, `dist/`, and `node_modules/` are generated and must not be committed. Review dependency advisories before upgrading; do not blindly apply `npm audit fix --force`. Some remaining moderate advisories are in the packaging toolchain, not bundled application JavaScript.

## Source layout

- `src/main/` — Electron startup, windows, tray, account storage, permissions, and retry handling
- `src/preload/` — isolated bridges for webview and account-management windows
- `assets/` — account-management and connection-recovery UI
- `tests/` — focused Vitest regression coverage

## Release

Changes on `main` run compilation, tests, and Linux packaging in GitHub Actions. To release, commit the product changes, add `release-notes/<version>.md`, then update both npm version files. After local validation and a clean worktree, push the branch, wait for its checks, and push an annotated `v<version>` tag. The tag workflow checks that the version and notes match, rebuilds the packages, and publishes a GitHub release with Debian and AppImage downloads. There is no npm package publication.
