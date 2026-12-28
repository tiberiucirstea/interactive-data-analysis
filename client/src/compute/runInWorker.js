import { nextFrame, startPauseMonitor } from "./pauseMonitor.js";

// Runs the computation in a Web Worker, so the page can still be used meanwhile.
// "signal" cancels it: the worker is stopped at once and the returned promise is rejected.
export async function runInWorker(series, { signal, onProgress }) {
  const started = performance.now();
  const stopMonitor = startPauseMonitor();
  const worker = new Worker(new URL("../workers/similarWeeks.worker.js", import.meta.url), { type: "module" });

  try {
    const { pairs, computationMs } = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data.type === "progress") onProgress(data.percent);
        else resolve(data);
      };
      worker.onerror = () => reject(new Error("The computation failed. Try again."));
      signal.addEventListener("abort", () => reject(signal.reason));
      worker.postMessage(series); // The worker receives a copy of the sales.
    });
    const totalMs = performance.now() - started;
    await nextFrame();
    return { pairs, computationMs, totalMs, longestPauseMs: stopMonitor() };
  } finally {
    stopMonitor();
    worker.terminate();
  }
}
