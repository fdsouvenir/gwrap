import { app, dialog, Menu, shell } from "electron";
import { APP_ID, APP_NAME, messagesTarget, gmailTarget, calendarTarget } from "./constants";
import { logger } from "./logger";
import { AppStore } from "./store";
import { WindowManager } from "./window-manager";
import { TrayController } from "./tray";
import { ManageAccountsWindow } from "./manage-accounts-window";

declare global {
  var __GWARP_QUITTING__: boolean | undefined;
}

app.setName(APP_NAME);
(app as typeof app & { setDesktopName?: (name: string) => void }).setDesktopName?.(`${APP_NAME}.desktop`);
app.setAppUserModelId(APP_ID);

// Start logging before anything else so early failures and relaunches are recorded.
logger.init();
let fatalShown = false;
function fail(event: string, error: unknown): void {
  const detail = error instanceof Error ? error.stack ?? error.message : String(error);
  logger.error(event, { error: detail });
  if (fatalShown) return;
  fatalShown = true;
  if (app.isReady()) dialog.showErrorBox("gwrap hit an unexpected error and will quit", `${detail}\n\nDetails were saved to ${logger.directory}.`);
  global.__GWARP_QUITTING__ = true;
  app.exit(1);
}
process.on("uncaughtException", (error) => fail("uncaught-exception", error));
process.on("unhandledRejection", (reason) => {
  logger.error("unhandled-rejection", { reason: reason instanceof Error ? reason.stack ?? reason.message : String(reason) });
});
app.on("child-process-gone", (_event, details) => {
  logger.warn("child-process-gone", { type: details.type, reason: details.reason, exitCode: details.exitCode, serviceName: details.serviceName ?? null });
});

logger.info("app-starting", {
  version: app.getVersion(),
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  packaged: app.isPackaged,
  execPath: process.execPath,
  ozonePlatform: app.commandLine.getSwitchValue("ozone-platform") || null,
  sessionType: process.env.XDG_SESSION_TYPE ?? null,
  desktop: process.env.XDG_CURRENT_DESKTOP ?? null,
});

// Ozone chooses its backend before bootstrap runs. Relaunch direct invocations
// with X11/XWayland so Electron can move windows to the current workspace.
// Preserve an explicitly requested backend and pure Wayland environments.
if (process.platform === "linux" && process.env.DISPLAY &&
    !process.argv.some((arg) => arg.startsWith("--ozone-platform")) &&
    app.commandLine.getSwitchValue("ozone-platform") !== "x11") {
  logger.info("relaunching-with-x11");
  app.relaunch({ args: [...process.argv.slice(1), "--ozone-platform=x11"] });
  app.exit(0);
}

app.enableSandbox();

const gotLock = app.requestSingleInstanceLock();

let windowManager: WindowManager | null = null;

if (!gotLock) {
  logger.info("handing-off-to-running-instance");
  app.quit();
}

app.on("second-instance", () => {
  windowManager?.surfaceTarget(messagesTarget().id, "second-instance");
});

if (gotLock) app.whenReady().then(() => {
  logger.info("app-ready");

  const store = new AppStore();
  if (store.recoveryNotice) logger.warn("settings-recovered", { detail: store.recoveryNotice });
  if (store.recoveryNotice) void dialog.showMessageBox({ type: "warning", message: "Settings recovered", detail: store.recoveryNotice });
  let trayController: TrayController | null = null;
  const rebuildMenu = () => {
    const targets = [messagesTarget(), ...store.getAccounts().flatMap((account) => [
      ...(account.gmailEnabled ? [gmailTarget(account)] : []),
      ...(account.calendarEnabled ? [calendarTarget(account)] : []),
    ])];
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: "gwrap", submenu: [
        { label: "Manage Accounts", accelerator: "CmdOrCtrl+,", click: () => manageAccountsWindow.show() },
        { label: "Reload Apps", accelerator: "CmdOrCtrl+R", click: () => windowManager?.reloadAll() },
        { label: "Open Logs Folder", click: () => { void shell.openPath(logger.directory); } },
        { type: "separator" }, { role: "quit" },
      ] },
      { label: "Apps", submenu: targets.map((target) => ({ label: target.title, click: () => windowManager?.surfaceTarget(target.id, "menu") })) },
      { role: "editMenu" },
    ]));
  };
  windowManager = new WindowManager(store, {
    onTargetsChanged: () => { trayController?.rebuild(); rebuildMenu(); },
  });

  const manageAccountsWindow = new ManageAccountsWindow(store, {
    onAccountsChanged: () => {
      windowManager?.syncWithStore();
    },
  });

  trayController = new TrayController(
    windowManager,
    () => manageAccountsWindow.show(),
    () => { void shell.openPath(logger.directory); },
    () => {
      global.__GWARP_QUITTING__ = true;
      windowManager?.destroyAll();
      app.quit();
    }
  );

  rebuildMenu();
  windowManager.initialize();
  trayController.create();
}).catch((error) => {
  // Without this the app would sit with no windows and no tray icon.
  logger.error("startup-failed", { error: error instanceof Error ? error.stack ?? error.message : String(error) });
  dialog.showErrorBox("gwrap could not start", `${String(error)}\n\nDetails were saved to ${logger.directory}.`);
  global.__GWARP_QUITTING__ = true;
  app.exit(1);
});

app.on("before-quit", () => {
  global.__GWARP_QUITTING__ = true;
  windowManager?.destroyAll();
});
