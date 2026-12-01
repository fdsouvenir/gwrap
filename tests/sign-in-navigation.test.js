import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getAppPath: () => "/tmp" } }));
vi.mock("../src/main/external-links", () => ({ openExternalUrl: vi.fn() }));

import { AppInstance } from "../src/main/app-instance";
import { calendarTarget, gmailTarget, messagesTarget } from "../src/main/constants";
import { openExternalUrl } from "../src/main/external-links";

const account = { id: "test", name: "Test", partition: "persist:test", gmailEnabled: true, calendarEnabled: true };

function navigationFor(descriptor) {
  const contents = new EventEmitter();
  contents.setWindowOpenHandler = vi.fn();
  const instance = new AppInstance(descriptor, {}, {});
  instance.configureNavigation({ webContents: contents });
  return contents;
}

afterEach(() => vi.clearAllMocks());

describe("Google sign-in navigation", () => {
  it.each([gmailTarget(account), calendarTarget(account), messagesTarget()])("keeps the cookie-sync redirect and return inside $kind", (descriptor) => {
    const contents = navigationFor(descriptor);
    for (const url of [
      "https://accounts.google.com/signin",
      `https://accounts.youtube.com/accounts/SetSID?continue=${encodeURIComponent(descriptor.url)}`,
      descriptor.url,
    ]) {
      const event = { preventDefault: vi.fn() };
      contents.emit("will-redirect", event, url, false, true);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    expect(openExternalUrl).not.toHaveBeenCalled();
  });

  it("still sends ordinary YouTube links outside and rejects lookalike auth hosts", () => {
    const contents = navigationFor(gmailTarget(account));
    for (const url of [
      "https://www.youtube.com/watch?v=test",
      "https://accounts.youtube.com.evil.example/accounts/SetSID",
      "https://accounts.youtube.com@evil.example/accounts/SetSID",
    ]) {
      const event = { preventDefault: vi.fn() };
      contents.emit("will-redirect", event, url, false, true);
      expect(event.preventDefault).toHaveBeenCalledOnce();
      expect(openExternalUrl).toHaveBeenLastCalledWith(url);
    }
  });
});
