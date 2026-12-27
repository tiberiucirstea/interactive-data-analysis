import test from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "../database.js";

async function withDatabase(run) {
  const database = await createDatabase();
  try {
    await run(database);
  } finally {
    await database.close();
  }
}

async function createCatalog({ models }) {
  const { User, Dataset, Category, Product } = models;
  const user = await User.create({
    email: "ana@example.test", displayName: "Ana", passwordSalt: "salt", passwordHash: "hash",
  });
  const dataset = await Dataset.create({ name: "Sales" });
  const category = await Category.create({ name: "Books" });
  const product = await Product.create({ name: "Novel", categoryId: category.id, unitPrice: 45 });
  return { user, dataset, category, product };
}

const sale = (dataset, product, changes = {}) => ({
  datasetId: dataset.id, productId: product.id, city: "Iași", soldAt: "2025-05-04",
  quantity: 1, amount: 45, ...changes,
});

test("creates the seven tables from the architecture document", async () => {
  await withDatabase(async ({ sequelize }) => {
    const tables = await sequelize.getQueryInterface().showAllTables();
    assert.deepEqual([...tables].sort(), [
      "auth_tokens", "categories", "datasets", "products", "sales", "saved_analyses", "users",
    ]);
  });
});

test("new users are analysts and new datasets are drafts by default", async () => {
  await withDatabase(async (database) => {
    const { user, dataset } = await createCatalog(database);
    assert.equal(user.role, "analyst");
    assert.equal(user.enabled, true);
    assert.equal(dataset.status, "draft");
  });
});

test("the model rejects invalid sales before any SQL is sent", async () => {
  await withDatabase(async (database) => {
    const { dataset, product } = await createCatalog(database);
    const { Sale } = database.models;
    for (const changes of [{ quantity: 0 }, { amount: 0 }, { amount: -5 }, { city: "" }]) {
      await assert.rejects(Sale.create(sale(dataset, product, changes)), { name: "SequelizeValidationError" });
    }
    assert.equal(await Sale.count(), 0);
  });
});

test("database CHECK constraints protect quantity, amount, price, status and role (INV-6)", async () => {
  await withDatabase(async (database) => {
    const { dataset, product, category } = await createCatalog(database);
    const { sequelize } = database;
    const rejected = [
      `INSERT INTO sales (datasetId, productId, city, soldAt, quantity, amount)
       VALUES (${dataset.id}, ${product.id}, 'Iași', '2025-05-04', 0, 45)`,
      `INSERT INTO sales (datasetId, productId, city, soldAt, quantity, amount)
       VALUES (${dataset.id}, ${product.id}, 'Iași', '2025-05-04', 1, 0)`,
      `INSERT INTO products (name, categoryId, unitPrice) VALUES ('Free', ${category.id}, 0)`,
      `UPDATE datasets SET status = 'deleted' WHERE id = ${dataset.id}`,
      `UPDATE users SET role = 'superuser'`,
    ];
    for (const sql of rejected) {
      await assert.rejects(sequelize.query(sql), (error) => {
        assert.match(error.parent.message, /CHECK constraint failed/);
        return true;
      });
    }
  });
});

test("foreign keys reject sales for a missing product or dataset", async () => {
  await withDatabase(async (database) => {
    const { dataset, product } = await createCatalog(database);
    const { Sale } = database.models;
    await assert.rejects(Sale.create(sale(dataset, { id: 999 })), { name: "SequelizeForeignKeyConstraintError" });
    await assert.rejects(Sale.create(sale({ id: 999 }, product)), { name: "SequelizeForeignKeyConstraintError" });
  });
});

test("a product that has sales cannot be deleted", async () => {
  await withDatabase(async (database) => {
    const { dataset, product } = await createCatalog(database);
    await database.models.Sale.create(sale(dataset, product));
    await assert.rejects(product.destroy(), { name: "SequelizeForeignKeyConstraintError" });
  });
});

test("saved analysis names are unique per owner, not globally", async () => {
  await withDatabase(async (database) => {
    const { user, dataset } = await createCatalog(database);
    const { User, SavedAnalysis } = database.models;
    const other = await User.create({
      email: "mihai@example.test", displayName: "Mihai", passwordSalt: "salt", passwordHash: "hash",
    });
    const analysis = (ownerId) => ({ ownerId, datasetId: dataset.id, name: "Monthly totals", config: { groupBy: "month" } });
    await SavedAnalysis.create(analysis(user.id));
    await assert.rejects(SavedAnalysis.create(analysis(user.id)), { name: "SequelizeUniqueConstraintError" });
    await SavedAnalysis.create(analysis(other.id));
    assert.equal(await SavedAnalysis.count(), 2);
  });
});

test("deleting a user also deletes their tokens and saved analyses", async () => {
  await withDatabase(async (database) => {
    const { user, dataset } = await createCatalog(database);
    const { AuthToken, SavedAnalysis } = database.models;
    await AuthToken.create({ userId: user.id, tokenHash: "a".repeat(64), expiresAt: new Date() });
    await SavedAnalysis.create({ ownerId: user.id, datasetId: dataset.id, name: "Mine", config: {} });
    await user.destroy();
    assert.equal(await AuthToken.count(), 0);
    assert.equal(await SavedAnalysis.count(), 0);
  });
});

test("emails are unique", async () => {
  await withDatabase(async (database) => {
    await createCatalog(database);
    await assert.rejects(database.models.User.create({
      email: "ana@example.test", displayName: "Copy", passwordSalt: "salt", passwordHash: "hash",
    }), { name: "SequelizeUniqueConstraintError" });
  });
});
