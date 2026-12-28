# ADR 002 — Similar weeks computed in a Web Worker (WRK)

- **Status:** accepted (M3).
- **Owner:** Raluca. Details and all measurements: `docs/packages/wrk.md`.

## Problem

The Explore page finds the weeks with similar sales by comparing about 258,000 pairs of weeks, almost
3 billion subtractions. On the main thread this takes about 2 seconds, and during this time the page does
not react to clicks, typing or scrolling.

## Alternatives

- The computation on the main thread, in one call or in small parts.
- The computation on the server.
- One Web Worker or several.
- Sending the sales to the worker as a copy, or transferring typed arrays without a copy.
- A faster algorithm that reuses the differences between days.

## Decision

- **One Web Worker** (`client/src/workers/similarWeeks.worker.js`), created for each run and stopped after it.
- The page sends **a copy** of the sales; the worker answers with its progress and then the result.
- **The same function**, `findSimilarWeeks`, is used by the worker and by the main thread (INV-1).
- **Cancel** and leaving the page stop the worker with `terminate()`.
- The main-thread version stays in the application as the reference for comparison.

## Experiment and tests

- 10 runs of each version on the same machine, with 100,000 sales. Medians: the longest pause of the page
  falls from 2.12 s to 0.02 s; the computation takes 2.11 s on the main thread and 2.10 s in the worker.
- The highest memory seen was 130 MB on the main thread and 133 MB with the worker.
- Starting the worker, copying the sales and the messages take about 0.02 s, so we do not transfer typed arrays.
- `client/tests/worker.test.js` checks that the worker gives exactly the same result as the main thread
  and that its progress grows up to 100%. `client/tests/similarWeeks.test.jsx` checks Cancel, a new run
  after it, an error in the worker and leaving the page.

## Limitations

- The worker keeps the page usable, but the user still waits about 2 seconds for the result. Reusing the
  differences between days would make the computation much faster; we kept the direct version because it
  is the reference workload of this package.
- The sales exist twice in memory during a run. For much larger datasets, a transfer should be measured again.
- After Cancel, the browser can need a moment to stop the thread (up to about 2 s in Chrome). The page
  does not wait for it.
- The automated tests run the worker code on the same thread, because the simulated browser page has no
  workers. The real worker was checked by hand in Safari and Chrome.
- The measurements were made on one machine and in one browser.
