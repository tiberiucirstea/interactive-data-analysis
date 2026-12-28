import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { cpus, platform, release, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Op } from "sequelize";
import sqlite3 from "sqlite3";
import { createApp } from "../server/app.js";
import { createDatabase } from "../server/database.js";
import { listen } from "../server/server.js";
import { aggregateSales, getSeries, listSales } from "../server/services/sales.js";
import { DEMO_PASSWORD } from "./seed.js";

// Measures the DBP queries (docs/packages/dbp.md) on a seeded database: for each query the median and
// p95 time in the service layer and through HTTP, the size of the answer, the memory one call uses,
// the SQL statements it runs and their plans.
//   npm run measure:dbp                        the database as it is, with the indexes
//   npm run measure:dbp -- --without-indexes   a temporary copy without the sales indexes (the baseline)

const NO_FILTERS = { from: undefined, to: undefined, categoryId: undefined, productId: undefined, city: undefined };
const page = (filters, extra = {}) => ({
  filters: { ...NO_FILTERS, ...filters }, sort: "soldAt", order: "desc", limit: 25, offset: 0, ...extra,
});
const aggregate = (filters, indicator, groupBy) => ({ filters: { ...NO_FILTERS, ...filters }, indicator, groupBy });

// Each query gets the dataset id and "middle", the offset of the page in the middle of the dataset
// (50,000 for the seeded 100,000 sales).
export const QUERIES = [
  {
    id: "Q1", text: "Page of sales, newest first",
    path: () => "sales?sort=soldAt&order=desc&limit=25&offset=0",
    run: (models, { datasetId }) => listSales(models, datasetId, page({})),
  },
  {
    id: "Q2", text: "Page in the middle of the result",
    path: ({ middle }) => `sales?sort=soldAt&order=desc&limit=25&offset=${middle}`,
    run: (models, { datasetId, middle }) => listSales(models, datasetId, page({}, { offset: middle })),
  },
  {
    id: "Q3", text: "Date range and city",
    path: () => "sales?from=2025-01-01&to=2025-03-31&city=Cluj-Napoca",
    run: (models, { datasetId }) =>
      listSales(models, datasetId, page({ from: "2025-01-01", to: "2025-03-31", city: "Cluj-Napoca" })),
  },
  {
    id: "Q4", text: "Category (through products)",
    path: () => "sales?categoryId=2",
    run: (models, { datasetId }) => listSales(models, datasetId, page({ categoryId: 2 })),
  },
  {
    id: "Q5", text: "Total by month",
    path: () => "aggregates?indicator=sum&groupBy=month",
    run: (models, { datasetId }) => aggregateSales(models, datasetId, aggregate({}, "sum", "month")),
  },
  {
    id: "Q6", text: "Average by category, first half of 2025",
    path: () => "aggregates?indicator=avg&groupBy=category&from=2025-01-01&to=2025-06-30",
    run: (models, { datasetId }) =>
      aggregateSales(models, datasetId, aggregate({ from: "2025-01-01", to: "2025-06-30" }, "avg", "category")),
  },
  {
    // The only request that reads every sale of the dataset: the input of the client computation (WRK).
    id: "Q7", text: "All sales for the client computation (series)",
    path: () => "series",
    run: (models, { datasetId }) => getSeries(models, datasetId),
  },
  {
    // The same page as Q2, found after the last sale of the page before it instead of by skipping rows.
    id: "Q2-cursor", text: "Q2 with a cursor instead of an offset (alternative B, not in the API)",
    prepare: async ({ Sale }, { datasetId, middle }) => {
      const [last] = await Sale.findAll({
        attributes: ["id", "soldAt"], where: { datasetId }, order: [["soldAt", "DESC"], ["id", "DESC"]],
        offset: middle - 1, limit: 1, raw: true,
      });
      return () => Sale.findAll({
        where: {
          datasetId,
          [Op.or]: [{ soldAt: { [Op.lt]: last.soldAt } }, { soldAt: last.soldAt, id: { [Op.lt]: last.id } }],
        },
        order: [["soldAt", "DESC"], ["id", "DESC"]],
        limit: 25,
      });
    },
  },
];

export const SALES_INDEXES = ["sales_dataset_sold_at", "sales_dataset_city", "sales_dataset_product"];

// How much the heap grows during one call, in bytes: an estimate of the memory the call needs. It is
// measured only when Node.js runs with --expose-gc (npm run measure:dbp does), after a full collection.
async function heapDuringCall(run) {
  if (typeof globalThis.gc !== "function") return undefined;
  globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  await run();
  return Math.max(0, process.memoryUsage().heapUsed - before);
}

const percentile = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];
const milliseconds = (value) => (value === undefined ? "–" : value.toFixed(1));
const kilobytes = (bytes) => (bytes === undefined ? "–" : (bytes / 1024).toFixed(1));
const megabytes = (bytes) => (bytes === undefined ? "–" : (bytes / 2 ** 20).toFixed(1));

async function time(run, { runs, warmUp }) {
  for (let index = 0; index < warmUp; index += 1) await run();
  const times = [];
  for (let index = 0; index < runs; index += 1) {
    const started = performance.now();
    await run();
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  return { median: percentile(times, 0.5), p95: percentile(times, 0.95) };
}

// Removes the sales indexes and the statistics of ANALYZE, as before the optimization. It uses its own
// connection, so the two open connections notice the change and forget the old statistics too.
async function dropIndexes(storage) {
  const sql = [...SALES_INDEXES.map((name) => `DROP INDEX IF EXISTS ${name};`), "DROP TABLE IF EXISTS sqlite_stat1;"];
  const connection = await new Promise((resolve, reject) => {
    const opened = new sqlite3.Database(storage, (error) => (error ? reject(error) : resolve(opened)));
  });
  try {
    await new Promise((resolve, reject) => connection.exec(sql.join("\n"), (error) => (error ? reject(error) : resolve())));
  } finally {
    await new Promise((resolve) => connection.close(resolve));
  }
}

// Opens the database file and measures every query. With withoutIndexes the sales indexes and the
// statistics are dropped first, as before the optimization, so it must be given a copy of the database.
export async function measure({ storage, withoutIndexes = false, runs = 20, warmUp = 3 }) {
  let statements = null;
  const database = await createDatabase({
    storage,
    logging: (sql) => statements?.push(sql.replace(/^Executing \(default\): /, "")),
  });
  const app = await createApp({ storage });
  const server = createServer(app);
  try {
    const { sequelize, models } = database;
    if (withoutIndexes) await dropIndexes(storage);
    const dataset = await models.Dataset.findOne({ where: { status: "ready" }, order: [["id", "ASC"]] });
    const base = await listen(server);
    const login = await fetch(`${base}/api/tokens`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "ana@example.test", password: DEMO_PASSWORD }),
    });
    const { token } = (await login.json()).data;
    const get = async (path) => {
      const response = await fetch(`${base}/api/datasets/${dataset.id}/${path}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error(`${path} answered ${response.status}`);
      return (await response.arrayBuffer()).byteLength;
    };

    const sales = await models.Sale.count({ where: { datasetId: dataset.id } });
    const context = { datasetId: dataset.id, middle: Math.max(25, Math.floor(sales / 50) * 25) };
    const results = [];
    for (const query of QUERIES) {
      const run = query.prepare ? await query.prepare(models, context) : () => query.run(models, context);
      statements = [];
      await run();
      const sqls = statements;
      statements = null;
      const plans = [];
      for (const sql of sqls) {
        const rows = await sequelize.query(`EXPLAIN QUERY PLAN ${sql}`, { type: "SELECT" });
        plans.push({ sql, plan: rows.map((row) => row.detail) });
      }
      const memory = await heapDuringCall(run);
      const service = await time(run, { runs, warmUp });
      const size = query.path ? await get(query.path(context)) : undefined;
      const http = query.path ? await time(() => get(query.path(context)), { runs, warmUp }) : undefined;
      results.push({ ...query, service, http, size, memory, plans });
    }
    const [{ version }] = await sequelize.query("SELECT sqlite_version() AS version", { type: "SELECT" });
    return { results, sales, middle: context.middle, sqliteVersion: version };
  } finally {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    await closed;
    await app.locals.closeDatabase();
    await database.close();
  }
}

export function report({ results, sales, middle, sqliteVersion }, { withoutIndexes, runs, warmUp }) {
  const cpu = cpus();
  const lines = [
    `Indexes on sales: ${withoutIndexes ? "none (baseline)" : SALES_INDEXES.join(", ")}`,
    `Sales in the dataset: ${sales}; the page in the middle starts at offset ${middle}; `
      + `${runs} runs after ${warmUp} warm-up runs`,
    `Environment: ${cpu[0]?.model ?? "unknown CPU"} × ${cpu.length}, ${Math.round(totalmem() / 2 ** 30)} GB RAM, `
      + `${platform()} ${release()}, Node.js ${process.version}, SQLite ${sqliteVersion}`,
    "",
    "| Query | Service median / p95 (ms) | HTTP median / p95 (ms) | Answer (KB) | Memory of one call (MB) "
      + "| SQL statements |",
    "|---|---|---|---:|---:|---:|",
    ...results.map((result) => `| ${result.id} ${result.text} | ${milliseconds(result.service.median)} / `
      + `${milliseconds(result.service.p95)} | ${milliseconds(result.http?.median)} / ${milliseconds(result.http?.p95)} `
      + `| ${kilobytes(result.size)} | ${megabytes(result.memory)} | ${result.plans.length} |`),
    "",
    "Plans:",
  ];
  for (const result of results) {
    lines.push("", `${result.id}:`);
    for (const { sql, plan } of result.plans) {
      lines.push(`  ${sql.length > 110 ? `${sql.slice(0, 110)}…` : sql}`);
      for (const step of plan) lines.push(`    ${step}`);
    }
  }
  return lines.join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const withoutIndexes = process.argv.includes("--without-indexes");
  const source = process.env.SQLITE_STORAGE ?? fileURLToPath(new URL("../data/app.sqlite", import.meta.url));
  const options = { runs: 20, warmUp: 3, withoutIndexes };
  // The baseline is measured on a copy, so the real database keeps its indexes.
  const folder = withoutIndexes ? await mkdtemp(join(tmpdir(), "dbp-")) : undefined;
  const storage = withoutIndexes ? join(folder, "baseline.sqlite") : source;
  try {
    if (withoutIndexes) await copyFile(source, storage);
    console.log(report(await measure({ storage, ...options }), options));
  } finally {
    if (folder) await rm(folder, { recursive: true, force: true });
  }
}
