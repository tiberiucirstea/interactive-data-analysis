import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword } from "../security/passwords.js";
import { withApi } from "./helpers.js";

const PASSWORD = "correct horse";
const secret = await hashPassword(PASSWORD);

async function addData(models) {
  await models.User.bulkCreate([
    { email: "ana@example.test", displayName: "Ana", role: "analyst", ...secret },
    { email: "admin@example.test", displayName: "Admin", role: "admin", ...secret },
  ]);
  const datasets = await models.Dataset.bulkCreate([
    { name: "Sales 2025", description: "Second year", status: "ready" },
    { name: "Sales 2026", status: "draft" },
    { name: "Sales 2024", description: "First year", status: "ready" },
    { name: "Old sales", status: "archived" },
    { name: "Broken import", status: "failed" },
    { name: "Loading", status: "importing" },
  ]);
  return Object.fromEntries(datasets.map((dataset) => [dataset.name, dataset]));
}

async function tokenFor(request, email) {
  const response = await request("/api/tokens", { method: "POST", json: { email, password: PASSWORD } });
  return (await response.json()).data.token;
}

async function get(request, path, token) {
  const response = await request(path, { token });
  return { status: response.status, body: await response.json() };
}

const names = (body) => body.data.map((dataset) => dataset.name);

test("the catalogue and a single dataset need a logged-in user", async () => {
  await withApi(async (request, models) => {
    const datasets = await addData(models);
    for (const path of ["/api/datasets", `/api/datasets/${datasets["Sales 2025"].id}`]) {
      const response = await request(path);
      assert.equal(response.status, 401, path);
      assert.equal(response.headers.get("www-authenticate"), "Bearer");
    }
  });
});

test("analysts see only ready datasets in the catalogue, sorted by name (INV-3)", async () => {
  await withApi(async (request, models) => {
    await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    const { status, body } = await get(request, "/api/datasets", token);
    assert.equal(status, 200);
    assert.deepEqual(names(body), ["Sales 2024", "Sales 2025"]);
    assert.deepEqual(body.meta, { total: 2, offset: 0, limit: 25 });

    for (const other of ["draft", "importing", "failed", "archived"]) {
      const filtered = await get(request, `/api/datasets?status=${other}`, token);
      assert.deepEqual(filtered.body, { data: [], meta: { total: 0, offset: 0, limit: 25 } }, other);
    }
    assert.deepEqual(names((await get(request, "/api/datasets?status=ready", token)).body), ["Sales 2024", "Sales 2025"]);
  });
});

test("admins see every dataset and can filter by status", async () => {
  await withApi(async (request, models) => {
    await addData(models);
    const token = await tokenFor(request, "admin@example.test");
    const all = await get(request, "/api/datasets", token);
    assert.deepEqual(names(all.body), ["Broken import", "Loading", "Old sales", "Sales 2024", "Sales 2025", "Sales 2026"]);
    assert.equal(all.body.meta.total, 6);
    assert.deepEqual(names((await get(request, "/api/datasets?status=draft", token)).body), ["Sales 2026"]);

    const page = await get(request, "/api/datasets?limit=2&offset=2", token);
    assert.deepEqual(names(page.body), ["Old sales", "Sales 2024"]);
    assert.deepEqual(page.body.meta, { total: 6, offset: 2, limit: 2 });
  });
});

test("one dataset is returned in the agreed shape, or 404 when the caller may not see it", async () => {
  await withApi(async (request, models) => {
    const datasets = await addData(models);
    const ana = await tokenFor(request, "ana@example.test");
    const admin = await tokenFor(request, "admin@example.test");
    const ready = datasets["Sales 2025"];

    const { status, body } = await get(request, `/api/datasets/${ready.id}`, ana);
    assert.equal(status, 200);
    assert.deepEqual(body, {
      data: {
        id: String(ready.id),
        name: "Sales 2025",
        description: "Second year",
        status: "ready",
        createdAt: ready.createdAt.toISOString(),
        updatedAt: ready.updatedAt.toISOString(),
      },
    });

    for (const id of [datasets["Sales 2026"].id, datasets["Old sales"].id, 999, "abc"]) {
      const hidden = await get(request, `/api/datasets/${id}`, ana);
      assert.deepEqual(hidden, {
        status: 404, body: { error: { code: "not_found", message: "Dataset not found" } },
      }, String(id));
    }
    assert.equal((await get(request, `/api/datasets/${datasets["Sales 2026"].id}`, admin)).body.data.status, "draft");
  });
});

test("invalid catalogue parameters return 400", async () => {
  await withApi(async (request, models) => {
    const datasets = await addData(models);
    const token = await tokenFor(request, "admin@example.test");
    for (const query of [
      "datasets?status=deleted", "datasets?status=", "datasets?limit=0", "datasets?limit=101",
      "datasets?offset=-1", "datasets?name=Sales", "datasets?status=ready&status=draft",
      `datasets/${datasets["Sales 2025"].id}?status=ready`,
    ]) {
      const { status, body } = await get(request, `/api/${query}`, token);
      assert.equal(status, 400, query);
      assert.equal(body.error.code, "validation_failed", query);
    }
  });
});
