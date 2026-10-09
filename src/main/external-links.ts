import { shell } from "electron";
import { externalUrl } from "./url-policy";
import { logger } from "./logger";

export async function openExternalUrl(value: string): Promise<void> {
  const url = externalUrl(value);
  if (!url) {
    return;
  }
  try {
    await shell.openExternal(url);
  } catch (error) {
    logger.warn("open-external-url-failed", { url, error: String(error) });
  }
}
