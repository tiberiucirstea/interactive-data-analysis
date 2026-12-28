import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword } from "../security/passwords.js";
import { withApi } from "./helpers.js";

const PASSWORD = "correct horse";
const secret = await hashPassword(PASSWORD);
const FIRST_DAY = Date.UTC(2025, 0, 1);
const day = (index) => new Date(FIRST_DAY + index * 86_400_000).toISOString().slice(0, 10);

// 60 sales in the ready dataset, with many equal dates, quantities and amounts,
// plus sales in a second dataset that must never show up.
async function addData(models) {
  const { User, Category, Product, Dataset, Sale } = models;
  await User.bulkCreate([
    { email: "ana@example.test", displayName: "Ana", role: "analyst", ...secret },
    { email: "admin@example.test", displayName: "Admin", role: "admin", ...secret },
  ]);
  const [books, sport, home] = await Category.bulkCreate([{ name: "Books" }, { name: "Sport" }, { name: "Home" }]);
  const products = await Product.bulkCreate([
    { name: "Novel", categoryId: books.id, unitPrice: 30 },
    { name: "Atlas", categoryId: books.id, unitPrice: 50 },
    { name: "Tent", categoryId: sport.id, unitPrice: 400 },
    { name: "Mug", categoryId: home.id, unitPrice: 10 },
  ]);
  const [ready, draft, other] = await Dataset.bulkCreate([
    { name: "Ready", status: "ready" },
    { name: "Draft", status: "draft" },
    { name: "Other", status: "ready" },
  ]);
  const cities = ["Iași", "București", "Cluj-Napoca"];
  const rows = [];
  for (let i = 0; i < 60; i += 1) {
    const product = products[i % 3];
    const quantity = 1 + (i % 4);
    rows.push({
      datasetId: ready.id,
      productId: product.id,
      city: cities[Math.floor(i / 3) % 3],
      soldAt: day((i * 7) % 40),
      quantity,
      amount: Number(product.unitPrice) * quantity,
    });
  }
  for (let i = 0; i < 5; i += 1) {
    rows.push({ datasetId: other.id, productId: products[3].id, city: "Oradea", soldAt: day(i), quantity: 1, amount: 10 });
  }
  await Sale.bulkCreate(rows);

  const names = new Map(products.map((p) => [p.id, p.name]));
  const categoryOf = new Map(products.map((p) => [p.id, p.categoryId]));
  const categoryNames = new Map([[books.id, "Books"], [sport.id, "Sport"], [home.id, "Home"]]);
  const sales = (await Sale.findAll({ where: { datasetId: ready.id }, raw: true })).map((row) => ({
    ...row,
    categoryId: categoryOf.get(row.productId),
    product: names.get(row.productId),
    category: categoryNames.get(categoryOf.get(row.productId)),
  }));
  return { ready, draft, other, books, sport, products, sales };
}

// What the API should return, computed in JavaScript from the same rows.
function expected(sales, { from, to, categoryId, productId, city, sort = "soldAt", order = "desc" } = {}) {
  const sign = order === "asc" ? 1 : -1;
  return sales
    .filter((s) => (from === undefined || s.soldAt >= from) && (to === undefined || s.soldAt <= to)
      && (categoryId === undefined || s.categoryId === categoryId)
      && (productId === undefined || s.productId === productId)
      && (city === undefined || s.city === city))
    .sort((a, b) => sign * ((a[sort] > b[sort]) - (a[sort] < b[sort]) || a.id - b.id))
    .map((s) => ({
      id: String(s.id), soldAt: s.soldAt, product: s.product, category: s.category,
      city: s.city, quantity: s.quantity, amount: s.amount,
    }));
}

async function tokenFor(request, email) {
  const response = await request("/api/tokens", { method: "POST", json: { email, password: PASSWORD } });
  return (await response.json()).data.token;
}

async function get(request, path, token) {
  const response = await request(path, { token });
  return { status: response.status, body: await response.json() };
}

test("sales, facets and series need a logged-in user", async () => {
  await withApi(async (request, models) => {
    const { ready } = await addData(models);
    for (const part of ["sales", "facets", "series"]) {
      const response = await request(`/api/datasets/${ready.id}/${part}`);
      assert.equal(response.status, 401, part);
      assert.equal(response.headers.get("www-authenticate"), "Bearer");
      assert.equal((await response.json()).error.code, "authentication_required");
    }
  });
});

test("analysts reach only ready datasets, admins reach every dataset", async () => {
  await withApi(async (request, models) => {
    const { ready, draft } = await addData(models);
    const ana = await tokenFor(request, "ana@example.test");
    const admin = await tokenFor(request, "admin@example.test");

    for (const part of ["sales", "facets", "series"]) {
      for (const id of [draft.id, 999, "abc", "0", "99999999999"]) {
        const { status, body } = await get(request, `/api/datasets/${id}/${part}`, ana);
        assert.equal(status, 404, `${part} ${id}`);
        assert.deepEqual(body, { error: { code: "not_found", message: "Dataset not found" } });
      }
      assert.equal((await get(request, `/api/datasets/${ready.id}/${part}`, ana)).status, 200, part);
    }

    assert.deepEqual(await get(request, `/api/datasets/${draft.id}/sales`, admin), {
      status: 200, body: { data: [], meta: { total: 0, offset: 0, limit: 25 } },
    });
    assert.deepEqual((await get(request, `/api/datasets/${draft.id}/facets`, admin)).body, {
      data: { categories: [], products: [], cities: [], dateRange: null },
    });
    assert.deepEqual((await get(request, `/api/datasets/${draft.id}/series`, admin)).body, {
      data: { soldAt: [], productId: [], city: [], amount: [] }, meta: { count: 0 },
    });
  });
});

test("the first page has 25 sales, newest first, in the agreed shape", async () => {
  await withApi(async (request, models) => {
    const { ready, sales } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    const { status, body } = await get(request, `/api/datasets/${ready.id}/sales`, token);
    assert.equal(status, 200);
    assert.deepEqual(body.meta, { total: 60, offset: 0, limit: 25 });
    assert.deepEqual(body.data, expected(sales).slice(0, 25));
    assert.deepEqual(Object.keys(body.data[0]), ["id", "soldAt", "product", "category", "city", "quantity", "amount"]);
  });
});

test("each filter, and several together, return only the matching sales", async () => {
  await withApi(async (request, models) => {
    const { ready, books, sport, products, sales } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    const cases = [
      { from: day(10) },
      { to: day(5) },
      { from: day(3), to: day(3) },
      { categoryId: books.id },
      { productId: products[2].id },
      { city: "București" },
      { categoryId: books.id, city: "Iași", from: day(5), to: day(30) },
      { categoryId: sport.id, productId: products[0].id },
      { city: "Oradea" },
    ];
    for (const filters of cases) {
      const query = new URLSearchParams({ ...filters, limit: "100" });
      const { status, body } = await get(request, `/api/datasets/${ready.id}/sales?${query}`, token);
      const want = expected(sales, filters);
      assert.equal(status, 200, query.toString());
      assert.equal(body.meta.total, want.length, query.toString());
      assert.deepEqual(body.data, want, query.toString());
    }
  });
});

test("sorting by date, amount and quantity works in both directions", async () => {
  await withApi(async (request, models) => {
    const { ready, sales } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    for (const sort of ["soldAt", "amount", "quantity"]) {
      for (const order of ["asc", "desc"]) {
        const path = `/api/datasets/${ready.id}/sales?sort=${sort}&order=${order}&limit=100`;
        const { body } = await get(request, path, token);
        assert.deepEqual(body.data, expected(sales, { sort, order }), `${sort} ${order}`);
      }
    }
  });
});

test("walking through all pages returns every matching sale exactly once (INV-2)", async () => {
  await withApi(async (request, models) => {
    const { ready, books, sales } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    const filters = `categoryId=${books.id}&sort=quantity&order=asc&limit=7`;
    const seen = [];
    for (let offset = 0; ; offset += 7) {
      const { body } = await get(request, `/api/datasets/${ready.id}/sales?${filters}&offset=${offset}`, token);
      assert.deepEqual(body.meta, { total: 40, offset, limit: 7 });
      if (body.data.length === 0) break;
      seen.push(...body.data.map((sale) => sale.id));
    }
    assert.equal(new Set(seen).size, seen.length);
    assert.deepEqual(seen, expected(sales, { categoryId: books.id, sort: "quantity", order: "asc" }).map((s) => s.id));

    const past = await get(request, `/api/datasets/${ready.id}/sales?offset=500`, token);
    assert.deepEqual(past, { status: 200, body: { data: [], meta: { total: 60, offset: 500, limit: 25 } } });
  });
});

test("invalid parameters return 400 with the error envelope", async () => {
  await withApi(async (request, models) => {
    const { ready } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    const queries = [
      "sales?sort=city", "sales?sort=id", "sales?order=up", "sales?limit=0", "sales?limit=101",
      "sales?limit=ten", "sales?offset=-1", "sales?offset=1.5", "sales?from=2025-02-30",
      "sales?from=25-01-01", "sales?to=2025-13-01", "sales?from=2025-02-01&to=2025-01-01",
      "sales?categoryId=0", "sales?productId=abc", "sales?city=", "sales?city=%20",
      "sales?foo=1", "sales?limit=10&limit=20", "sales?city[x]=Iași", "facets?city=Iași", "series?limit=5",
    ];
    for (const query of queries) {
      const { status, body } = await get(request, `/api/datasets/${ready.id}/${query}`, token);
      assert.equal(status, 400, query);
      assert.equal(body.error.code, "validation_failed", query);
      assert.equal(typeof body.error.message, "string", query);
    }
  });
});

test("facets list only the categories, products, cities and dates found in the dataset", async () => {
  await withApi(async (request, models) => {
    const { ready, books, sport, products, sales } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    const dates = sales.map((s) => s.soldAt).sort();
    const { body } = await get(request, `/api/datasets/${ready.id}/facets`, token);
    assert.deepEqual(body, {
      data: {
        categories: [{ id: String(books.id), name: "Books" }, { id: String(sport.id), name: "Sport" }],
        products: [products[1], products[0], products[2]].map((p) => ({
          id: String(p.id), name: p.name, categoryId: String(p.categoryId),
        })),
        cities: ["București", "Cluj-Napoca", "Iași"],
        dateRange: { from: dates[0], to: dates.at(-1) },
      },
    });
  });
});

test("series returns every sale of the dataset as four parallel arrays", async () => {
  await withApi(async (request, models) => {
    const { ready, sales } = await addData(models);
    const token = await tokenFor(request, "ana@example.test");
    const ordered = [...sales].sort((a, b) => (a.soldAt > b.soldAt) - (a.soldAt < b.soldAt) || a.id - b.id);
    const { status, body } = await get(request, `/api/datasets/${ready.id}/series`, token);
    assert.equal(status, 200);
    assert.deepEqual(body, {
      data: {
        soldAt: ordered.map((s) => s.soldAt),
        productId: ordered.map((s) => s.productId),
        city: ordered.map((s) => s.city),
        amount: ordered.map((s) => s.amount),
      },
      meta: { count: 60 },
    });
  });
});
