import { afterEach, expect, test, vi } from "vitest";
import { request } from "./request.js";

afterEach(() => vi.unstubAllGlobals());

const answerWith = (response) => {
  const fetch = vi.fn(async () => response);
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

test("sends the token and the JSON body", async () => {
  const fetch = answerWith(Response.json({ data: 1 }));
  expect(await request("/api/x", { method: "POST", body: { a: 1 }, token: "abc" })).toEqual({ data: 1 });
  expect(fetch).toHaveBeenCalledWith("/api/x", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer abc" },
    body: '{"a":1}',
  });
});

test("returns null for an empty answer", async () => {
  answerWith(new Response(null, { status: 204 }));
  expect(await request("/api/x")).toBeNull();
});

test("turns the server's error into an ApiError", async () => {
  answerWith(Response.json({ error: { code: "not_found", message: "Dataset not found" } }, { status: 404 }));
  await expect(request("/api/x")).rejects.toMatchObject({
    status: 404, code: "not_found", message: "Dataset not found",
  });
});

test("gives a clear message when the server is stopped or answers without JSON", async () => {
  answerWith(new Response("", { status: 500 }));
  await expect(request("/api/x")).rejects.toMatchObject({ status: 500, message: "Something went wrong. Try again." });

  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
  await expect(request("/api/x")).rejects.toMatchObject({ code: "network_error" });
});
