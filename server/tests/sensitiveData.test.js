import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { hashPassword } from "../security/passwords.js";
import { withApi } from "./helpers.js";

const PASSWORD = "correct horse";
const secret = await hashPassword(PASSWORD);
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

test("no response contains a password hash, a salt or a token hash (security)", async () => {
  await withApi(async (request, models) => {
    await models.User.bulkCreate([
      { email: "ana@example.test", displayName: "Ana", role: "analyst", ...secret },
      { email: "admin@example.test", displayName: "Admin", role: "admin", ...secret },
    ]);
    const [category] = await models.Category.bulkCreate([{ name: "Books" }]);
    const [product] = await models.Product.bulkCreate([{ name: "Novel", categoryId: category.id, unitPrice: 30 }]);
    const [ready, draft] = await models.Dataset.bulkCreate([
      { name: "Sales 2025", status: "ready" },
      { name: "Sales 2026", status: "draft" },
    ]);
    await models.Sale.create({
      datasetId: ready.id, productId: product.id, city: "Iași", soldAt: "2025-01-05", quantity: 1, amount: 30,
    });

    const texts = [];
    const tokens = [];
    // Keeps the status, the headers and the body of every answer.
    const send = async (path, options = {}) => {
      const response = await request(path, options);
      const body = await response.text();
      texts.push(`${response.status} ${[...response.headers].join(" ")} ${body}`);
      return body;
    };
    for (const email of ["ana@example.test", "admin@example.test"]) {
      const body = await send("/api/tokens", { method: "POST", json: { email, password: PASSWORD } });
      tokens.push(JSON.parse(body).data.token);
    }
    const [ana, admin] = tokens;
    await send("/api/tokens", { method: "POST", json: { email: "ana@example.test", password: "wrong" } });

    const config = { filters: {}, indicator: "sum", groupBy: "month", chartType: "bar", currency: "RON" };
    await send("/api/analyses", { method: "POST", token: ana, json: { name: "Mine", datasetId: String(ready.id), config } });
    for (const token of [ana, admin, undefined, "not-a-token"]) {
      for (const path of [
        "/api/me", "/api/datasets", `/api/datasets/${ready.id}`, `/api/datasets/${draft.id}`,
        `/api/datasets/${ready.id}/sales`, `/api/datasets/${ready.id}/facets`, `/api/datasets/${ready.id}/series`,
        `/api/datasets/${ready.id}/aggregates`, `/api/datasets/${ready.id}/aggregates?format=csv`,
        "/api/analyses", "/api/analyses/1", "/api/datasets?limit=0", "/api/nothing-here",
      ]) {
        await send(path, { token });
      }
    }
    await send("/api/datasets", { method: "POST", token: ana, json: { name: "Not allowed" } });
    await send("/api/datasets", { method: "POST", token: admin, json: { name: "New" } });
    await send(`/api/datasets/${ready.id}/transitions`, { method: "POST", token: admin, json: { action: "archive" } });
    await send("/api/tokens/current", { method: "DELETE", token: ana });

    const hidden = [
      secret.passwordHash, secret.passwordSalt, ...tokens.map(sha256), "passwordHash", "passwordSalt", "tokenHash",
    ];
    assert.ok(texts.length > 50);
    for (const text of texts) {
      for (const value of hidden) assert.equal(text.includes(value), false, `${value} in ${text.slice(0, 80)}`);
    }
  });
});
