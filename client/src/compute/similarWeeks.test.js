import { expect, test } from "vitest";
import { findSimilarWeeks, weekDifference } from "./similarWeeks.js";

// The example from docs/packages/wrk.md: phones and books sold in weeks A, B and C.
const totals = [10, 2, 9, 3, 1, 20];
const A = 0;
const B = 2;
const C = 4;

test("weeks A and B are the most similar", () => {
  expect(weekDifference(totals, A, B, 2)).toBe(2);
  expect(weekDifference(totals, A, C, 2)).toBe(27);
  expect(weekDifference(totals, B, C, 2)).toBe(25);
});

test("the order of the weeks does not matter", () => {
  expect(weekDifference(totals, C, A, 2)).toBe(weekDifference(totals, A, C, 2));
});

// Builds the input from a list of days; each day has the amounts for phones and books.
// The first day is 2025-01-01.
function seriesFrom(days) {
  const series = { soldAt: [], productId: [], city: [], amount: [] };
  days.forEach((amounts, day) => {
    amounts.forEach((amount, product) => {
      if (amount === 0) return;
      series.soldAt.push(new Date(Date.UTC(2025, 0, 1 + day)).toISOString().slice(0, 10));
      series.productId.push(product);
      series.city.push("Iași");
      series.amount.push(amount);
    });
  });
  return series;
}

const repeat = (day, count) => Array(count).fill(day);

test("finds the most similar pair among all weeks", () => {
  const series = seriesFrom([...repeat([10, 2], 7), ...repeat([9, 3], 7), ...repeat([1, 20], 7)]);
  expect(findSimilarWeeks(series, 1)).toEqual([
    { firstWeek: "2025-01-01", secondWeek: "2025-01-08", difference: 14 },
  ]);
});

test("equal differences are ordered by date and weeks never overlap", () => {
  const pairs = findSimilarWeeks(seriesFrom(repeat([5, 5], 16)), 10);
  expect(pairs.map(({ firstWeek, secondWeek }) => [firstWeek, secondWeek])).toEqual([
    ["2025-01-01", "2025-01-08"],
    ["2025-01-01", "2025-01-09"],
    ["2025-01-01", "2025-01-10"],
    ["2025-01-02", "2025-01-09"],
    ["2025-01-02", "2025-01-10"],
    ["2025-01-03", "2025-01-10"],
  ]);
});

test("days without sales count as 0", () => {
  const series = seriesFrom([[5, 0], ...repeat([0, 0], 12), [0, 3]]);
  expect(findSimilarWeeks(series)).toEqual([
    { firstWeek: "2025-01-01", secondWeek: "2025-01-08", difference: 8 },
  ]);
});

test("the same product in another city is a different value", () => {
  const series = {
    soldAt: ["2025-01-01", "2025-01-08", "2025-01-14"],
    productId: [1, 1, 2],
    city: ["Iași", "Oradea", "Iași"],
    amount: [5, 5, 1],
  };
  expect(findSimilarWeeks(series)[0].difference).toBe(11);
});

test("decimal amounts are added exactly", () => {
  const series = {
    soldAt: ["2025-01-01", "2025-01-01", "2025-01-08", "2025-01-14", "2025-01-07"],
    productId: [1, 1, 1, 1, 1],
    city: Array(5).fill("Iași"),
    amount: [0.1, 0.2, 0.3, 1, 1],
  };
  expect(findSimilarWeeks(series)[0].difference).toBe(0);
});

test("returns nothing without sales or with less than two weeks", () => {
  expect(findSimilarWeeks(seriesFrom([]))).toEqual([]);
  expect(findSimilarWeeks(seriesFrom(repeat([5, 5], 13)))).toEqual([]);
});

test("does not change its input", () => {
  const series = seriesFrom(repeat([5, 5], 14));
  const copy = structuredClone(series);
  findSimilarWeeks(series);
  expect(series).toEqual(copy);
});
