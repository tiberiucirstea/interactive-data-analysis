import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword } from "../security/passwords.js";
import { withApi } from "./helpers.js";

const PASSWORD = "correct horse";
const secret = await hashPassword(PASSWORD);

const CONFIG = {
  filters: { from: "2025-01-01", to: "2025-06-30", city: "Iași" },
  indicator: "sum",
  groupBy: "month",
  chartType: "bar",
  currency: "RON",
};

async function addData(models) {
  await models.User.bulkCreate([
    { email: "ana@example.test", displayName: "Ana", role: "analyst", ...secret },
    { email: "mihai@example.test", displayName: "Mihai", role: "analyst", ...secret },
    { email: "admin@example.test", displayName: "Admin", role: "admin", ...secret },
  ]);
  const [ready, draft] = await models.Dataset.bulkCreate([
    { name: "Sales 2025", status: "ready" },
    { name: "Sales 2026", status: "draft" },
  ]);
  return { ready, draft };
}

async function tokenFor(request, email) {
  const response = await request("/api/tokens", { method: "POST", json: { email, password: PASSWORD } });
  return (await response.json()).data.token;
}

async function call(request, method, path, token, json) {
  const response = await request(path, { method, token, json });
  const body = response.status === 204 ? null : await response.json();
  return { status: response.status, headers: response.headers, body };
}

const save = (request, token, json) => call(request, "POST", "/api/analyses", token, json);
const newAnalysis = (dataset, name, config = CONFIG) => ({ name, datasetId: String(dataset.id), config });

test("saved analyses need a logged-in user", async () => {
  await withApi(async (request) => {
    for (const [method, path] of [
      ["GET", "/api/analyses"], ["POST", "/api/analyses"], ["GET", "/api/analyses/1"],
      ["PATCH", "/api/analyses/1"], ["DELETE", "/api/analyses/1"],
    ]) {
      const { status, headers } = await call(request, method, path, undefined, method === "GET" ? undefined : {});
      assert.equal(status, 401, `${method} ${path}`);
      assert.equal(headers.get("www-authenticate"), "Bearer");
    }
  });
});

test("an analyst saves analyses, lists them and reopens one with the same settings (AC-2.4, AC-2.5)", async () => {
  await withApi(async (request, models) => {
    const { ready } = await addData(models);
    const ana = await tokenFor(request, "ana@example.test");

    const created = await save(request, ana, newAnalysis(ready, "  Iași, first half  "));
    assert.equal(created.status, 201);
    const { id, createdAt, updatedAt, ...rest } = created.body.data;
    assert.equal(created.headers.get("location"), `/api/analyses/${id}`);
    assert.match(id, /^\d+$/);
    assert.ok(!Number.isNaN(Date.parse(createdAt)) && updatedAt === createdAt);
    assert.deepEqual(rest, { name: "Iași, first half", datasetId: String(ready.id), config: CONFIG });

    const reopened = await call(request, "GET", `/api/analyses/${id}`, ana);
    assert.equal(reopened.status, 200);
    assert.deepEqual(reopened.body.data, created.body.data);

    await save(request, ana, newAnalysis(ready, "By city", { ...CONFIG, filters: {}, groupBy: "city" }));
    await save(request, ana, newAnalysis(ready, "Count by product", { ...CONFIG, indicator: "count", groupBy: "product" }));
    const list = await call(request, "GET", "/api/analyses", ana);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.data.map((analysis) => analysis.name), ["By city", "Count by product", "Iași, first half"]);
    assert.deepEqual(list.body.meta, { total: 3, offset: 0, limit: 25 });

    const page = await call(request, "GET", "/api/analyses?limit=1&offset=1", ana);
    assert.deepEqual(page.body.data.map((analysis) => analysis.name), ["Count by product"]);
    assert.deepEqual(page.body.meta, { total: 3, offset: 1, limit: 1 });
  });
});

test("the owner renames an analysis, changes its settings and deletes it (AC-2.5)", async () => {
  await withApi(async (request, models) => {
    const { ready } = await addData(models);
    const ana = await tokenFor(request, "ana@example.test");
    const { id } = (await save(request, ana, newAnalysis(ready, "Draft chart"))).body.data;
    const path = `/api/analyses/${id}`;

    const renamed = await call(request, "PATCH", path, ana, { name: " Spring sales " });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.data.name, "Spring sales");
    assert.deepEqual(renamed.body.data.config, CONFIG);

    const line = { ...CONFIG, chartType: "line", currency: "EUR", filters: { categoryId: "2" } };
    const changed = await call(request, "PATCH", path, ana, { config: line });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.name, "Spring sales");
    assert.deepEqual(changed.body.data.config, line);
    assert.deepEqual((await call(request, "GET", path, ana)).body.data, changed.body.data);

    assert.equal((await call(request, "DELETE", path, ana)).status, 204);
    assert.equal((await call(request, "GET", path, ana)).status, 404);
    assert.equal((await call(request, "DELETE", path, ana)).status, 404);
    assert.equal(await models.SavedAnalysis.count(), 0);
  });
});

test("another user's analysis is not found for reading, changing and deleting (INV-4, AC-2.6)", async () => {
  await withApi(async (request, models) => {
    const { ready } = await addData(models);
    const ana = await tokenFor(request, "ana@example.test");
    const mihai = await tokenFor(request, "mihai@example.test");
    const admin = await tokenFor(request, "admin@example.test");
    const mine = (await save(request, mihai, newAnalysis(ready, "Mihai's chart"))).body.data;
    const missing = await call(request, "GET", "/api/analyses/999999", ana);
    assert.deepEqual(missing.body, { error: { code: "not_found", message: "Analysis not found" } });

    for (const token of [ana, admin]) {
      const path = `/api/analyses/${mine.id}`;
      for (const [method, json] of [["GET"], ["PATCH", { name: "Taken" }], ["DELETE"]]) {
        const answer = await call(request, method, path, token, json);
        assert.equal(answer.status, 404, method);
        assert.deepEqual(answer.body, missing.body, method);
      }
      assert.deepEqual((await call(request, "GET", "/api/analyses", token)).body.meta.total, 0);
    }

    assert.deepEqual((await call(request, "GET", `/api/analyses/${mine.id}`, mihai)).body.data, mine);
  });
});

test("names are not empty and are unique for each user (AC-2.4)", async () => {
  await withApi(async (request, models) => {
    const { ready } = await addData(models);
    const ana = await tokenFor(request, "ana@example.test");
    const mihai = await tokenFor(request, "mihai@example.test");
    const nameError = "name must be a non-empty text of at most 100 characters";

    for (const name of ["", "   ", "x".repeat(101), 42, undefined]) {
      const refused = await save(request, ana, newAnalysis(ready, name));
      assert.equal(refused.status, 400, String(name));
      assert.deepEqual(refused.body.error, { code: "validation_failed", message: nameError });
    }

    const first = (await save(request, ana, newAnalysis(ready, "Monthly"))).body.data;
    const second = (await save(request, ana, newAnalysis(ready, "Weekly"))).body.data;
    const duplicate = await save(request, ana, newAnalysis(ready, " Monthly "));
    assert.equal(duplicate.status, 409);
    assert.deepEqual(duplicate.body.error, {
      code: "duplicate_name", message: "You already have an analysis with this name",
    });
    assert.equal((await save(request, mihai, newAnalysis(ready, "Monthly"))).status, 201);

    const rename = await call(request, "PATCH", `/api/analyses/${second.id}`, ana, { name: "Monthly" });
    assert.equal(rename.status, 409);
    assert.equal((await call(request, "PATCH", `/api/analyses/${first.id}`, ana, { name: "Monthly" })).status, 200);
    const emptyRename = await call(request, "PATCH", `/api/analyses/${first.id}`, ana, { name: " " });
    assert.equal(emptyRename.status, 400);
    assert.equal((await call(request, "GET", `/api/analyses/${second.id}`, ana)).body.data.name, "Weekly");
  });
});

test("an analysis is saved only for a dataset the user can open (INV-3)", async () => {
  await withApi(async (request, models) => {
    const { ready, draft } = await addData(models);
    const ana = await tokenFor(request, "ana@example.test");
    const admin = await tokenFor(request, "admin@example.test");

    for (const datasetId of [String(draft.id), "999999"]) {
      const refused = await save(request, ana, { ...newAnalysis(ready, "Hidden"), datasetId });
      assert.equal(refused.status, 400, datasetId);
      assert.equal(refused.body.error.message, "datasetId must be a dataset that you can open");
    }
    assert.equal((await save(request, admin, newAnalysis(draft, "Before import"))).status, 201);
    assert.equal(await models.SavedAnalysis.count(), 1);
  });
});

test("invalid settings, fields and parameters are refused with a message that names them", async () => {
  await withApi(async (request, models) => {
    const { ready } = await addData(models);
    const ana = await tokenFor(request, "ana@example.test");
    const { id } = (await save(request, ana, newAnalysis(ready, "Kept"))).body.data;
    const valid = newAnalysis(ready, "New");
    const withConfig = (changes) => ({ ...valid, config: { ...CONFIG, ...changes } });
    const withFilters = (filters) => withConfig({ filters });
    const withoutChartType = { ...CONFIG };
    delete withoutChartType.chartType;

    const cases = [
      ["POST", [], "Send a JSON object"],
      ["POST", { ...valid, owner: "1" }, "Unknown field: owner"],
      ["POST", { ...valid, datasetId: ready.id }, 'datasetId must be the id of a dataset, as a text such as "1"'],
      ["POST", { ...valid, config: undefined }, "config must be a JSON object"],
      ["POST", { ...valid, config: withoutChartType }, "config.chartType is required"],
      ["POST", withConfig({ colour: "red" }), "Unknown field: config.colour"],
      ["POST", withConfig({ filters: [] }), "config.filters must be a JSON object"],
      ["POST", withFilters({ page: "2" }), "Unknown field: config.filters.page"],
      ["POST", withFilters({ categoryId: 2 }), "config.filters.categoryId must be a text"],
      ["POST", withFilters({ from: "2025-02-30" }), "config.filters.from must be a date in the form YYYY-MM-DD"],
      ["POST", withFilters({ from: "2025-03-01", to: "2025-01-01" }), "config.filters.from must not be after config.filters.to"],
      ["POST", withConfig({ indicator: "max" }), "config.indicator must be one of: sum, avg, count"],
      ["POST", withConfig({ groupBy: "day" }), "config.groupBy must be one of: month, category, city, product"],
      ["POST", withConfig({ chartType: "pie" }), "config.chartType must be one of: bar, line"],
      ["POST", withConfig({ currency: "USD" }), "config.currency must be one of: RON, EUR"],
      ["PATCH", {}, "Send name, config or both"],
      ["PATCH", { datasetId: "1" }, "Unknown field: datasetId"],
      ["PATCH", { config: { ...CONFIG, currency: "eur" } }, "config.currency must be one of: RON, EUR"],
    ];
    for (const [method, json, message] of cases) {
      const path = method === "POST" ? "/api/analyses" : `/api/analyses/${id}`;
      const { status, body } = await call(request, method, path, ana, json);
      assert.equal(status, 400, message);
      assert.deepEqual(body.error, { code: "validation_failed", message });
    }

    for (const [path, message] of [
      ["/api/analyses?limit=101", "limit must be a whole number from 1 to 100"],
      ["/api/analyses?page=2", "Unknown parameter: page"],
      [`/api/analyses/${id}?full=1`, "Unknown parameter: full"],
    ]) {
      const { status, body } = await call(request, "GET", path, ana);
      assert.equal(status, 400, path);
      assert.equal(body.error.message, message, path);
    }
    for (const badId of ["abc", "0", "01", "9999999999", "99999999999"]) {
      assert.equal((await call(request, "GET", `/api/analyses/${badId}`, ana)).status, 404, badId);
      assert.equal((await call(request, "DELETE", `/api/analyses/${badId}`, ana)).status, 404, badId);
    }

    assert.equal(await models.SavedAnalysis.count(), 1);
    assert.equal((await call(request, "GET", `/api/analyses/${id}`, ana)).body.data.config.currency, "RON");
  });
});
