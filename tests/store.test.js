import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ directory: "" }));
vi.mock("electron", () => ({ app: { getPath: () => state.directory } }));
import { AppStore } from "../src/main/store";

beforeEach(() => { state.directory = fs.mkdtempSync(path.join(os.tmpdir(), "gwrap-store-test-")); });
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(state.directory, { recursive: true, force: true }); });
const input = { name: "Personal", gmailEnabled: true, calendarEnabled: true };

describe("settings recovery", () => {
  it("preserves unreadable settings when there is no valid backup", () => {
    const file = path.join(state.directory, "settings.json");
    fs.writeFileSync(file, "{broken");
    expect(() => new AppStore()).toThrow("preserved");
    expect(fs.readFileSync(file, "utf8")).toBe("{broken");
  });
  it("recovers a validated backup and preserves the damaged original", () => {
    const store = new AppStore();
    store.upsertAccount(input);
    store.saveBounds("messages", { width: 1000, height: 800 });
    fs.writeFileSync(path.join(state.directory, "settings.json"), "{broken");
    const recovered = new AppStore();
    expect(recovered.getAccounts()[0].name).toBe("Personal");
    expect(recovered.recoveryNotice).toContain("restored");
    expect(fs.readdirSync(state.directory).some(name => name.includes(".damaged-"))).toBe(true);
  });
  it("retains disk and in-memory accounts if replacement fails", () => {
    const store = new AppStore();
    const account = store.upsertAccount(input);
    const rename = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (to === path.join(state.directory, "settings.json")) throw new Error("disk error");
      rename(from, to);
    });
    expect(() => store.removeAccount(account.id)).toThrow("disk error");
    expect(store.getAccounts()).toHaveLength(1);
    expect(new AppStore().getAccounts()).toHaveLength(1);
  });
});
