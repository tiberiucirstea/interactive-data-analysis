import test from "node:test";
import assert from "node:assert/strict";
import { toCsv } from "../csv.js";
import { hashPassword } from "../security/passwords.js";
import { withApi } from "./helpers.js";

const PASSWORD = "correct horse";
const secret = await hashPassword(PASSWORD);

// Eight sales that can be added up by hand, plus one in another dataset that must never count.
//   January:  Novel Iași 30, Novel București 60, Tent București 400         → sum 490, 3 sales
//   February: Atlas Iași 150, Tent Cluj-Napoca 800, Novel Cluj-Napoca 30    → sum 980, 3 sales
//   March:    Atlas București 50, Tent Iași 400                             → sum 450, 2 sales
async function addData(models) {
  await models.User.bulkCreate([
    { email: "ana@example.test", displayName: "Ana", role: "analyst", ...secret },
    { email: "admin@example.test", displayName: "Admin", role: "admin", ...secret },
  ]);
  const [books, sport] = await models.Category.bulkCreate([{ name: "Books" }, { name: "Sport" }]);
  const [novel, atlas, tent] = await models.Product.bulkCreate([
    { name: "Novel", categoryId: books.id, unitPrice: 30 },
    { name: "Atlas", categoryId: books.id, unitPrice: 50 },
    { name: "Tent", categoryId: sport.id, unitPrice: 400 },
  ]);
  const [ready, draft, other] = await models.Dataset.bulkCreate([
    { name: "Ready", status: "ready" },
    { name: "Draft", status: "draft" },
    { name: "Other", status: "ready" },
  ]);
  const sale = (datasetId, soldAt, product, city, quantity) => ({
    datasetId, soldAt, productId: product.id, city, quantity, amount: Number(product.unitPrice) * quantity,
  });
  await models.Sale.bulkCreate([
    sale(ready.id, "2025-01-05", novel, "Iași", 1),
    sale(ready.id, "2025-01-20", novel, "București", 2),
    sale(ready.id, "2025-01-31", tent, "București", 1),
    sale(ready.id, "2025-02-01", atlas, "Iași", 3),
    sale(ready.id, "2025-02-14", tent, "Cluj-Napoca", 2),
    sale(ready.id, "2025-02-28", novel, "Cluj-Napoca", 1),
    sale(ready.id, "2025-03-10", atlas, "București", 1),
    sale(ready.id, "2025-03-15", tent, "Iași", 1),
    sale(other.id, "2025-01-10", novel, "Oradea", 1),
  ]);
  return { ready, draft, books, sport, novel, atlas, tent };
}

async function tokenFor(request, email) {
  const response = await request("/api/tokens", { method: "POST", json: { email, password: PASSWORD } });
  return (await response.json()).data.token;
}

async function aggregates(request, dataset, query, token) {
  const response = await request(`/api/datasets/${dataset.id}/aggregates?${query}`, { token });
  return { status: response.status, body: await response.json() };
}

const group = (key, label, value) => ({ key: String(key), label, value });

test("aggregates need a logged-in user and a dataset the caller may see", async () => {
  await withApi(async (request, models) => {
    const { ready, draft } = await addData(models);
    assert.equal((await request(`/api/datasets/${ready.id}/aggregates`)).status, 401);
    const ana = await tokenFor(request, "ana@example.test");
    assert.equal((await aggregates(request, draft, "", ana)).status, 404);
    const admin = await tokenFor(request, "admin@example.test");
    assert.deepEqual(await aggregates(request, draft, "", admin), {
      status: 200, body: { data: [], meta: { indicator: "sum", groupBy: "month" } },
    });
  });
});

test("by default the total amount is grouped by month, in date order", async () => {
  await withApi(async (request, models) => {
    const { ready } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    assert.deepEqual(await aggregates(request, ready, "", token), {
      status: 200,
      body: {
        data: [group("2025-01", "2025-01", 490), group("2025-02", "2025-02", 980), group("2025-03", "2025-03", 450)],
        meta: { indicator: "sum", groupBy: "month" },
      },
    });
  });
});

test("total, average and count are correct for every grouping (AC-2.1)", async () => {
  await withApi(async (request, models) => {
    const { ready, books, sport, novel, atlas, tent } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    const cases = [
      ["indicator=count&groupBy=month", [group("2025-01", "2025-01", 3), group("2025-02", "2025-02", 3), group("2025-03", "2025-03", 2)]],
      ["indicator=avg&groupBy=month", [group("2025-01", "2025-01", 163.33), group("2025-02", "2025-02", 326.67), group("2025-03", "2025-03", 225)]],
      ["indicator=sum&groupBy=category", [group(books.id, "Books", 320), group(sport.id, "Sport", 1600)]],
      ["indicator=sum&groupBy=city", [group("București", "București", 510), group("Cluj-Napoca", "Cluj-Napoca", 830), group("Iași", "Iași", 580)]],
      ["indicator=sum&groupBy=product", [group(atlas.id, "Atlas", 200), group(novel.id, "Novel", 120), group(tent.id, "Tent", 1600)]],
      ["indicator=count&groupBy=product", [group(atlas.id, "Atlas", 2), group(novel.id, "Novel", 3), group(tent.id, "Tent", 3)]],
    ];
    for (const [query, expected] of cases) {
      const { status, body } = await aggregates(request, ready, query, token);
      assert.equal(status, 200, query);
      assert.deepEqual(body.data, expected, query);
    }
  });
});

test("aggregates use only the sales that match the active filters (AC-2.2)", async () => {
  await withApi(async (request, models) => {
    const { ready, books, sport, novel } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    const cases = [
      [`categoryId=${books.id}&from=2025-02-01&groupBy=city`,
        [group("București", "București", 50), group("Cluj-Napoca", "Cluj-Napoca", 30), group("Iași", "Iași", 150)]],
      ["city=București&indicator=count", [group("2025-01", "2025-01", 2), group("2025-03", "2025-03", 1)]],
      ["to=2025-01-31&indicator=avg&groupBy=category", [group(books.id, "Books", 45), group(sport.id, "Sport", 400)]],
      [`productId=${novel.id}&groupBy=month`, [group("2025-01", "2025-01", 90), group("2025-02", "2025-02", 30)]],
      [`categoryId=${sport.id}&city=Oradea`, []],
    ];
    for (const [query, expected] of cases) {
      assert.deepEqual((await aggregates(request, ready, query, token)).body.data, expected, query);
    }
  });
});

test("the CSV export downloads the same values as the JSON response (AC-3.1)", async () => {
  await withApi(async (request, models) => {
    const { ready } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    const response = await request(`/api/datasets/${ready.id}/aggregates?groupBy=city&format=csv`, { token });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/csv; charset=utf-8");
    assert.equal(response.headers.get("content-disposition"), `attachment; filename="dataset-${ready.id}-sum-by-city.csv"`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.equal(new TextDecoder().decode(bytes), "city,sum\r\nBucurești,510\r\nCluj-Napoca,830\r\nIași,580\r\n");

    for (const query of ["indicator=avg&groupBy=month", "indicator=count&groupBy=product", "groupBy=category&from=2025-02-01"]) {
      const json = (await aggregates(request, ready, query, token)).body.data;
      const csv = await (await request(`/api/datasets/${ready.id}/aggregates?${query}&format=csv`, { token })).text();
      const rows = csv.trimEnd().split("\r\n").slice(1).map((line) => line.split(","));
      assert.deepEqual(rows, json.map((g) => [g.label, String(g.value)]), query);
    }
  });
});

test("CSV fields with commas, quotes or a formula at the start are written safely", () => {
  assert.equal(
    toCsv([["name", "value"], ["Desk, large", 10], ['Say "hi"', 2.5], ["=SUM(A1:A2)", 1], ["-5", -5]]),
    'name,value\r\n"Desk, large",10\r\n"Say ""hi""",2.5\r\n\'=SUM(A1:A2),1\r\n\'-5,-5\r\n',
  );
});

test("invalid aggregate parameters return 400", async () => {
  await withApi(async (request, models) => {
    const { ready } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    for (const query of [
      "indicator=max", "groupBy=day", "format=xml", "indicator=", "sort=amount", "limit=10",
      "from=2025-02-30", "groupBy=city&groupBy=month", "from=2025-03-01&to=2025-01-01",
    ]) {
      const { status, body } = await aggregates(request, ready, query, token);
      assert.equal(status, 400, query);
      assert.equal(body.error.code, "validation_failed", query);
    }
  });
});
