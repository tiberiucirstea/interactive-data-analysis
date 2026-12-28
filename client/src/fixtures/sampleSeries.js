// Temporary data for the similar weeks computation, used until the server provides it.
// The same random seed always gives the same 100,000 sales (2024-2025, 200 products, 8 cities).
const CITIES = ["București", "Cluj-Napoca", "Iași", "Timișoara", "Constanța", "Brașov", "Craiova", "Oradea"];
const DAY_COUNT = 731;
const PRODUCT_COUNT = 200;

function createRandom(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function createSampleSeries(count = 100_000, seed = 2026) {
  const random = createRandom(seed);
  const pick = (size) => Math.floor(random() * size);
  const series = { soldAt: [], productId: [], city: [], amount: [] };

  for (let i = 0; i < count; i += 1) {
    series.soldAt.push(new Date(Date.UTC(2024, 0, 1 + pick(DAY_COUNT))).toISOString().slice(0, 10));
    series.productId.push(1 + pick(PRODUCT_COUNT));
    series.city.push(CITIES[pick(CITIES.length)]);
    series.amount.push((1 + pick(200_000)) / 100);
  }
  return series;
}
