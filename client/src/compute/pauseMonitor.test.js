import { afterEach, expect, test, vi } from "vitest";
import { startPauseMonitor } from "./pauseMonitor.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("returns the longest pause between two frames", () => {
  let time = 0;
  let callback;
  vi.spyOn(performance, "now").mockImplementation(() => time);
  vi.stubGlobal("requestAnimationFrame", (next) => { callback = next; return 1; });
  const cancel = vi.fn();
  vi.stubGlobal("cancelAnimationFrame", cancel);

  const stop = startPauseMonitor();
  for (const frameTime of [16, 32, 2032, 2048]) {
    time = frameTime;
    callback();
  }

  expect(stop()).toBe(2000);
  expect(cancel).toHaveBeenCalledOnce();
});
