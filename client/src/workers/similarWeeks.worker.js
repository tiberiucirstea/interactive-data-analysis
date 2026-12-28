import { findSimilarWeeks } from "../compute/similarWeeks.js";

// Runs in a Web Worker, on another thread than the page. It receives the sales, sends its progress
// and then the result. It uses the same function as the main thread, so the result is the same (INV-1).
self.onmessage = ({ data: series }) => {
  const started = performance.now();
  const pairs = findSimilarWeeks(series, 10, (percent) => self.postMessage({ type: "progress", percent }));
  self.postMessage({ type: "result", pairs, computationMs: performance.now() - started });
};
