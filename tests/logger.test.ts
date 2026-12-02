import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: {
    getPath: () => "/tmp/gwrap-test",
  },
}));

import { originForLog, redactUrlForLog } from "../src/main/logger";

describe("redactUrlForLog", () => {
  it("removes query strings and fragments from URLs", () => {
    expect(redactUrlForLog("https://example.com/path?token=secret#frag")).toBe("https://example.com/path");
  });

  it("leaves non-URL strings unchanged", () => {
    expect(redactUrlForLog("not a url")).toBe("not a url");
  });
});

describe("originForLog", () => {
  it("keeps only the scheme and host of a link", () => {
    expect(originForLog("https://example.com/unsubscribe/SECRET-TOKEN?u=1#x")).toBe("https://example.com");
  });

  it("hides mailto addresses and tolerates invalid input", () => {
    expect(originForLog("mailto:someone@example.com")).toBe("mailto:");
    expect(originForLog("not a url")).toBe("invalid-url");
  });
});
