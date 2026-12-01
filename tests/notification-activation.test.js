import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ handlers: new Map() }));
vi.mock("electron", () => ({
  app: { getAppPath: () => "/tmp" },
  ipcMain: {
    handle: vi.fn(), removeHandler: vi.fn(),
    on: (channel, handler) => state.handlers.set(channel, handler),
    removeAllListeners: (channel) => state.handlers.delete(channel),
  },
}));
import { AppInstance } from "../src/main/app-instance";
import { messagesTarget } from "../src/main/constants";

function fixture() {
  const instance = new AppInstance(messagesTarget(), {}, {});
  const contents = { mainFrame: { url: "https://messages.google.com/web/conversations" } };
  instance.window = { webContents: contents };
  const surface = vi.spyOn(instance, "surface").mockImplementation(() => {});
  instance.configureActions();
  const click = state.handlers.get("notification-click:messages");
  return { instance, contents, surface, click };
}

beforeEach(() => state.handlers.clear());

describe("native notification activation", () => {
  it("activates Messages before returning to the site's click handler", () => {
    const { contents, surface, click } = fixture();
    const sequence = [];
    surface.mockImplementation(() => sequence.push("surface"));
    const event = { sender: contents, senderFrame: contents.mainFrame };
    Object.defineProperty(event, "returnValue", { set(value) { sequence.push(value); } });
    click(event);
    expect(surface).toHaveBeenCalledWith("notification");
    expect(sequence).toEqual(["surface", true]);
  });

  it("always replies without activation for a foreign window or iframe", () => {
    const { contents, surface, click } = fixture();
    for (const event of [
      { sender: {}, senderFrame: contents.mainFrame },
      { sender: contents, senderFrame: { url: contents.mainFrame.url } },
    ]) {
      click(event);
      expect(event.returnValue).toBe(false);
    }
    expect(surface).not.toHaveBeenCalled();
  });

  it("replies even when activation fails, so the renderer cannot hang", () => {
    const { contents, surface, click } = fixture();
    surface.mockImplementation(() => { throw new Error("window unavailable"); });
    const event = { sender: contents, senderFrame: contents.mainFrame };
    expect(() => click(event)).not.toThrow();
    expect(event.returnValue).toBe(false);
  });
});
