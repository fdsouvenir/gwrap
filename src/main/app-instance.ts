import path from "node:path";
import {
  BrowserWindow,
  ipcMain,
  shell,
  type BrowserWindowConstructorOptions,
  type Rectangle,
} from "electron";
import type { AppStore } from "./store";
import type { NativeNotifications } from "./notifications";
import type { TargetDescriptor } from "../shared/types";
import { logger } from "./logger";
import { RetryController } from "./retry";
import { iconPath } from "./constants";
import { installContextMenu } from "./context-menu";

export interface AppInstanceEvents {
  onWindowClosed(targetId: string): void;
}

const RETRYABLE_ERROR_CODES = new Set([-2, -3, -6, -7, -21, -100, -101, -105, -106, -118, -137]);

export class AppInstance {
  private window: BrowserWindow | null = null;
  private lastVisible = false;
  private workspaceVisibilityTimer: NodeJS.Timeout | null = null;
  private readonly notificationChannel: string;
  private readonly retryController: RetryController;

  constructor(
    readonly descriptor: TargetDescriptor,
    private readonly store: AppStore,
    private readonly notifications: NativeNotifications,
    private readonly events: AppInstanceEvents
  ) {
    this.notificationChannel = `web-notification:${this.descriptor.id}`;
    this.retryController = new RetryController(3, 1500, () => {
      logger.warn("retrying-window-load", { targetId: this.descriptor.id });
      this.recoverWindow();
    });
  }

  create(initiallyVisible: boolean): BrowserWindow {
    this.lastVisible = initiallyVisible;
    const bounds = this.store.getBounds(this.descriptor.id);
    const options: BrowserWindowConstructorOptions = {
      width: bounds?.width ?? 1180,
      height: bounds?.height ?? 860,
      x: bounds?.x,
      y: bounds?.y,
      show: initiallyVisible,
      title: this.descriptor.title,
      icon: iconPath(this.descriptor.icon),
      autoHideMenuBar: true,
      backgroundColor: "#101318",
      webPreferences: {
        partition: this.descriptor.partition,
        preload: path.join(__dirname, "..", "preload", "webview.js"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
        additionalArguments: [`--target-id=${this.descriptor.id}`],
      },
    };

    this.window = new BrowserWindow(options);
    this.window.setMenuBarVisibility(false);
    installContextMenu(this.window, "page-first");
    this.configureWindowEvents();
    this.configureNavigation();
    this.configureNotifications();
    this.configurePermissions();
    void this.window.loadURL(this.descriptor.url, { userAgent: this.sanitizedUserAgent() });
    return this.window;
  }

  isDestroyed(): boolean {
    return !this.window || this.window.isDestroyed();
  }

  surface(reason: string): void {
    this.retryController.reset();
    this.lastVisible = true;

    if (!this.window || this.window.isDestroyed()) {
      this.create(true);
      logger.info("window-recreated", { targetId: this.descriptor.id, reason });
      return;
    }

    if (this.window.webContents.isCrashed()) {
      this.recreateWindow(true);
      logger.warn("window-recreated-after-crash", { targetId: this.descriptor.id, reason });
      return;
    }

    if (this.window.isMinimized()) {
      this.window.restore();
    }

    this.promoteToCurrentWorkspace();
    this.window.show();
    this.window.focus();
    logger.info("window-surfaced", { targetId: this.descriptor.id, reason });
  }

  hide(): void {
    this.lastVisible = false;
    this.window?.hide();
  }

  destroy(): void {
    this.clearWorkspaceVisibilityTimer();
    this.disposeNotificationHandler();
    if (this.window && !this.window.isDestroyed()) {
      this.window.destroy();
    }
    this.window = null;
  }

  private configureWindowEvents(): void {
    if (!this.window) {
      return;
    }

    this.window.on("close", (event) => {
      const currentWindow = this.window;
      if (!currentWindow || currentWindow.isDestroyed()) {
        return;
      }

      if ((global as typeof global & { __GWARP_QUITTING__?: boolean }).__GWARP_QUITTING__) {
        return;
      }

      event.preventDefault();
      this.lastVisible = false;
      currentWindow.hide();
      logger.info("window-hidden", { targetId: this.descriptor.id, reason: "close" });
    });

    this.window.on("resize", () => {
      this.persistBounds();
    });

    this.window.on("move", () => {
      this.persistBounds();
    });

    this.window.webContents.on("did-finish-load", () => {
      this.retryController.reset();
      logger.info("window-load-finished", { targetId: this.descriptor.id });
    });

    this.window.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) {
        return;
      }

      logger.warn("window-load-failed", {
        targetId: this.descriptor.id,
        errorCode,
        errorDescription,
        validatedURL,
      });

      if (RETRYABLE_ERROR_CODES.has(errorCode)) {
        const scheduled = this.retryController.schedule();
        if (!scheduled) {
          logger.warn("window-load-retries-exhausted", { targetId: this.descriptor.id });
        }
      }
    });

    this.window.webContents.on("render-process-gone", (_event, details) => {
      logger.error("render-process-gone", { targetId: this.descriptor.id, reason: details.reason });
      const scheduled = this.retryController.schedule();
      if (!scheduled) {
        logger.warn("window-recovery-retries-exhausted", { targetId: this.descriptor.id });
      }
    });

    this.window.webContents.on("unresponsive", () => {
      logger.warn("window-unresponsive", { targetId: this.descriptor.id });
    });

    this.window.on("closed", () => {
      this.disposeNotificationHandler();
      this.window = null;
      this.events.onWindowClosed(this.descriptor.id);
      logger.info("window-closed", { targetId: this.descriptor.id });
    });
  }

  private configureNavigation(): void {
    if (!this.window) {
      return;
    }

    this.window.webContents.setWindowOpenHandler(({ url }) => {
      if (!this.isInternalUrl(url)) {
        void this.openExternalUrl(url);
      }
      return { action: "deny" };
    });

    this.window.webContents.on("will-navigate", (event, url) => {
      if (!this.isInternalUrl(url)) {
        event.preventDefault();
        void this.openExternalUrl(url);
      }
    });
  }

  private configurePermissions(): void {
    if (!this.window) {
      return;
    }

    this.window.webContents.session.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(permission === "notifications" || permission === "media");
    });
  }

  private configureNotifications(): void {
    this.disposeNotificationHandler();
    ipcMain.handle(this.notificationChannel, (_event, payload) => {
      this.notifications.show(this.descriptor.id, this.descriptor.icon, payload);
    });
  }

  private isInternalUrl(url: string): boolean {
    try {
      const parsed = new URL(url);

      if (this.isGoogleRedirectUrl(parsed)) {
        return false;
      }

      return this.descriptor.internalOrigins.some((origin) => url.startsWith(origin));
    } catch {
      return false;
    }
  }

  private sanitizedUserAgent(): string {
    if (!this.window) {
      return "";
    }

    return this.window.webContents.session.getUserAgent().replace(/Electron\/\S+\s/, "");
  }

  private persistBounds(): void {
    if (!this.window || this.window.isDestroyed()) {
      return;
    }

    const bounds = this.window.getBounds() as Rectangle;
    this.store.saveBounds(this.descriptor.id, {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
    });
  }

  private recoverWindow(): void {
    if (!this.window || this.window.isDestroyed() || this.window.webContents.isCrashed()) {
      this.recreateWindow(this.lastVisible);
      return;
    }

    void this.window.webContents.reloadIgnoringCache();
  }

  private recreateWindow(initiallyVisible: boolean): void {
    this.clearWorkspaceVisibilityTimer();
    if (this.window && !this.window.isDestroyed()) {
      this.window.removeAllListeners();
      this.window.destroy();
    }

    this.window = null;
    this.create(initiallyVisible);
  }

  private async openExternalUrl(url: string): Promise<void> {
    const targetUrl = this.unwrapExternalUrl(url);
    logger.info("open-external-url", { targetId: this.descriptor.id, url: targetUrl });

    try {
      await shell.openExternal(targetUrl);
    } catch (error) {
      logger.error("open-external-url-failed", {
        targetId: this.descriptor.id,
        url: targetUrl,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private unwrapExternalUrl(url: string): string {
    try {
      const parsed = new URL(url);
      if (!this.isGoogleRedirectUrl(parsed)) {
        return url;
      }

      const redirected = parsed.searchParams.get("q") ?? parsed.searchParams.get("url");
      return redirected || url;
    } catch {
      return url;
    }
  }

  private isGoogleRedirectUrl(url: URL): boolean {
    return url.hostname === "www.google.com" && (url.pathname === "/url" || url.pathname === "/imgres");
  }

  private promoteToCurrentWorkspace(): void {
    if (!this.window || process.platform !== "linux") {
      return;
    }

    this.clearWorkspaceVisibilityTimer();
    this.window.setVisibleOnAllWorkspaces(true);
    this.workspaceVisibilityTimer = setTimeout(() => {
      this.workspaceVisibilityTimer = null;
      if (!this.window || this.window.isDestroyed()) {
        return;
      }
      this.window.setVisibleOnAllWorkspaces(false);
    }, 1200);
  }

  private clearWorkspaceVisibilityTimer(): void {
    if (this.workspaceVisibilityTimer) {
      clearTimeout(this.workspaceVisibilityTimer);
      this.workspaceVisibilityTimer = null;
    }
  }

  private disposeNotificationHandler(): void {
    ipcMain.removeHandler(this.notificationChannel);
  }
}
