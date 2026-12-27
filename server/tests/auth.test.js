import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { requireRole } from "../auth.js";
import { hashPassword } from "../security/passwords.js";
import { withApi } from "./helpers.js";

const PASSWORD = "correct horse";
const START = Date.parse("2026-01-01T10:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const secret = await hashPassword(PASSWORD);
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function addUsers(models) {
  return models.User.bulkCreate([
    { email: "ana@example.test", displayName: "Ana", role: "analyst", ...secret },
    { email: "admin@example.test", displayName: "Admin", role: "admin", ...secret },
    { email: "off@example.test", displayName: "Off", role: "analyst", enabled: false, ...secret },
  ]);
}

const logIn = (request, email = "ana@example.test", password = PASSWORD) =>
  request("/api/tokens", { method: "POST", json: { email, password } });

async function tokenFor(request, email) {
  const response = await logIn(request, email);
  return (await response.json()).data.token;
}

test("a correct login returns a Bearer token that expires after one hour", async () => {
  await withApi(async (request, models) => {
    await addUsers(models);
    const response = await logIn(request, " Ana@Example.test ");
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const { data } = await response.json();
    assert.match(data.token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(data.tokenType, "Bearer");
    assert.equal(data.expiresAt, "2026-01-01T11:00:00.000Z");

    const stored = await models.AuthToken.findAll();
    assert.equal(stored.length, 1);
    assert.equal(stored[0].tokenHash, sha256(data.token));
  }, { now: () => START });
});

test("a wrong password, an unknown email and a disabled account get the same 401", async () => {
  await withApi(async (request, models) => {
    await addUsers(models);
    const expected = { error: { code: "invalid_credentials", message: "Wrong email or password" } };
    for (const [email, password] of [
      ["ana@example.test", "wrong horse"],
      ["nobody@example.test", PASSWORD],
      ["off@example.test", PASSWORD],
    ]) {
      const response = await logIn(request, email, password);
      assert.equal(response.status, 401, email);
      assert.deepEqual(await response.json(), expected);
    }
    assert.equal(await models.AuthToken.count(), 0);
  });
});

test("an invalid login body returns 400 without checking any password", async () => {
  await withApi(async (request) => {
    for (const json of [
      {},
      { email: "ana@example.test" },
      { email: 42, password: PASSWORD },
      { email: "ana@example.test", password: "x".repeat(513) },
      ["ana@example.test", PASSWORD],
    ]) {
      const response = await request("/api/tokens", { method: "POST", json });
      assert.equal(response.status, 400, JSON.stringify(json).slice(0, 40));
      assert.equal((await response.json()).error.code, "validation_failed");
    }
    assert.equal((await request("/api/tokens", { method: "POST" })).status, 400);
  });
});

test("/api/me needs a valid Bearer token and returns only public fields", async () => {
  await withApi(async (request, models) => {
    const [ana] = await addUsers(models);
    for (const headers of [
      {},
      { authorization: "Bearer not-a-token" },
      { authorization: `Bearer ${"a".repeat(43)}` },
      { authorization: "Basic YW5hOmNvcnJlY3QgaG9yc2U=" },
    ]) {
      const response = await request("/api/me", { headers });
      assert.equal(response.status, 401);
      assert.equal(response.headers.get("www-authenticate"), "Bearer");
      assert.equal((await response.json()).error.code, "authentication_required");
    }

    const token = await tokenFor(request, "ana@example.test");
    const response = await request("/api/me", { token });
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.deepEqual(JSON.parse(text), {
      data: { id: String(ana.id), email: "ana@example.test", displayName: "Ana", role: "analyst" },
    });
    for (const hidden of [secret.passwordHash, secret.passwordSalt, sha256(token), "password"]) {
      assert.equal(text.includes(hidden), false, hidden);
    }
  });
});

test("a token stops working when it expires", async () => {
  let time = START;
  await withApi(async (request, models) => {
    await addUsers(models);
    const token = await tokenFor(request, "ana@example.test");
    time = START + HOUR - 1;
    assert.equal((await request("/api/me", { token })).status, 200);
    time = START + HOUR;
    assert.equal((await request("/api/me", { token })).status, 401);
  }, { now: () => time });
});

test("logging out revokes only the token that was sent", async () => {
  await withApi(async (request, models) => {
    await addUsers(models);
    const first = await tokenFor(request, "ana@example.test");
    const second = await tokenFor(request, "ana@example.test");

    const response = await request("/api/tokens/current", { method: "DELETE", token: first });
    assert.equal(response.status, 204);
    assert.equal((await request("/api/me", { token: first })).status, 401);
    assert.equal((await request("/api/me", { token: second })).status, 200);
    assert.equal(
      (await request("/api/tokens/current", { method: "DELETE", token: first })).status,
      401,
    );
  });
});

test("role and account changes apply from the next request", async () => {
  await withApi(async (request, models) => {
    const [ana] = await addUsers(models);
    const token = await tokenFor(request, "ana@example.test");

    await ana.update({ role: "admin" });
    assert.equal((await (await request("/api/me", { token })).json()).data.role, "admin");

    await ana.update({ enabled: false });
    assert.equal((await request("/api/me", { token })).status, 401);
  });
});

test("requireRole lets allowed roles through and refuses the others", () => {
  const run = (principal) => {
    const res = {
      headers: {},
      set(name, value) { this.headers[name] = value; return this; },
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    let passed = false;
    requireRole("admin")({ principal }, res, () => { passed = true; });
    return { passed, res };
  };

  assert.equal(run({ id: 1, role: "admin" }).passed, true);

  const analyst = run({ id: 2, role: "analyst" });
  assert.equal(analyst.passed, false);
  assert.equal(analyst.res.statusCode, 403);
  assert.equal(analyst.res.body.error.code, "forbidden");

  const guest = run(undefined);
  assert.equal(guest.passed, false);
  assert.equal(guest.res.statusCode, 401);
  assert.equal(guest.res.headers["WWW-Authenticate"], "Bearer");
});
