import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withApi } from "./helpers.js";

const PAGE = "<!doctype html><title>Interactive Data Analysis</title><div id=\"root\"></div>";

// A small stand-in for client/dist/, the folder written by npm run build.
async function withBuiltPage(run) {
  const clientDir = await mkdtemp(join(tmpdir(), "client-dist-"));
  try {
    await mkdir(join(clientDir, "assets"));
    await writeFile(join(clientDir, "index.html"), PAGE);
    await writeFile(join(clientDir, "assets", "index-abc123.js"), "console.log('page');");
    await withApi(run, { clientDir });
  } finally {
    await rm(clientDir, { recursive: true, force: true });
  }
}

test("with a build, the page and its own addresses get index.html; files and the API work as before", async () => {
  await withBuiltPage(async (request) => {
    for (const path of ["/", "/login", "/datasets/1", "/datasets/1?city=Ia%C8%99i&page=2"]) {
      const response = await request(path);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get("content-type"), /^text\/html/, path);
      assert.equal(await response.text(), PAGE, path);
    }

    const script = await request("/assets/index-abc123.js");
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type"), /javascript/);
    assert.equal(await script.text(), "console.log('page');");

    // A missing file is not replaced by the page, so the browser sees a clear error.
    assert.equal((await request("/assets/old.js")).status, 404);

    const unknownApi = await request("/api/does-not-exist");
    assert.equal(unknownApi.status, 404);
    assert.deepEqual(await unknownApi.json(), { error: { code: "not_found", message: "Resource not found" } });

    const health = await request("/health");
    assert.deepEqual(await health.json(), { status: "ok" });
  });
});

test("without a build, the server starts and serves only the API", async () => {
  const clientDir = join(tmpdir(), "no-build-here");
  await withApi(async (request) => {
    assert.equal((await request("/")).status, 404);
    assert.equal((await request("/datasets/1")).status, 404);
    assert.deepEqual(await (await request("/health")).json(), { status: "ok" });
  }, { clientDir });
});
