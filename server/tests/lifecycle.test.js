import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashPassword } from "../security/passwords.js";
import { IMPORT_HEADER, parseImportFile } from "../services/imports.js";
import { withApi } from "./helpers.js";

const PASSWORD = "correct horse";
const secret = await hashPassword(PASSWORD);
const STATUSES = ["draft", "importing", "ready", "failed", "archived"];
const ALLOWED = { start_import: "draft", retry: "failed", archive: "ready", restore: "archived" };

// Each test gets its own empty folder for import files.
async function withImports(run) {
  const importsDir = await mkdtemp(join(tmpdir(), "imports-"));
  try {
    await withApi((request, models) => run(request, models, importsDir), { importsDir });
  } finally {
    await rm(importsDir, { recursive: true, force: true });
  }
}

async function addData(models) {
  await models.User.bulkCreate([
    { email: "ana@example.test", displayName: "Ana", role: "analyst", ...secret },
    { email: "admin@example.test", displayName: "Admin", role: "admin", ...secret },
  ]);
  const [books] = await models.Category.bulkCreate([{ name: "Books" }]);
  const [novel, atlas] = await models.Product.bulkCreate([
    { name: "Novel", categoryId: books.id, unitPrice: 30 },
    { name: "Atlas", categoryId: books.id, unitPrice: 50 },
  ]);
  const datasets = await models.Dataset.bulkCreate(STATUSES.map((status) => ({ name: `Dataset ${status}`, status })));
  return { novel, atlas, byStatus: Object.fromEntries(datasets.map((d) => [d.status, d])) };
}

async function tokenFor(request, email) {
  const response = await request("/api/tokens", { method: "POST", json: { email, password: PASSWORD } });
  return (await response.json()).data.token;
}

async function send(request, path, json, token) {
  const response = await request(path, { method: "POST", json, token });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

const transition = (request, dataset, action, token) =>
  send(request, `/api/datasets/${dataset.id}/transitions`, { action }, token);

test("only admins can create datasets and change their state (AC-4.4)", async () => {
  await withImports(async (request, models) => {
    const { byStatus } = await addData(models);
    const ana = await tokenFor(request, "ana@example.test");
    for (const [path, json] of [
      ["/api/datasets", { name: "New" }],
      [`/api/datasets/${byStatus.ready.id}/transitions`, { action: "archive" }],
    ]) {
      assert.equal((await send(request, path, json)).status, 401, path);
      const { status, body } = await send(request, path, json, ana);
      assert.equal(status, 403, path);
      assert.equal(body.error.code, "forbidden");
    }
    assert.equal((await models.Dataset.findByPk(byStatus.ready.id)).status, "ready");
    assert.equal(await models.Dataset.count(), 5);
  });
});

test("an admin creates a dataset, which starts as draft (AC-4.1)", async () => {
  await withImports(async (request, models) => {
    await addData(models);
    const admin = await tokenFor(request, "admin@example.test");
    const { status, headers, body } = await send(request, "/api/datasets", { name: "  Sales 2027 ", description: " Next year " }, admin);
    assert.equal(status, 201);
    assert.equal(headers.get("location"), `/api/datasets/${body.data.id}`);
    assert.deepEqual(
      { name: body.data.name, description: body.data.description, status: body.data.status },
      { name: "Sales 2027", description: "Next year", status: "draft" },
    );

    const duplicate = await send(request, "/api/datasets", { name: "Sales 2027" }, admin);
    assert.deepEqual(duplicate.body, {
      error: { code: "duplicate_name", message: "A dataset with this name already exists" },
    });
    assert.equal(duplicate.status, 409);

    for (const json of [{}, { name: "" }, { name: "   " }, { name: "x".repeat(101) }, { name: 5 },
      { name: "A", description: 7 }, { name: "A", status: "ready" }, ["A"]]) {
      const invalid = await send(request, "/api/datasets", json, admin);
      assert.equal(invalid.status, 400, JSON.stringify(json));
      assert.equal(invalid.body.error.code, "validation_failed");
    }
    assert.equal(await models.Dataset.count(), 6);
  });
});

test("archive and restore move a dataset between ready and archived", async () => {
  await withImports(async (request, models) => {
    const { byStatus } = await addData(models);
    const admin = await tokenFor(request, "admin@example.test");
    const ana = await tokenFor(request, "ana@example.test");
    const path = `/api/datasets/${byStatus.ready.id}`;

    const archived = await transition(request, byStatus.ready, "archive", admin);
    assert.equal(archived.status, 200);
    assert.equal(archived.body.data.status, "archived");
    assert.equal(archived.body.meta, undefined);
    assert.equal((await request(path, { token: ana })).status, 404);

    assert.equal((await transition(request, byStatus.ready, "restore", admin)).body.data.status, "ready");
    assert.equal((await request(path, { token: ana })).status, 200);
  });
});

test("every transition that is not allowed returns 409 and leaves the state unchanged (INV-5)", async () => {
  await withImports(async (request, models) => {
    const { byStatus } = await addData(models);
    const admin = await tokenFor(request, "admin@example.test");
    for (const action of Object.keys(ALLOWED)) {
      for (const status of STATUSES.filter((s) => s !== ALLOWED[action])) {
        const { status: code, body } = await transition(request, byStatus[status], action, admin);
        assert.equal(code, 409, `${action} from ${status}`);
        assert.deepEqual(body, {
          error: { code: "invalid_transition", message: `Cannot ${action} a dataset that is ${status}` },
        });
        assert.equal((await models.Dataset.findByPk(byStatus[status].id)).status, status);
      }
    }
    for (const json of [{}, { action: "delete" }, { action: "ready" }, { action: "archive", force: true }]) {
      assert.equal((await send(request, `/api/datasets/${byStatus.ready.id}/transitions`, json, admin)).status, 400);
    }
    assert.equal((await transition(request, { id: 999 }, "archive", admin)).status, 404);
  });
});

test("a valid import file saves every sale and makes the dataset ready", async () => {
  await withImports(async (request, models, importsDir) => {
    const { novel, atlas, byStatus } = await addData(models);
    const admin = await tokenFor(request, "admin@example.test");
    await writeFile(join(importsDir, `${byStatus.draft.id}.csv`), [
      IMPORT_HEADER,
      `2026-01-05,${novel.id},Iași,2,60`,
      `2026-01-06,${atlas.id}, Cluj-Napoca ,1,50.5`,
      `2026-02-28,${novel.id},București,3,90.25`,
      "",
    ].join("\r\n"));

    const { status, body } = await transition(request, byStatus.draft, "start_import", admin);
    assert.equal(status, 200);
    assert.equal(body.data.status, "ready");
    assert.deepEqual(body.meta, { importedSales: 3 });
    const sales = await models.Sale.findAll({
      where: { datasetId: byStatus.draft.id }, order: [["id", "ASC"]], raw: true,
      attributes: ["soldAt", "productId", "city", "quantity", "amount"],
    });
    assert.deepEqual(sales, [
      { soldAt: "2026-01-05", productId: novel.id, city: "Iași", quantity: 2, amount: 60 },
      { soldAt: "2026-01-06", productId: atlas.id, city: "Cluj-Napoca", quantity: 1, amount: 50.5 },
      { soldAt: "2026-02-28", productId: novel.id, city: "București", quantity: 3, amount: 90.25 },
    ]);
    // The statistics used by the query planner are updated after the new sales (DBP).
    const statistics = await models.Sale.sequelize.query(
      "SELECT idx FROM sqlite_stat1 WHERE tbl = 'sales'", { type: "SELECT" },
    );
    assert.equal(statistics.length, 3);
  });
});

test("an invalid row or a missing file saves nothing and makes the dataset failed; retry works", async () => {
  await withImports(async (request, models, importsDir) => {
    const { novel, byStatus } = await addData(models);
    const admin = await tokenFor(request, "admin@example.test");
    const file = join(importsDir, `${byStatus.draft.id}.csv`);

    const missing = await transition(request, byStatus.draft, "start_import", admin);
    assert.equal(missing.body.data.status, "failed");
    assert.deepEqual(missing.body.meta, { importError: `The import file ${byStatus.draft.id}.csv was not found` });

    await writeFile(file, `${IMPORT_HEADER}\n2026-01-05,${novel.id},Iași,2,60\n2026-01-06,${novel.id},Iași,1,0\n`);
    const invalid = await transition(request, byStatus.draft, "retry", admin);
    assert.equal(invalid.body.data.status, "failed");
    assert.deepEqual(invalid.body.meta, {
      importError: "Line 3: amount must be a number greater than 0, with at most 2 decimals",
    });
    assert.equal(await models.Sale.count(), 0);

    await writeFile(file, `${IMPORT_HEADER}\n2026-01-05,${novel.id},Iași,2,60\n2026-01-06,${novel.id},Iași,1,30\n`);
    const fixed = await transition(request, byStatus.draft, "retry", admin);
    assert.equal(fixed.body.data.status, "ready");
    assert.deepEqual(fixed.body.meta, { importedSales: 2 });
    assert.equal(await models.Sale.count(), 2);
  });
});

test("the import file is checked line by line before anything is saved (INV-6)", () => {
  const products = new Set([1, 2]);
  const cases = [
    ["", "Line 1 must be: soldAt,productId,city,quantity,amount"],
    ["soldAt,city,productId,quantity,amount\n", "Line 1 must be: soldAt,productId,city,quantity,amount"],
    [`${IMPORT_HEADER}\n`, "The file has no sales"],
    [`${IMPORT_HEADER}\n2026-01-05,1,Iași,2\n`, "Line 2: expected 5 values separated by commas, found 4"],
    [`${IMPORT_HEADER}\n2026-01-05,1,Iași,2,60\n2026-02-30,1,Iași,2,60\n`, "Line 3: soldAt must be a date in the form YYYY-MM-DD"],
    [`${IMPORT_HEADER}\n2026-01-05,3,Iași,2,60\n`, "Line 2: product 3 does not exist"],
    [`${IMPORT_HEADER}\n2026-01-05,abc,Iași,2,60\n`, "Line 2: product abc does not exist"],
    [`${IMPORT_HEADER}\n2026-01-05,1, ,2,60\n`, "Line 2: city must be a non-empty text of at most 100 characters"],
    [`${IMPORT_HEADER}\n2026-01-05,1,Iași,0,60\n`, "Line 2: quantity must be a whole number of at least 1"],
    [`${IMPORT_HEADER}\n2026-01-05,1,Iași,1.5,60\n`, "Line 2: quantity must be a whole number of at least 1"],
    [`${IMPORT_HEADER}\n2026-01-05,1,Iași,2,-60\n`, "Line 2: amount must be a number greater than 0, with at most 2 decimals"],
    [`${IMPORT_HEADER}\n2026-01-05,1,Iași,2,60.123\n`, "Line 2: amount must be a number greater than 0, with at most 2 decimals"],
  ];
  for (const [text, message] of cases) {
    assert.throws(() => parseImportFile(text, products), { message }, JSON.stringify(text));
  }
  assert.deepEqual(parseImportFile(`${IMPORT_HEADER}\n2026-01-05,2,Iași,2,60.5`, products), [
    { soldAt: "2026-01-05", productId: 2, city: "Iași", quantity: 2, amount: 60.5 },
  ]);
});
