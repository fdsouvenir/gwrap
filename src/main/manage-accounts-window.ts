import path from "node:path";
import { pathToFileURL } from "node:url";
import { BrowserWindow, app, ipcMain, session, dialog } from "electron";
import type { AppStore } from "./store";
import type { AccountInput } from "../shared/types";
import { installContextMenu } from "./context-menu";
import { logger } from "./logger";

export interface ManageAccountsEvents {
  onAccountsChanged(): void;
}

export class ManageAccountsWindow {
  private window: BrowserWindow | null = null;
  private removing = new Set<string>();

  constructor(
    private readonly store: AppStore,
    private readonly events: ManageAccountsEvents
  ) {
    ipcMain.handle("manage-accounts:list", (event) => { this.validateSender(event); return this.store.getAccounts(); });
    ipcMain.handle("manage-accounts:save", (event, input: AccountInput) => {
      this.validateSender(event);
      if (input?.id && this.removing.has(input.id)) throw new Error("Account removal is in progress");
      const account = this.store.upsertAccount(input);
      this.events.onAccountsChanged();
      return account;
    });
    ipcMain.handle("manage-accounts:remove", async (event, accountId: string) => {
      this.validateSender(event);
      if (typeof accountId !== "string" || this.removing.has(accountId)) throw new Error("Invalid account removal");
      const account = this.store.getAccounts().find((entry) => entry.id === accountId);
      if (!account || !this.window) throw new Error("Account no longer exists");
      this.removing.add(accountId);
      try {
        const { response } = await dialog.showMessageBox(this.window, {
          type: "question", title: "Remove account",
          message: `Remove ${account.name}?`,
          detail: "This closes its windows and clears its saved sign-in and cached data on this computer.",
          buttons: ["Cancel", "Remove"], defaultId: 0, cancelId: 0,
        });
        if (response !== 1) return this.store.getAccounts();
        const previous = { ...account };
        this.store.upsertAccount({ ...account, gmailEnabled: false, calendarEnabled: false });
        this.events.onAccountsChanged();
        try {
          await this.clearAccountStorage(account.partition);
          this.store.removeAccount(accountId);
        } catch (error) {
          this.store.upsertAccount(previous);
          throw error;
        } finally { this.events.onAccountsChanged(); }
        return this.store.getAccounts();
      } finally { this.removing.delete(accountId); }
    });
  }

  show(): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.show();
      this.window.focus();
      return;
    }

    this.window = new BrowserWindow({
      width: 620,
      height: 720,
      title: "Manage Accounts",
      autoHideMenuBar: true,
      backgroundColor: "#f6f4ee",
      webPreferences: {
        preload: path.join(__dirname, "..", "preload", "manage-accounts.js"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
      },
    });

    this.window.webContents.on("will-navigate", (event) => event.preventDefault());
    this.window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    this.window.setMenuBarVisibility(false);
    installContextMenu(this.window, { navigation: false });
    void this.window.loadFile(path.join(app.getAppPath(), "assets", "manage-accounts.html"));
    this.window.on("closed", () => {
      this.window = null;
    });
  }

  private validateSender(event: Electron.IpcMainInvokeEvent): void {
    const expected = pathToFileURL(path.join(app.getAppPath(), "assets", "manage-accounts.html")).href;
    if (!this.window || event.sender !== this.window.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== expected) {
      throw new Error("Invalid account-management sender");
    }
  }

  private async clearAccountStorage(partition: string): Promise<void> {
    try {
      const accountSession = session.fromPartition(partition);
      await accountSession.clearStorageData();
      await accountSession.clearCache();
      logger.info("account-storage-cleared", { partition });
    } catch (error) {
      logger.warn("account-storage-clear-failed", {
        partition,
        error: error instanceof Error ? error.message : String(error),
      });
      throw new Error("Could not finish clearing account data. Please try removing the account again.");
    }
  }
}
