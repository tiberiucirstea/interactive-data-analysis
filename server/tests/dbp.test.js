import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measure, QUERIES, report, SALES_INDEXES } from "../../scripts/measure-dbp.js";
import { seed } from "../../scripts/seed.js";
import { createDatabase } from "../database.js";
import { listSales } from "../services/sales.js";

// A seeded database file with a few thousand sales, removed after the test.
async function withSeededFile(run) {
  const folder = await mkdtemp(join(tmpdir(), "dbp-test-"));
  const storage = join(folder, "app.sqlite");
  try {
    const database = await createDatabase({ storage });
    try {
      await seed(database, { sales: 3000 });
    } finally {
      await database.close();
    }
    await run(storage);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const NO_FILTERS = { from: undefined, to: undefined, categoryId: undefined, productId: undefined, city: undefined };

// Every page of a query, one after another, as one list of ids.
async function walkPages(models, datasetId, filters, sort, order) {
  const ids = [];
  for (let offset = 0; ; offset += 100) {
    const { sales } = await listSales(models, datasetId, { filters, sort, order, limit: 100, offset });
    if (sales.length === 0) return ids;
    ids.push(...sales.map((sale) => sale.id));
  }
}

test("the seeded database has the sales indexes and their statistics", async () => {
  await withSeededFile(async (storage) => {
    const database = await createDatabase({ storage });
    try {
      const indexes = await database.sequelize.query(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'sales' ORDER BY name",
        { type: "SELECT" },
      );
      assert.deepEqual(indexes.map((index) => index.name), [...SALES_INDEXES].sort());
      const statistics = await database.sequelize.query(
        "SELECT idx FROM sqlite_stat1 WHERE tbl = 'sales'", { type: "SELECT" },
      );
      assert.deepEqual(statistics.map((row) => row.idx).sort(), [...SALES_INDEXES].sort());
    } finally {
      await database.close();
    }
  });
});

test("the indexes do not change any result: same pages, same totals, same aggregates (DBP, INV-2)", async () => {
  await withSeededFile(async (storage) => {
    const database = await createDatabase({ storage });
    const { sequelize, models } = database;
    try {
      const dataset = await models.Dataset.findOne({ where: { status: "ready" } });
      const context = { datasetId: dataset.id, middle: 1500 };
      const answers = () => Promise.all(QUERIES.filter((query) => query.run).map((query) => query.run(models, context)));
      const walks = () => Promise.all([
        walkPages(models, dataset.id, NO_FILTERS, "amount", "asc"),
        walkPages(models, dataset.id, { ...NO_FILTERS, city: "Iași" }, "quantity", "desc"),
        walkPages(models, dataset.id, { ...NO_FILTERS, categoryId: 2, from: "2025-01-01" }, "soldAt", "desc"),
      ]);

      const withIndexes = { answers: await answers(), walks: await walks() };
      for (const name of SALES_INDEXES) await sequelize.query(`DROP INDEX ${name}`);
      const withoutIndexes = { answers: await answers(), walks: await walks() };

      assert.deepEqual(withIndexes, withoutIndexes);
      const [allPages] = withIndexes.walks;
      assert.equal(allPages.length, 3000);
      assert.equal(new Set(allPages).size, 3000);
      assert.ok(withIndexes.answers[0].sales.length === 25 && withIndexes.answers[4].length > 0);
    } finally {
      await database.close();
    }
  });
});

test("the measurement reports every query with its SQL and plan, with and without the indexes", async () => {
  await withSeededFile(async (storage) => {
    const options = { runs: 2, warmUp: 1 };
    // The memory of one call is measured only when Node.js can start a garbage collection.
    globalThis.gc = () => {};
    let after;
    try {
      after = await measure({ storage, ...options });
    } finally {
      delete globalThis.gc;
    }
    assert.deepEqual(after.results.map((result) => result.id), QUERIES.map((query) => query.id));
    assert.equal(after.sales, 3000);
    assert.equal(after.middle, 1500);
    for (const result of after.results) {
      assert.ok(result.plans.length >= 1, result.id);
      assert.ok(result.service.median >= 0 && result.service.p95 >= result.service.median, result.id);
      assert.equal(result.http === undefined, result.id === "Q2-cursor", result.id);
      assert.equal(result.size === undefined, result.id === "Q2-cursor", result.id);
      assert.ok(result.memory >= 0, result.id);
    }
    const find = (measured, id) => measured.results.find((result) => result.id === id);
    const plan = (measured, id) => find(measured, id).plans.flatMap((step) => step.plan);
    assert.ok(plan(after, "Q1").some((step) => step.includes("INDEX sales_dataset_sold_at")));
    // The series sends every sale of the dataset, so its answer is much larger than a page of 25 sales.
    assert.ok(plan(after, "Q7").some((step) => step.includes("INDEX sales_dataset_sold_at")));
    assert.ok(find(after, "Q7").size > 20 * find(after, "Q1").size);

    const before = await measure({ storage, withoutIndexes: true, ...options });
    assert.ok(plan(before, "Q1").every((step) => !step.includes("INDEX sales_")));
    assert.ok(plan(before, "Q1").includes("SCAN Sale"));
    assert.ok(plan(before, "Q7").includes("SCAN Sale"));
    assert.ok(before.results.every((result) => result.memory === undefined));

    const text = report(before, { withoutIndexes: true, ...options });
    assert.match(text, /^Indexes on sales: none \(baseline\)/);
    assert.match(text, /\| Q1 Page of sales, newest first \| [\d.]+ \/ [\d.]+ \| [\d.]+ \/ [\d.]+ \| [\d.]+ \| – \| 2 \|/);
    assert.match(text, /\| Q2-cursor .* \| – \/ – \| – \| – \| 1 \|/);
    assert.match(report(after, options), /\| Q7 All sales for the client computation \(series\) \| .* \| [\d.]+ \| [\d.]+ \| 1 \|/);
  });
});
