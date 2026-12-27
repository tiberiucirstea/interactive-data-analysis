import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createApp } from "../app.js";
import { listen } from "../server.js";

async function withApi(run) {
  const app = await createApp();
  const server = createServer(app);
  try {
    const base = await listen(server);
    await run((path, options = {}) =>
      fetch(`${base}${path}`, { ...options, signal: AbortSignal.timeout(2000) }));
  } finally {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    try {
      await closed;
    } finally {
      await app.locals.closeDatabase();
    }
  }
}

test("GET /health reports that the API and the database are up", async () => {
  await withApi(async (request) => {
    const response = await request("/health");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  });
});

test("unknown API routes return a 404 error envelope", async () => {
  await withApi(async (request) => {
    const response = await request("/api/does-not-exist");
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      error: { code: "not_found", message: "Resource not found" },
    });
  });
});

test("malformed JSON returns a 400 error envelope", async () => {
  await withApi(async (request) => {
    const response = await request("/api/anything", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{ not json",
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: { code: "invalid_json", message: "Request body is not valid JSON" },
    });
  });
});
