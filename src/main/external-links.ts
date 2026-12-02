import { shell } from "electron";
import { externalUrl } from "./url-policy";
import { logger, originForLog } from "./logger";

export async function openExternalUrl(value: string): Promise<void> {
  const url = externalUrl(value);
  if (!url) {
    logger.warn("external-url-rejected", { destination: originForLog(value) });
    return;
  }
  try {
    await shell.openExternal(url);
  } catch (error) {
    logger.warn("open-external-url-failed", { destination: originForLog(url), error: String(error) });
  }
}
