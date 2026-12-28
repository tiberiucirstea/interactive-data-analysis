import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDatabase } from "../database.js";
import { verifyPassword } from "../security/passwords.js";
import { parseImportFile } from "../services/imports.js";
import { DEMO_PASSWORD, seed } from "../../scripts/seed.js";

async function seeded(options, run) {
  const database = await createDatabase();
  try {
    const summary = await seed(database, options);
    await run(database, summary);
  } finally {
    await database.close();
  }
}

test("seed creates users, catalogue, datasets and the requested number of sales", async () => {
  await seeded({ sales: 2000 }, async ({ models }, summary) => {
    const { User, Category, Product, Dataset, Sale } = models;
    assert.deepEqual(summary, { users: 3, categories: 5, products: 200, datasets: 2, sales: 2000 });
    assert.equal(await User.count({ where: { role: "admin" } }), 1);
    assert.equal(await User.count({ where: { role: "analyst" } }), 2);
    assert.equal(await Category.count(), 5);
    assert.equal(await Product.count(), 200);
    assert.deepEqual((await Dataset.findAll({ order: [["id", "ASC"]] })).map((d) => d.status), ["ready", "draft"]);
    assert.equal(await Sale.count(), 2000);
  });
});

test("every seeded sale is valid and belongs to the ready dataset", async () => {
  await seeded({ sales: 2000 }, async ({ models }) => {
    const { Dataset, Product, Sale } = models;
    const ready = await Dataset.findOne({ where: { status: "ready" } });
    const prices = new Map((await Product.findAll()).map((p) => [p.id, Number(p.unitPrice)]));
    for (const row of await Sale.findAll({ raw: true })) {
      assert.equal(row.datasetId, ready.id);
      assert.ok(row.soldAt >= "2024-01-01" && row.soldAt <= "2025-12-31", row.soldAt);
      assert.ok(row.quantity >= 1 && row.quantity <= 5);
      assert.equal(row.amount, Math.round(prices.get(row.productId) * row.quantity * 100) / 100);
    }
  });
});

test("the same random seed produces exactly the same sales", async () => {
  const snapshot = async ({ models }) =>
    JSON.stringify(await models.Sale.findAll({ raw: true, order: [["id", "ASC"]] }));
  let first;
  await seeded({ sales: 500, randomSeed: 7 }, async (database) => { first = await snapshot(database); });
  await seeded({ sales: 500, randomSeed: 7 }, async (database) => {
    assert.equal(await snapshot(database), first);
  });
});

test("passwords are stored only as scrypt hashes", async () => {
  await seeded({ sales: 10 }, async ({ models }) => {
    const user = await models.User.findOne({ where: { email: "ana@example.test" } });
    assert.notEqual(user.passwordHash, DEMO_PASSWORD);
    assert.equal(await verifyPassword(DEMO_PASSWORD, user), true);
    assert.equal(await verifyPassword("wrong password", user), false);
  });
});

test("seed writes a valid import file for the draft dataset, without changing the other sales", async () => {
  const importsDir = await mkdtemp(join(tmpdir(), "imports-"));
  try {
    let withoutFile;
    await seeded({ sales: 300 }, async ({ models }) => {
      withoutFile = JSON.stringify(await models.Sale.findAll({ raw: true, order: [["id", "ASC"]] }));
    });
    await seeded({ sales: 300, importsDir, importSales: 40 }, async ({ models }) => {
      assert.equal(JSON.stringify(await models.Sale.findAll({ raw: true, order: [["id", "ASC"]] })), withoutFile);
      const draft = await models.Dataset.findOne({ where: { status: "draft" } });
      const text = await readFile(join(importsDir, `${draft.id}.csv`), "utf8");
      const productIds = new Set((await models.Product.findAll()).map((product) => product.id));
      const sales = parseImportFile(text, productIds);
      assert.equal(sales.length, 40);
      assert.ok(sales.every(({ soldAt }) => soldAt >= "2026-01-01" && soldAt <= "2026-12-31"));
    });
  } finally {
    await rm(importsDir, { recursive: true, force: true });
  }
});
