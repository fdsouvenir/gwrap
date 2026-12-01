import { afterEach, expect, it, vi } from "vitest";
vi.mock("electron", () => ({ ipcMain: { removeHandler: vi.fn(), removeAllListeners: vi.fn() }, app: { getAppPath: () => "/tmp" } }));
import { AppInstance } from "../src/main/app-instance";
import { messagesTarget } from "../src/main/constants";

afterEach(() => vi.useRealTimers());
it("does not resurrect an account removed while recovery is pending", () => {
  vi.useFakeTimers();
  const instance = new AppInstance(messagesTarget(), {}, {});
  const recreate = vi.spyOn(instance, "recreateWindow");
  instance.retryController.schedule();
  instance.destroy();
  vi.runAllTimers();
  expect(recreate).not.toHaveBeenCalled();
  expect(() => instance.create(true)).toThrow("disposed");
});
