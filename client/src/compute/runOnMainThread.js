import { nextFrame, startPauseMonitor } from "./pauseMonitor.js";
import { findSimilarWeeks } from "./similarWeeks.js";

// Reference version: runs the computation on the main thread, so the page is blocked meanwhile.
export async function runOnMainThread(series) {
  const started = performance.now();
  const stopMonitor = startPauseMonitor();
  // Two frames, so that the page can show "Calculating..." before it is blocked.
  await nextFrame();
  await nextFrame();

  const computationStarted = performance.now();
  const pairs = findSimilarWeeks(series);
  const finished = performance.now();
  await nextFrame();

  return {
    pairs,
    computationMs: finished - computationStarted,
    totalMs: finished - started,
    longestPauseMs: stopMonitor(),
  };
}
