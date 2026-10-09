import { contextBridge, ipcRenderer } from "electron";

const targetId = process.argv.find((entry) => entry.startsWith("--target-id="))?.slice("--target-id=".length) ?? "";
contextBridge.exposeInMainWorld("gwrapDesktop", {
  surface: () => ipcRenderer.invoke(`window-action:${targetId}`, "surface"),
  retry: () => ipcRenderer.invoke(`window-action:${targetId}`, "retry"),
});

// Keep Chromium's native Notification implementation, including events, close,
// tags and permissions. Add only window activation for document notifications.
contextBridge.executeInMainWorld({
  func: () => {
    const desktop = (window as unknown as { gwrapDesktop: { surface(): Promise<void> } }).gwrapDesktop;
    if (!window.Notification) return;
    window.Notification = new Proxy(window.Notification, {
      construct(target, args) {
        const notification = Reflect.construct(target, args) as Notification;
        notification.addEventListener("click", () => { void desktop.surface().catch(() => {}); });
        return notification;
      },
    });
  },
});
