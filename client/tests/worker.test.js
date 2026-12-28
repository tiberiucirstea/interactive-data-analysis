import { expect, test } from "vitest";
import { findSimilarWeeks } from "../src/compute/similarWeeks.js";
import { runInWorker } from "../src/compute/runInWorker.js";
import { installFakeWorker } from "./fakeWorker.js";

// Sales for 60 days, three products and two cities, with some days without sales. Always the same data.
function sampleSeries() {
  const series = { soldAt: [], productId: [], city: [], amount: [] };
  for (let i = 0; i < 300; i += 1) {
    series.soldAt.push(new Date(Date.UTC(2025, 0, 1 + ((i * 37) % 60))).toISOString().slice(0, 10));
    series.productId.push((i * 7) % 3);
    series.city.push(i % 4 === 0 ? "Iași" : "Oradea");
    series.amount.push(((i * 7919) % 100_000) / 100);
  }
  return series;
}

test("INV-1: the worker gives exactly the same result as the main thread", async () => {
  installFakeWorker();
  const series = sampleSeries();
  const { signal } = new AbortController();
  const { pairs } = await runInWorker(series, { signal, onProgress: () => {} });
  expect(pairs).toHaveLength(10);
  expect(pairs).toEqual(findSimilarWeeks(series));
});

test("the worker reports its progress, growing up to 100%", async () => {
  installFakeWorker();
  const progress = [];
  const { signal } = new AbortController();
  await runInWorker(sampleSeries(), { signal, onProgress: (percent) => progress.push(percent) });
  expect(progress.at(-1)).toBe(100);
  expect(progress.length).toBeLessThanOrEqual(100);
  expect(progress).toEqual([...new Set(progress)].sort((a, b) => a - b));
});
