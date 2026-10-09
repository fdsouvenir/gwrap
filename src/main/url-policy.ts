export function isTrustedUrl(value: string, origins: readonly string[]): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && origins.includes(url.origin);
  } catch {
    return false;
  }
}

export function externalUrl(value: string): string | null {
  try {
    let url = new URL(value);
    if (url.protocol === "https:" && url.hostname === "www.google.com" && ["/url", "/imgres"].includes(url.pathname)) {
      url = new URL(url.searchParams.get("q") ?? url.searchParams.get("url") ?? value);
    }
    return ["https:", "http:", "mailto:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
