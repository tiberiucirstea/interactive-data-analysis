import { expect, test } from "vitest";
import { createSampleSeries } from "./sampleSeries.js";

test("creates the requested number of valid sales", () => {
  const series = createSampleSeries(500);
  for (const values of Object.values(series)) expect(values).toHaveLength(500);
  expect(series.soldAt.every((date) => date >= "2024-01-01" && date <= "2025-12-31")).toBe(true);
  expect(series.productId.every((id) => id >= 1 && id <= 200)).toBe(true);
  expect(series.amount.every((amount) => amount > 0)).toBe(true);
});

test("the same seed gives the same sales", () => {
  expect(createSampleSeries(100, 7)).toEqual(createSampleSeries(100, 7));
  expect(createSampleSeries(100, 7)).not.toEqual(createSampleSeries(100, 8));
});
