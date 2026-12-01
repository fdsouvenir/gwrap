import { contextBridge, ipcRenderer } from "electron";

const targetId = process.argv.find((entry) => entry.startsWith("--target-id="))?.slice("--target-id=".length) ?? "";
contextBridge.exposeInMainWorld("gwrapDesktop", {
  // Complete activation before the site's own click handler can focus or navigate
  // the page. This handler does no I/O and always replies in the main process.
  surface: () => ipcRenderer.sendSync(`notification-click:${targetId}`),
  retry: () => ipcRenderer.invoke(`window-action:${targetId}`, "retry"),
});

// Keep Chromium's native Notification implementation, including events, close,
// tags and permissions. Add only window activation for document notifications.
contextBridge.executeInMainWorld({
  func: () => {
    const desktop = (window as unknown as { gwrapDesktop: { surface(): boolean } }).gwrapDesktop;
    if (!window.Notification) return;
    window.Notification = new Proxy(window.Notification, {
      construct(target, args, newTarget) {
        const notification = Reflect.construct(target, args, newTarget) as Notification;
        notification.addEventListener("click", () => { desktop.surface(); });
        return notification;
      },
    });
  },
});
