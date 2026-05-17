import { Notification } from "electron";
import type { NativeNotificationPayload } from "../shared/types";
import { logger } from "./logger";
import { iconPath } from "./constants";

export interface NotificationRouter {
  surfaceTarget(targetId: string, reason: string): void;
}

export class NativeNotifications {
  private readonly activeNotifications = new Set<Notification>();

  constructor(private readonly router: NotificationRouter) {}

  show(targetId: string, icon: string, payload: NativeNotificationPayload): void {
    const notification = new Notification({
      title: payload.title,
      body: payload.body ?? "",
      icon: iconPath(icon),
    });

    this.activeNotifications.add(notification);

    notification.on("click", () => {
      logger.info("notification-clicked", { targetId, tag: payload.tag ?? null });
      this.router.surfaceTarget(targetId, "notification");
      this.disposeNotification(notification);
    });

    notification.on("close", () => {
      logger.info("notification-closed", { targetId, tag: payload.tag ?? null });
      this.disposeNotification(notification);
    });

    notification.on("failed", (_event, error) => {
      logger.warn("notification-failed", {
        targetId,
        tag: payload.tag ?? null,
        error,
      });
      this.disposeNotification(notification);
    });

    logger.info("notification-shown", { targetId, tag: payload.tag ?? null });
    notification.show();
  }

  private disposeNotification(notification: Notification): void {
    this.activeNotifications.delete(notification);
  }
}
