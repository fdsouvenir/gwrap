import path from "node:path";
import {
  BrowserWindow,
  ipcMain,
  screen,
  type BrowserWindowConstructorOptions,
  type Rectangle,
} from "electron";
import type { AppStore } from "./store";
import { pathToFileURL } from "node:url";
import { isTrustedUrl } from "./url-policy";
import { openExternalUrl } from "./external-links";
import { configurePermissions } from "./permissions";
import type { TargetDescriptor } from "../shared/types";
import { logger, originForLog } from "./logger";
import { RetryController } from "./retry";
import { iconPath } from "./constants";
import { installContextMenu } from "./context-menu";

export interface AppInstanceEvents {
  onWindowClosed(targetId: string): void;
}

const RETRYABLE_ERROR_CODES = new Set([-2, -6, -7, -21, -100, -101, -105, -106, -118, -137]);

export class AppInstance {
  private window: BrowserWindow | null = null;
  private lastVisible = false;
  private workspaceVisibilityTimer: NodeJS.Timeout | null = null;
  private readonly actionChannel: string;
  private readonly notificationClickChannel: string;
  private disposed = false;
  private readonly popups = new Set<BrowserWindow>();
  private boundsTimer: NodeJS.Timeout | null = null;
  private readonly errorPage = path.join(__dirname, "..", "..", "assets", "load-error.html");
  private readonly retryController: RetryController;

  constructor(
    public descriptor: TargetDescriptor,
    private readonly store: AppStore,
    private readonly events: AppInstanceEvents
  ) {
    this.actionChannel = `window-action:${this.descriptor.id}`;
    this.notificationClickChannel = `notification-click:${this.descriptor.id}`;
    this.retryController = new RetryController(3, 1500, () => {
      logger.warn("retrying-window-load", { targetId: this.descriptor.id });
      this.recoverWindow();
    });
  }

  create(initiallyVisible: boolean): BrowserWindow {
    if (this.disposed) throw new Error("Cannot recreate a disposed window");
    this.lastVisible = initiallyVisible;
    const saved = this.store.getBounds(this.descriptor.id);
    const area = screen.getDisplayMatching({ x: saved?.x ?? 0, y: saved?.y ?? 0, width: saved?.width ?? 1180, height: saved?.height ?? 860 }).workArea;
    const bounds = {
      width: Math.min(saved?.width ?? 1180, area.width),
      height: Math.min(saved?.height ?? 860, area.height),
      x: Math.max(area.x, Math.min(saved?.x ?? area.x, area.x + area.width - Math.min(saved?.width ?? 1180, area.width))),
      y: Math.max(area.y, Math.min(saved?.y ?? area.y, area.y + area.height - Math.min(saved?.height ?? 860, area.height))),
    };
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
    installContextMenu(this.window);
    this.configureWindowEvents();
    this.configureNavigation();
    this.configureActions();
    configurePermissions(this.window.webContents.session);
    this.loadTarget();
    return this.window;
  }

  isDestroyed(): boolean {
    return !this.window || this.window.isDestroyed();
  }

  surface(reason: string): void {
    if (this.disposed) return;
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

    this.promoteToCurrentWorkspace();
    if (this.window.isMinimized()) {
      this.window.restore();
    }
    this.window.show();
    this.window.focus();
    logger.info("window-surfaced", { targetId: this.descriptor.id, reason });
  }

  updateDescriptor(descriptor: TargetDescriptor): void {
    this.descriptor = descriptor;
    this.window?.setTitle(descriptor.title);
  }

  hide(): void {
    this.lastVisible = false;
    this.window?.hide();
  }

  destroy(): void {
    this.disposed = true;
    this.retryController.reset();
    if (this.boundsTimer) clearTimeout(this.boundsTimer);
    try { this.persistBounds(); } catch (error) { logger.warn("bounds-save-failed", { error: String(error) }); }
    for (const popup of this.popups) popup.destroy();
    this.popups.clear();
    this.clearWorkspaceVisibilityTimer();
    this.disposeActionHandler();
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
      this.scheduleBoundsSave();
    });

    this.window.on("move", () => {
      this.scheduleBoundsSave();
    });

    this.window.webContents.on("did-finish-load", () => {
      if (this.window?.webContents.getURL() !== pathToFileURL(this.errorPage).href) this.retryController.reset();
      logger.info("window-load-finished", { targetId: this.descriptor.id });
    });

    this.window.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3 || this.disposed) {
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
          this.showLoadError();
        }
      } else {
        this.showLoadError();
      }
    });

    this.window.webContents.on("render-process-gone", (_event, details) => {
      if (this.disposed) return;
      logger.error("render-process-gone", { targetId: this.descriptor.id, reason: details.reason });
      const scheduled = this.retryController.schedule();
      if (!scheduled) {
        logger.warn("window-recovery-retries-exhausted", { targetId: this.descriptor.id });
        this.showLoadError();
      }
    });

    this.window.webContents.on("unresponsive", () => {
      logger.warn("window-unresponsive", { targetId: this.descriptor.id });
    });

    this.window.on("closed", () => {
      this.retryController.reset();
      if (this.boundsTimer) clearTimeout(this.boundsTimer);
      this.clearWorkspaceVisibilityTimer();
      this.disposeActionHandler();
      this.window = null;
      this.events.onWindowClosed(this.descriptor.id);
      logger.info("window-closed", { targetId: this.descriptor.id });
    });
  }

  private configureNavigation(window = this.window): void {
    if (!window) return;
    const contents = window.webContents;
    contents.setWindowOpenHandler(({ url }) => {
      if (this.isInternalUrl(url)) {
        return { action: "allow", overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true, sandbox: true, nodeIntegration: false,
            preload: path.join(__dirname, "..", "preload", "webview.js"),
            additionalArguments: [`--target-id=${this.descriptor.id}`],
          },
        } };
      }
      logger.info("popup-opened-externally", { targetId: this.descriptor.id, destination: originForLog(url) });
      void openExternalUrl(url);
      return { action: "deny" };
    });
    contents.on("did-create-window", (popup) => {
      this.popups.add(popup);
      popup.on("closed", () => this.popups.delete(popup));
      installContextMenu(popup);
      this.configureNavigation(popup);
    });
    const guard = (event: Electron.Event, url: string) => {
      if (!this.isInternalUrl(url)) {
        event.preventDefault();
        logger.info("navigation-opened-externally", { targetId: this.descriptor.id, destination: originForLog(url) });
        void openExternalUrl(url);
      }
    };
    contents.on("will-navigate", guard);
    contents.on("will-redirect", (event, url, _isInPlace, isMainFrame) => {
      if (isMainFrame) guard(event, url);
    });
  }

  private configureActions(): void {
    this.disposeActionHandler();
    ipcMain.on(this.notificationClickChannel, (event) => {
      let activated = false;
      try {
        const owner = [this.window, ...this.popups].find((window) => window?.webContents === event.sender);
        if (!owner || event.senderFrame !== event.sender.mainFrame || !this.isInternalUrl(event.senderFrame.url)) {
          logger.warn("notification-click-rejected", { targetId: this.descriptor.id });
          return;
        }
        this.surface("notification");
        activated = true;
      } catch (error) {
        logger.warn("notification-activation-failed", { targetId: this.descriptor.id, error: String(error) });
      } finally {
        // A missing reply would leave the renderer blocked on sendSync.
        event.returnValue = activated;
      }
    });
    ipcMain.handle(this.actionChannel, (event, action: unknown) => {
      const owner = [this.window, ...this.popups].find((window) => window?.webContents === event.sender);
      if (!owner || event.senderFrame !== event.sender.mainFrame) throw new Error("Invalid sender");
      const url = event.senderFrame.url;
      if (action === "retry" && url === pathToFileURL(this.errorPage).href && owner === this.window) {
        this.retryController.reset();
        this.loadTarget();
      } else if (action === "surface" && this.isInternalUrl(url)) {
        this.surface("notification");
        if (owner !== this.window) { owner.show(); owner.focus(); }
      } else {
        throw new Error("Invalid window action");
      }
    });
  }

  private isInternalUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      if (parsed.hostname === "www.google.com" && ["/url", "/imgres"].includes(parsed.pathname)) return false;
      return isTrustedUrl(url, this.descriptor.internalOrigins);
    } catch { return false; }
  }

  reload(): void {
    this.retryController.reset();
    this.loadTarget();
  }

  private loadTarget(): void {
    if (this.disposed || !this.window || this.window.isDestroyed()) return;
    void this.window.loadURL(this.descriptor.url, { userAgent: this.sanitizedUserAgent() }).catch(() => {
      // did-fail-load owns recovery; avoid an unhandled loadURL rejection.
    });
  }

  private showLoadError(): void {
    if (this.disposed || !this.window || this.window.isDestroyed()) return;
    void this.window.loadFile(this.errorPage).catch((error) => logger.warn("error-page-failed", { error: String(error) }));
  }

  private scheduleBoundsSave(): void {
    if (this.boundsTimer) clearTimeout(this.boundsTimer);
    this.boundsTimer = setTimeout(() => {
      this.boundsTimer = null;
      try { this.persistBounds(); } catch (error) { logger.warn("bounds-save-failed", { error: String(error) }); }
    }, 400);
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

    const bounds = this.window.getNormalBounds() as Rectangle;
    this.store.saveBounds(this.descriptor.id, {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
    });
  }

  private recoverWindow(): void {
    if (this.disposed) return;
    if (!this.window || this.window.isDestroyed() || this.window.webContents.isCrashed()) {
      this.recreateWindow(this.lastVisible);
      return;
    }

    this.loadTarget();
  }

  private recreateWindow(initiallyVisible: boolean): void {
    this.clearWorkspaceVisibilityTimer();
    for (const popup of this.popups) popup.destroy();
    this.popups.clear();
    if (this.window && !this.window.isDestroyed()) {
      this.window.removeAllListeners();
      this.window.destroy();
    }

    this.window = null;
    this.create(initiallyVisible);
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

  private disposeActionHandler(): void {
    ipcMain.removeHandler(this.actionChannel);
    ipcMain.removeAllListeners(this.notificationClickChannel);
  }
}
