import { BrowserWindow, dialog, type Session } from "electron";
import { isTrustedUrl } from "./url-policy";
import { logger, originForLog } from "./logger";

const configured = new WeakSet<Session>();
const notificationOrigins = ["https://messages.google.com", "https://mail.google.com", "https://calendar.google.com"];

export function configurePermissions(session: Session): void {
  if (configured.has(session)) return;
  configured.add(session);
  // Grants last only for this app session and this exact requesting origin.
  const mediaGrants = new Set<string>();
  session.setPermissionCheckHandler((_contents, permission, origin) => {
    if (!isTrustedUrl(origin, notificationOrigins)) return false;
    return permission === "notifications" || (permission === "media" && mediaGrants.has(new URL(origin).origin));
  });
  session.setPermissionRequestHandler((contents, permission, rawCallback, details) => {
    const origin = details.requestingUrl;
    const callback = (granted: boolean) => {
      logger.info(granted ? "permission-granted" : "permission-denied", { permission, origin: originForLog(origin) });
      rawCallback(granted);
    };
    if (!isTrustedUrl(origin, notificationOrigins)) return callback(false);
    if (permission === "notifications") return callback(true);
    if (permission !== "media" || !contents || contents.isDestroyed() || !details.isMainFrame) return callback(false);
    const owner = BrowserWindow.fromWebContents(contents);
    if (!owner) return callback(false);
    const key = new URL(origin).origin;
    if (mediaGrants.has(key)) return callback(true);
    void dialog.showMessageBox(owner, {
      type: "question",
      title: "Camera and microphone access",
      message: `${key} wants to use your camera or microphone.`,
      detail: "Allow access until gwrap closes?",
      buttons: ["Deny", "Allow"], defaultId: 0, cancelId: 0,
    }).then(({ response }) => {
      const allowed = response === 1 && !contents.isDestroyed() && isTrustedUrl(contents.getURL(), [key]);
      if (allowed) mediaGrants.add(key);
      callback(allowed);
    }).catch(() => callback(false));
  });
}
