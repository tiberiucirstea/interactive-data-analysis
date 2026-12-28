const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;

const toDayNumber = (date) => Date.parse(date) / DAY_MS;
const toDate = (dayNumber) => new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);

// Difference between two weeks: the sum of the absolute differences between their amounts.
// "totals" holds all weeks in one list; each week has "length" values and starts at its own index.
export function weekDifference(totals, firstStart, secondStart, length) {
  let difference = 0;
  for (let i = 0; i < length; i += 1) {
    difference += Math.abs(totals[firstStart + i] - totals[secondStart + i]);
  }
  return difference;
}

// Gives each different value its own position: 0, 1, 2...
function positionsOf(values) {
  const positions = new Map();
  for (const value of values) {
    if (!positions.has(value)) positions.set(value, positions.size);
  }
  return positions;
}

// Adds up the sales for each day, product and city. Combinations without sales stay 0.
// Amounts are counted in bani (whole numbers), so the sums are exact.
function dailyTotals({ soldAt, productId, city, amount }) {
  const days = soldAt.map(toDayNumber);
  const firstDay = days.reduce((a, b) => Math.min(a, b));
  const lastDay = days.reduce((a, b) => Math.max(a, b));
  const dayCount = lastDay - firstDay + 1;
  const products = positionsOf(productId);
  const cities = positionsOf(city);
  const valuesPerDay = products.size * cities.size;
  const totals = new Float64Array(dayCount * valuesPerDay);

  for (let i = 0; i < days.length; i += 1) {
    const dayStart = (days[i] - firstDay) * valuesPerDay;
    const position = products.get(productId[i]) * cities.size + cities.get(city[i]);
    totals[dayStart + position] += Math.round(amount[i] * 100);
  }
  return { totals, firstDay, dayCount, valuesPerDay };
}

// Compares every two weeks that do not overlap and returns the most similar pairs.
// A week is any 7 consecutive days. Equal differences are ordered by start date.
// "onProgress" is called each time another percent of the pairs is done.
export function findSimilarWeeks(series, limit = 10, onProgress = () => {}) {
  if (series.soldAt.length === 0) return [];
  const { totals, firstDay, dayCount, valuesPerDay } = dailyTotals(series);
  const lastStart = dayCount - WEEK_DAYS;
  const weekLength = WEEK_DAYS * valuesPerDay;
  const best = [];
  const firstWeeks = Math.max(0, lastStart - WEEK_DAYS + 1);
  const pairCount = (firstWeeks * (firstWeeks + 1)) / 2;
  let pairsDone = 0;
  let percent = 0;

  for (let first = 0; first <= lastStart; first += 1) {
    for (let second = first + WEEK_DAYS; second <= lastStart; second += 1) {
      const difference = weekDifference(totals, first * valuesPerDay, second * valuesPerDay, weekLength);
      if (best.length < limit || difference < best[best.length - 1].difference) {
        best.push({ first, second, difference });
        best.sort((a, b) => a.difference - b.difference || a.first - b.first || a.second - b.second);
        if (best.length > limit) best.pop();
      }
    }
    // The first weeks have the most pairs, so the progress counts pairs, not weeks.
    pairsDone += Math.max(0, firstWeeks - first);
    const newPercent = Math.floor((pairsDone / pairCount) * 100);
    if (newPercent > percent) {
      percent = newPercent;
      onProgress(percent);
    }
  }

  return best.map(({ first, second, difference }) => ({
    firstWeek: toDate(firstDay + first),
    secondWeek: toDate(firstDay + second),
    difference: difference / 100,
  }));
}
