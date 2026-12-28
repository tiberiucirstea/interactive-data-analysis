import http from "k6/http";
import { check, sleep } from "k6";

// The workload of docs/capacity.md, run by k6: each virtual user is one of the two analysts and repeats
// one operation after another, with 1–3 s of think time between them:
//   60% a page of sales, 30% an aggregation, 10% a saved analysis (list, create, open, delete).
// Each user first waits 0–3 s, so the users do not all send their first request at the same moment.
// Started by scripts/load-test.js (npm run load), which logs the analysts in before the test and passes
// the variables below: the address of the API, their tokens (separated by commas), the users and the duration.

const BASE_URL = __ENV.BASE_URL;
const TOKENS = __ENV.LOAD_TOKENS.split(",");

export const options = {
  scenarios: {
    analysts: { executor: "constant-vus", vus: Number(__ENV.VUS), duration: __ENV.DURATION },
  },
  // The service objectives (docs/capacity.md, section 2). A level that misses one is reported, not stopped.
  // The entries without a limit only make k6 report the requests of the scenario apart from setup().
  thresholds: {
    "http_req_duration{operation:sales}": ["p(95)<500"],
    "http_req_duration{operation:aggregate}": ["p(95)<1000"],
    "http_req_duration{operation:analysis}": ["p(95)<300"],
    "http_req_failed{scenario:analysts}": ["rate<0.01"],
    "http_req_duration{scenario:analysts}": [],
    "http_reqs{scenario:analysts}": [],
  },
  summaryTrendStats: ["med", "p(95)", "max"],
};

const pick = (values) => values[Math.floor(Math.random() * values.length)];
const chance = (probability) => Math.random() < probability;
const query = (values) => Object.entries(values)
  .map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("&");

const authorization = (token) => ({ headers: { Authorization: `Bearer ${token}` } });

// Runs once before the virtual users start: finds the ready dataset and the values for the filters.
export function setup() {
  const auth = authorization(TOKENS[0]);
  const datasets = http.get(`${BASE_URL}/api/datasets?status=ready`, auth).json("data");
  if (datasets.length === 0) throw new Error("No ready dataset: run npm run seed first");
  const datasetId = datasets[0].id;
  const facets = http.get(`${BASE_URL}/api/datasets/${datasetId}/facets`, auth).json("data");
  return { datasetId, categoryIds: facets.categories.map((category) => category.id), cities: facets.cities };
}

// Filters as the Explore page sends them: often a city, sometimes a category or a year.
function randomFilters({ categoryIds, cities }) {
  const filters = {};
  if (chance(0.5)) filters.city = pick(cities);
  if (chance(0.3)) filters.categoryId = pick(categoryIds);
  if (chance(0.2)) {
    const year = pick(["2024", "2025"]);
    filters.from = `${year}-01-01`;
    filters.to = `${year}-12-31`;
  }
  return filters;
}

function salesPage(data, auth) {
  const values = {
    ...randomFilters(data),
    sort: pick(["soldAt", "amount", "quantity"]), order: pick(["desc", "asc"]),
    limit: 25, offset: 25 * Math.floor(Math.random() * 10),
  };
  const response = http.get(`${BASE_URL}/api/datasets/${data.datasetId}/sales?${query(values)}`,
    { ...auth, tags: { operation: "sales", name: "sales" } });
  check(response, { "sales 200": (r) => r.status === 200 });
}

function aggregation(data, auth) {
  const values = {
    ...randomFilters(data),
    indicator: pick(["sum", "avg", "count"]), groupBy: pick(["month", "category", "city", "product"]),
  };
  const response = http.get(`${BASE_URL}/api/datasets/${data.datasetId}/aggregates?${query(values)}`,
    { ...auth, tags: { operation: "aggregate", name: "aggregates" } });
  check(response, { "aggregates 200": (r) => r.status === 200 });
}

// Creates an analysis and deletes it again, so the database is the same after the test.
function savedAnalysis(data, auth) {
  const params = (name) => ({ ...auth, tags: { operation: "analysis", name } });
  const list = http.get(`${BASE_URL}/api/analyses`, params("analyses list"));
  const body = JSON.stringify({
    name: `Load test ${__VU}-${__ITER}-${Date.now()}`,
    datasetId: data.datasetId,
    config: { filters: {}, indicator: "sum", groupBy: "month", chartType: "bar", currency: "RON" },
  });
  const created = http.post(`${BASE_URL}/api/analyses`, body,
    { ...params("analyses create"), headers: { ...auth.headers, "Content-Type": "application/json" } });
  check(created, { "analysis created": (r) => r.status === 201, "analyses listed": () => list.status === 200 });
  if (created.status !== 201) return;
  const id = created.json("data.id");
  const opened = http.get(`${BASE_URL}/api/analyses/${id}`, params("analyses open"));
  const deleted = http.del(`${BASE_URL}/api/analyses/${id}`, null, params("analyses delete"));
  check(opened, { "analysis opened": (r) => r.status === 200, "analysis deleted": () => deleted.status === 204 });
}

export default function (data) {
  if (__ITER === 0) sleep(Math.random() * 3);
  const auth = authorization(TOKENS[__VU % TOKENS.length]);
  const roll = Math.random();
  if (roll < 0.6) salesPage(data, auth);
  else if (roll < 0.9) aggregation(data, auth);
  else savedAnalysis(data, auth);
  sleep(1 + Math.random() * 2);
}
