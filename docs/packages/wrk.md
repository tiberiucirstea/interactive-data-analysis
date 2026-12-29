# WRK — Browser Worker Computation

> Status: **M3** — both versions are built and measured. The decision is in
> `docs/adr/002-web-worker.md`. Owner: Raluca.

## 1. Problem

The browser runs our JavaScript and handles clicks, typing and scrolling on the same main thread.
While a long computation runs there, the page does not react. The package requires an expensive
client-side computation that does not block the interface, with measurements before and after.

### The computation: weeks with similar sales

The analyst wants to know which periods of the year had similar sales, for example to plan stock.

1. **Input:** all sales of a dataset: `soldAt`, `productId`, `city`, `amount`.
2. Add up the amounts for each day, product and city. A combination without sales counts as 0.
3. A "week" is any 7 consecutive days. Compare every two weeks that do not overlap.
4. The **difference** between two weeks is the sum of the absolute differences between their
   amounts, compared day by day, for each product and city.
5. **Output:** the 10 pairs with the smallest difference. Equal pairs are ordered by start date.

Small example, with only two products and one total per week:

| | Phones | Books |
|---|---:|---:|
| Week A | 10 | 2 |
| Week B | 9 | 3 |
| Week C | 1 | 20 |

A–B = 1 + 1 = **2**, A–C = 9 + 18 = **27**, B–C = 8 + 17 = **25**. Weeks A and B are the most similar.

### Is it expensive enough?

With 731 days, 200 products and 8 cities there are about 258,000 pairs of weeks and almost
3 billion subtractions. A quick trial with random data in Node.js:

| Variant | Time |
|---|---:|
| Compare days, by product | about 0.03 s |
| Compare days, by product and city | about 0.25 s |
| **Compare weeks, by product and city** | **about 2 s** |

The first two are too short to show a blocked page clearly, so we compare weeks. These are
preliminary values; the real measurements are made in the browser (section 4).

## 2. Baseline (reference implementation)

The computation runs on the main thread, in one call, when the user presses **Run on main thread**.
The page freezes until it ends (measured in section 4). This version stays in the application for
comparison.

## 3. Alternatives

### A. Where the computation runs
- **Main thread, one call:** simplest; blocks the page. Used as the baseline.
- **Main thread, in small parts:** the page can react between parts; the code is harder to follow
  and the work still competes with the interface.
- **Web Worker** (chosen): runs on another thread, so the page stays usable; needs messages
  and data transfer.
- **Server:** no work in the browser, but it does not meet the purpose of this package and would load
  the API for all users.

### B. How the data reaches the worker
- **Copy** (default for `postMessage`): simple; the data exists twice in memory for a while.
- **Transfer** of typed arrays: no copy, fast for large data; the page can no longer use the
  transferred arrays.
- **The worker requests the data itself:** nothing to send from the page, but the worker would also
  need the login token, which we keep only in the page's memory.

We use a copy. Starting the worker, copying the sales and all the messages take only about 0.02 s of a
2-second run (section 4), so a transfer would add code without a visible gain.

### C. Messages, progress and cancellation
- The page sends the sales; the worker answers with `progress` messages, then one `result`. If its code
  fails, the browser tells the page through the worker's `error` event.
- Progress is sent about once per percent, not for every pair, to keep the messaging overhead low.
- **Cancellation:** `worker.terminate()`. The page is ready for a new run at once, and the browser stops
  the thread shortly after. Every run creates a new worker. Leaving the page also stops the worker.
  The alternative, a `cancel` message, is read only when the worker pauses its loop.

### D. How the same result is guaranteed (INV-1)
- **One pure function** in `client/src/compute/`, imported by both the page and the worker (chosen).
- Two separate implementations: rejected, because they could give different results.

### E. One worker or several
- **One worker** (chosen): enough to keep the page usable.
- Several workers: shorter total time, but more memory and results that must be combined.

### F. A faster algorithm
- Differences between days can be calculated once and reused for overlapping weeks, which would
  reduce the time a lot. We keep the direct version as the reference workload and mention this
  as a limitation in the ADR: a worker keeps the page usable, but does not make the algorithm faster.

## 4. Measurement plan

- **Data:** the seeded dataset with 100,000 sales, the same for both versions.
- **Computation time:** measured with `performance.now()` around the computation.
- **Total time:** from the click to the result, including data transfer and messages.
- **Responsiveness:** the longest pause between two animation frames while the computation runs.
- **Runs:** 10 per version, after one warm-up run; report median and maximum.
- **Memory:** of the browser process of the page, observed in Activity Monitor once per second: at rest
  after the sales were loaded, and the highest value during 5 runs of each version.
- **Environment:** CPU, RAM, OS and browser version are recorded. Results are compared only on the
  same machine.

How to repeat the measurements on another machine:

```sh
npm run seed     # the dataset with 100,000 sales
npm run build
npm start        # page and API on http://127.0.0.1:3000
```

1. Connect the computer to its charger, close the other heavy applications and open the address in the browser.
2. Log in as an analyst, open the dataset "Online shop sales 2024-2025" and go to **Weeks with similar sales**.
3. Press **Run on main thread** 11 times, one run after another. The table **Measurements** shows the computation
   time, the total time and the longest pause of each run. The first run is the warm-up and is not counted.
4. Reload the page, log in again and do the same with **Run in Web Worker**.
5. For the memory, find the process of the page (on macOS: Activity Monitor, tab Memory, update every second).
   Read it at rest after one run, then the highest value during 5 runs of each version.

### Results

Median / maximum of 10 runs, after one warm-up run:

| Version | Computation time | Total time | Longest pause | Highest memory |
|---|---|---|---|---|
| Main thread | 2.11 / 2.13 s | 2.14 / 2.15 s | 2.12 / 2.13 s | 130 MB |
| Web Worker | 2.10 / 2.18 s | 2.12 / 2.20 s | **0.02 / 0.02 s** | 133 MB |

- **Data:** the seeded dataset "Online shop sales 2024-2025", 100,000 sales. Loading the sales from
  the server is not included in the times.
- **Environment:** 29 December 2026, MacBook Pro 16-inch, Apple M5 Pro, 24 GB RAM, macOS 27.2.1,
  Safari 27.2, production build (`npm run build`, `npm start`). The page was reloaded between the two versions.
- **Memory at rest:** 98 MB.

What the results show:

- **Responsiveness:** on the main thread the page does not react for more than 2 seconds. With the worker
  the longest pause is 0.02 s, about 100 times shorter, so the user can continue to work.
- **Computation time:** practically the same. The worker moves the work to another thread; it does not
  make it faster.
- **Overhead:** the total time is about 0.02 s longer than the computation, in both versions.
- **Memory:** both versions need about 30 MB more than at rest, and the worker only 3 MB more than the
  main thread. The values are read once per second, so a short peak can be missed.
- **Result:** the same 10 pairs of weeks, with the same differences.

## 5. Correctness tests

- The small example from section 1 gives the expected differences and order.
- **INV-1:** the main thread and the worker return identical results for the same data.
- Days without sales, an empty dataset and a dataset shorter than two weeks are handled.
- Overlapping weeks are never compared; equal differences always have the same order.
- The input data is not changed by the computation.
- After cancellation, no result is shown and a new run works.
- The progress grows up to 100%; an error in the worker is shown and the run can be repeated; leaving the
  page stops the worker.

The automated tests run the real worker code with copied messages, but on the same thread, because the
simulated browser page has no workers. The real worker is checked in a browser.

## 6. Decision

The computation runs in one Web Worker, which receives a copy of the sales. The main-thread version stays
in the application only as the reference. Reasons and limitations: `docs/adr/002-web-worker.md`.
