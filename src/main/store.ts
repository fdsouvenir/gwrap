import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { app } from "electron";
import { APP_NAME, STORE_FILENAME } from "./constants";
import { uniqueAccountId } from "./account-utils";
import type { Account, AccountInput, AppSettings, BoundsSnapshot } from "../shared/types";

const DEFAULT_SETTINGS: AppSettings = { version: 1, accounts: [], windowBounds: {} };

function validBounds(value: unknown): value is BoundsSnapshot {
  if (!value || typeof value !== "object") return false;
  const bounds = value as BoundsSnapshot;
  return Number.isFinite(bounds.width) && bounds.width > 0 && Number.isFinite(bounds.height) && bounds.height > 0 &&
    (bounds.x === undefined || Number.isFinite(bounds.x)) && (bounds.y === undefined || Number.isFinite(bounds.y));
}

function validateSettings(value: unknown): AppSettings {
  if (!value || typeof value !== "object") throw new Error("Invalid settings");
  const data = value as AppSettings;
  if (data.version !== 1 || !Array.isArray(data.accounts) || !data.windowBounds || typeof data.windowBounds !== "object" || Array.isArray(data.windowBounds)) throw new Error("Invalid settings structure");
  const ids = new Set<string>();
  const partitions = new Set<string>();
  for (const account of data.accounts) {
    if (!account || typeof account.id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(account.id) ||
      typeof account.name !== "string" || !account.name.trim() ||
      typeof account.partition !== "string" || !/^persist:[a-zA-Z0-9_-]+$/.test(account.partition) ||
      typeof account.gmailEnabled !== "boolean" || typeof account.calendarEnabled !== "boolean" ||
      ids.has(account.id) || partitions.has(account.partition)) throw new Error("Invalid account settings");
    ids.add(account.id);
    partitions.add(account.partition);
  }
  if (!Object.values(data.windowBounds).every(validBounds)) throw new Error("Invalid window geometry");
  return data;
}

export class AppStore {
  private readonly storePath: string;
  private settings: AppSettings;
  private committed: AppSettings = structuredClone(DEFAULT_SETTINGS);
  recoveryNotice: string | null = null;

  constructor() {
    this.storePath = path.join(app.getPath("userData"), STORE_FILENAME);
    this.settings = this.load();
    this.committed = structuredClone(this.settings);
  }

  getSettings(): AppSettings { return structuredClone(this.settings); }
  getAccounts(): Account[] { return structuredClone(this.settings.accounts); }

  upsertAccount(input: AccountInput): Account {
    if (!input || typeof input.name !== "string" || !input.name.trim() || input.name.length > 200 ||
      typeof input.gmailEnabled !== "boolean" || typeof input.calendarEnabled !== "boolean" ||
      (input.id !== undefined && typeof input.id !== "string")) throw new Error("Enter a valid account name and app selections");
    const existing = this.settings.accounts.find((account) => account.id === input.id);
    if (input.id !== undefined && !existing) throw new Error("Account no longer exists");
    const account: Account = existing ?? {
      id: uniqueAccountId(input.name, this.settings.accounts), name: input.name.trim(),
      partition: `persist:account-${randomUUID()}`, gmailEnabled: false, calendarEnabled: false,
    };
    account.name = input.name.trim();
    account.gmailEnabled = input.gmailEnabled;
    account.calendarEnabled = input.calendarEnabled;
    if (!existing) this.settings.accounts.push(account);
    this.persist();
    return structuredClone(account);
  }

  removeAccount(accountId: string): void {
    this.settings.accounts = this.settings.accounts.filter((account) => account.id !== accountId);
    for (const targetId of Object.keys(this.settings.windowBounds)) {
      if (targetId.endsWith(`:${accountId}`)) delete this.settings.windowBounds[targetId];
    }
    this.persist();
  }

  saveBounds(targetId: string, bounds: BoundsSnapshot): void {
    if (!validBounds(bounds)) return;
    this.settings.windowBounds[targetId] = bounds;
    this.persist();
  }

  getBounds(targetId: string): BoundsSnapshot | undefined {
    return structuredClone(this.settings.windowBounds[targetId]);
  }

  private load(): AppSettings {
    if (fs.existsSync(this.storePath)) {
      try { return validateSettings(JSON.parse(fs.readFileSync(this.storePath, "utf8"))); }
      catch (error) {
        const backup = this.loadBackup();
        if (!backup) throw new Error(`Cannot read account settings at ${this.storePath}. The original file has been preserved. ${String(error)}`);
        const preserved = `${this.storePath}.damaged-${Date.now()}`;
        fs.copyFileSync(this.storePath, preserved, fs.constants.COPYFILE_EXCL);
        this.atomicWrite(this.storePath, backup);
        this.recoveryNotice = `Account settings were restored from a backup. The damaged file was preserved at ${preserved}. Recent changes may need to be repeated.`;
        return backup;
      }
    }
    const backup = this.loadBackup();
    if (backup) {
      this.atomicWrite(this.storePath, backup);
      this.recoveryNotice = "Missing account settings were restored from a backup.";
      return backup;
    }
    if (fs.existsSync(`${this.storePath}.bak`)) throw new Error("The settings backup is damaged. It has been preserved for recovery.");
    for (const legacyPath of [
      path.join(app.getPath("appData"), "gwrap-linux", "gmail-accounts.json"),
      path.join(app.getPath("appData"), APP_NAME, "gmail-accounts.json"),
      path.join(app.getPath("appData"), "gmessage-desktop", "gmail-accounts.json"),
    ]) {
      if (!fs.existsSync(legacyPath)) continue;
      const legacy = JSON.parse(fs.readFileSync(legacyPath, "utf8")) as Account[];
      if (!Array.isArray(legacy)) throw new Error(`Invalid legacy account file: ${legacyPath}`);
      if (!legacy.length) continue;
      const migrated = validateSettings({ version: 1, accounts: legacy.map((account) => ({ ...account, gmailEnabled: true, calendarEnabled: true })), windowBounds: {} });
      this.atomicWrite(`${this.storePath}.bak`, migrated);
      this.atomicWrite(this.storePath, migrated);
      return migrated;
    }
    return structuredClone(DEFAULT_SETTINGS);
  }

  private loadBackup(): AppSettings | null {
    try { return validateSettings(JSON.parse(fs.readFileSync(`${this.storePath}.bak`, "utf8"))); }
    catch { return null; }
  }

  private atomicWrite(destination: string, settings: AppSettings): void {
    fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
    const temporary = `${destination}.${randomUUID()}.tmp`;
    try {
      const fd = fs.openSync(temporary, "wx", 0o600);
      try { fs.writeFileSync(fd, JSON.stringify(settings, null, 2)); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      fs.renameSync(temporary, destination);
      const directory = fs.openSync(path.dirname(destination), "r");
      try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }

  private persist(): void {
    try {
      this.atomicWrite(`${this.storePath}.bak`, this.committed);
      this.atomicWrite(this.storePath, this.settings);
      this.committed = structuredClone(this.settings);
    } catch (error) {
      this.settings = structuredClone(this.committed);
      throw error;
    }
  }
}
