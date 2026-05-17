import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NativeNotificationPayload } from "../src/shared/types";

const { MockNotification, notificationInstances } = vi.hoisted(() => {
  const instances: Array<{
    options: { title: string; body: string; icon: string };
    show: ReturnType<typeof vi.fn>;
    on(event: string, listener: (...args: unknown[]) => void): unknown;
    emit(event: string, ...args: unknown[]): void;
  }> = [];

  class HoistedMockNotification {
    private readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>();
    readonly options: { title: string; body: string; icon: string };
    show = vi.fn();

    constructor(options: { title: string; body: string; icon: string }) {
      this.options = options;
      instances.push(this);
    }

    on(event: string, listener: (...args: unknown[]) => void): this {
      const current = this.listeners.get(event) ?? [];
      current.push(listener);
      this.listeners.set(event, current);
      return this;
    }

    emit(event: string, ...args: unknown[]): void {
      for (const listener of this.listeners.get(event) ?? []) {
        listener(...args);
      }
    }
  }

  return {
    MockNotification: HoistedMockNotification,
    notificationInstances: instances,
  };
});

vi.mock("electron", () => ({
  Notification: MockNotification,
  app: {
    getAppPath: () => "/tmp/gwrap-test",
  },
}));

import { NativeNotifications } from "../src/main/notifications";

describe("NativeNotifications", () => {
  beforeEach(() => {
    notificationInstances.length = 0;
    vi.clearAllMocks();
  });

  it("routes click events to the window manager and releases tracked notifications", () => {
    const router = {
      surfaceTarget: vi.fn(),
    };
    const notifications = new NativeNotifications(router);
    const payload: NativeNotificationPayload = {
      title: "New message",
      body: "Body",
      tag: "thread-1",
    };

    notifications.show("messages", "messages.png", payload);

    expect(notificationInstances).toHaveLength(1);
    expect(notificationInstances[0]?.show).toHaveBeenCalledOnce();
    expect((notifications as { activeNotifications: Set<InstanceType<typeof MockNotification>> }).activeNotifications.size).toBe(1);

    notificationInstances[0]?.emit("click");

    expect(router.surfaceTarget).toHaveBeenCalledWith("messages", "notification");
    expect((notifications as { activeNotifications: Set<InstanceType<typeof MockNotification>> }).activeNotifications.size).toBe(0);
  });

  it("releases tracked notifications on close and failed events", () => {
    const router = {
      surfaceTarget: vi.fn(),
    };
    const notifications = new NativeNotifications(router);

    notifications.show("messages", "messages.png", { title: "Close me" });
    expect((notifications as { activeNotifications: Set<InstanceType<typeof MockNotification>> }).activeNotifications.size).toBe(1);
    notificationInstances[0]?.emit("close");
    expect((notifications as { activeNotifications: Set<InstanceType<typeof MockNotification>> }).activeNotifications.size).toBe(0);

    notifications.show("messages", "messages.png", { title: "Fail me" });
    expect((notifications as { activeNotifications: Set<InstanceType<typeof MockNotification>> }).activeNotifications.size).toBe(1);
    notificationInstances[1]?.emit("failed", {}, "backend error");
    expect((notifications as { activeNotifications: Set<InstanceType<typeof MockNotification>> }).activeNotifications.size).toBe(0);
    expect(router.surfaceTarget).not.toHaveBeenCalled();
  });
});
