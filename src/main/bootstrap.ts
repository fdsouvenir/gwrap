import { app, dialog, Menu } from "electron";
import { APP_ID, APP_NAME, messagesTarget, gmailTarget, calendarTarget } from "./constants";
import { logger } from "./logger";
import { AppStore } from "./store";
import { WindowManager } from "./window-manager";
import { TrayController } from "./tray";
import { ManageAccountsWindow } from "./manage-accounts-window";

declare global {
  var __GWARP_QUITTING__: boolean | undefined;
}

// Ozone chooses its backend before bootstrap runs. Relaunch direct invocations
// with X11/XWayland so Electron can move windows to the current workspace.
// Preserve an explicitly requested backend and pure Wayland environments.
if (process.platform === "linux" && process.env.DISPLAY &&
    !process.argv.some((arg) => arg.startsWith("--ozone-platform")) &&
    app.commandLine.getSwitchValue("ozone-platform") !== "x11") {
  app.relaunch({ args: [...process.argv.slice(1), "--ozone-platform=x11"] });
  app.exit(0);
}

app.enableSandbox();

app.setName(APP_NAME);
(app as typeof app & { setDesktopName?: (name: string) => void }).setDesktopName?.(`${APP_NAME}.desktop`);
app.setAppUserModelId(APP_ID);

const gotLock = app.requestSingleInstanceLock();

let windowManager: WindowManager | null = null;

if (!gotLock) {
  app.quit();
}

app.on("second-instance", () => {
  windowManager?.surfaceTarget(messagesTarget().id, "second-instance");
});

if (gotLock) app.whenReady().then(() => {
  logger.init();
  logger.info("app-ready");

  process.on("uncaughtException", (error) => {
    logger.error("uncaught-exception", { message: error.message, stack: error.stack });
  });

  process.on("unhandledRejection", (reason) => {
    logger.error("unhandled-rejection", { reason: String(reason) });
  });

  app.on("child-process-gone", (_event, details) => {
    logger.warn("child-process-gone", {
      type: details.type,
      reason: details.reason,
      serviceName: details.serviceName ?? null,
    });
  });

  const store = new AppStore();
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
  dialog.showErrorBox("gwrap could not start", String(error));
  app.quit();
});

app.on("before-quit", () => {
  global.__GWARP_QUITTING__ = true;
  windowManager?.destroyAll();
});
