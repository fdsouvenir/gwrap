import { app } from "electron";
import { APP_ID, APP_NAME, messagesTarget } from "./constants";
import { logger } from "./logger";
import { AppStore } from "./store";
import { WindowManager } from "./window-manager";
import { TrayController } from "./tray";
import { ManageAccountsWindow } from "./manage-accounts-window";

declare global {
  var __GWARP_QUITTING__: boolean | undefined;
}

if (process.platform === "linux" && process.env.XDG_SESSION_TYPE === "wayland") {
  app.commandLine.appendSwitch("enable-features", "UseOzonePlatform");
  app.commandLine.appendSwitch("ozone-platform-hint", "auto");
}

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

app.whenReady().then(() => {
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
  let trayController: TrayController | null = null;
  windowManager = new WindowManager(store, {
    onTargetsChanged: () => trayController?.rebuild(),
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

  windowManager.initialize();
  trayController.create();
});

app.on("before-quit", () => {
  global.__GWARP_QUITTING__ = true;
});
