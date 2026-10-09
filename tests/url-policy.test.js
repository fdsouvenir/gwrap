import { describe, expect, it } from "vitest";
import { externalUrl, isTrustedUrl } from "../src/main/url-policy";

describe("remote URL boundary", () => {
  const trusted = ["https://messages.google.com"];
  it("rejects lookalike hosts, credentials, ports and non-HTTPS navigation", () => {
    for (const url of ["https://messages.google.com.evil.example/", "https://messages.google.com@evil.example/", "https://user@messages.google.com/", "https://messages.google.com:444/", "http://messages.google.com/"]) {
      expect(isTrustedUrl(url, trusted)).toBe(false);
    }
    expect(isTrustedUrl("https://messages.google.com/web/conversations", trusted)).toBe(true);
  });
  it("validates the final external URL after unwrapping redirects", () => {
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "custom-app:run", "https://www.google.com/url?q=file%3A%2F%2F%2Fetc%2Fpasswd"]) {
      expect(externalUrl(url)).toBeNull();
    }
    expect(externalUrl("https://www.google.com/url?q=https%3A%2F%2Fexample.com%2F")).toBe("https://example.com/");
    expect(externalUrl("mailto:hello@example.com")).toBe("mailto:hello@example.com");
  });
});
