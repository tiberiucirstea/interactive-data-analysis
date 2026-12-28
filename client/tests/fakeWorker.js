import { vi } from "vitest";
import "../src/workers/similarWeeks.worker.js";

// The worker file sets this function. It is taken from the page, which must not receive its messages.
const runWorkerCode = self.onmessage;
self.onmessage = null;

// The simulated browser page has no Web Workers. This stand-in runs the real worker code on the same
// thread and copies every message, as a browser does. With "answers: false" the worker never finishes.
export function installFakeWorker({ answers = true } = {}) {
  const settings = { answers };
  const workers = [];

  vi.stubGlobal("Worker", class {
    terminated = false;

    constructor() {
      workers.push(this);
    }

    postMessage(message) {
      const data = structuredClone(message);
      if (!settings.answers) return;
      setTimeout(() => {
        vi.stubGlobal("postMessage", (answer) => this.onmessage({ data: structuredClone(answer) }));
        runWorkerCode({ data });
      });
    }

    terminate() {
      this.terminated = true;
    }
  });
  return { settings, workers };
}
