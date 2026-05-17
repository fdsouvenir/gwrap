import path from "node:path";
import { BrowserWindow, app, ipcMain, session } from "electron";
import type { AppStore } from "./store";
import type { AccountInput } from "../shared/types";
import { installContextMenu } from "./context-menu";
import { logger } from "./logger";

export interface ManageAccountsEvents {
  onAccountsChanged(): void;
}

export class ManageAccountsWindow {
  private window: BrowserWindow | null = null;

  constructor(
    private readonly store: AppStore,
    private readonly events: ManageAccountsEvents
  ) {
    ipcMain.handle("manage-accounts:list", () => this.store.getAccounts());
    ipcMain.handle("manage-accounts:save", (_event, input: AccountInput) => {
      const account = this.store.upsertAccount(input);
      this.events.onAccountsChanged();
      return account;
    });
    ipcMain.handle("manage-accounts:remove", async (_event, accountId: string) => {
      const account = this.store.getAccounts().find((entry) => entry.id === accountId);
      this.store.removeAccount(accountId);
      this.events.onAccountsChanged();
      if (account) {
        await this.clearAccountStorage(account.partition);
      }
      return this.store.getAccounts();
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

    this.window.setMenuBarVisibility(false);
    installContextMenu(this.window);
    void this.window.loadFile(path.join(app.getAppPath(), "assets", "manage-accounts.html"));
    this.window.on("closed", () => {
      this.window = null;
    });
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
    }
  }
}
