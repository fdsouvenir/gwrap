import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: {
    getPath: () => "/tmp/gwrap-test",
  },
}));

import { redactUrlForLog } from "../src/main/logger";

describe("redactUrlForLog", () => {
  it("removes query strings and fragments from URLs", () => {
    expect(redactUrlForLog("https://example.com/path?token=secret#frag")).toBe("https://example.com/path");
  });

  it("leaves non-URL strings unchanged", () => {
    expect(redactUrlForLog("not a url")).toBe("not a url");
  });
});
