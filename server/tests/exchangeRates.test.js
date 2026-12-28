import test from "node:test";
import assert from "node:assert/strict";
import { parseRate } from "../external/exchangeRates.js";
import { startRateSimulator } from "../external/rateSimulator.js";
import { hashPassword } from "../security/passwords.js";
import { withApi } from "./helpers.js";

const PASSWORD = "correct horse";
const secret = await hashPassword(PASSWORD);
const DAY = 24 * 60 * 60 * 1000;
const UNAVAILABLE = { error: { code: "rate_unavailable", message: "The exchange rate is not available right now" } };

// Starts the simulator and an API that asks it for rates, with a clock the test can move.
async function withRates(run, { mode = "ok", rateTimeoutMs = 300 } = {}) {
  const simulator = await startRateSimulator({ mode });
  const clock = { time: Date.parse("2026-12-28T09:00:00Z") };
  try {
    await withApi(async (request, models) => {
      await models.User.create({ email: "ana@example.test", displayName: "Ana", role: "analyst", ...secret });
      const logIn = async () => {
        const response = await request("/api/tokens", {
          method: "POST", json: { email: "ana@example.test", password: PASSWORD },
        });
        return (await response.json()).data.token;
      };
      const rate = async (token, query = "") => {
        const response = await request(`/api/exchange-rates/latest${query}`, { token });
        return { status: response.status, body: await response.json() };
      };
      await run({ simulator, clock, logIn, rate });
    }, { exchangeRatesUrl: simulator.url, rateTimeoutMs, now: () => clock.time });
  } finally {
    await simulator.close();
  }
}

test("the exchange rate needs a logged-in user", async () => {
  await withRates(async ({ simulator, rate }) => {
    const { status } = await rate(undefined);
    assert.equal(status, 401);
    assert.deepEqual(simulator.state.requests, []);
  });
});

test("the rate comes from the provider and is asked for only once a day (AC-3.2)", async () => {
  await withRates(async ({ simulator, clock, logIn, rate }) => {
    let token = await logIn();
    const first = await rate(token);
    assert.equal(first.status, 200);
    assert.deepEqual(first.body, { data: { base: "RON", quote: "EUR", rate: 0.2, date: "2026-12-24" } });

    simulator.state.rate = 0.19;
    assert.deepEqual((await rate(token, "?base=RON&quote=EUR")).body, first.body);
    assert.deepEqual(simulator.state.requests, ["/rate/ron/eur"]);

    simulator.state.rate = 5;
    const reverse = await rate(token, "?base=EUR&quote=RON");
    assert.deepEqual(reverse.body.data, { base: "EUR", quote: "RON", rate: 5, date: "2026-12-24" });
    assert.deepEqual(simulator.state.requests, ["/rate/ron/eur", "/rate/eur/ron"]);

    clock.time += DAY;
    token = await logIn();
    simulator.state.rate = 0.19;
    assert.equal((await rate(token)).body.data.rate, 0.19);
    assert.equal(simulator.state.requests.length, 3);
  });
});

test("an error, a malformed answer or no answer from the provider gives 503, and is not kept (AC-3.3)", async () => {
  await withRates(async ({ simulator, logIn, rate }) => {
    const token = await logIn();
    for (const mode of ["error", "malformed", "timeout"]) {
      simulator.state.mode = mode;
      const started = Date.now();
      const { status, body } = await rate(token);
      assert.equal(status, 503, mode);
      assert.deepEqual(body, UNAVAILABLE, mode);
      assert.ok(Date.now() - started < 2000, mode);
    }
    assert.equal(simulator.state.requests.length, 3);

    simulator.state.mode = "ok";
    assert.equal((await rate(token)).status, 200);
  });
});

test("a provider that cannot be reached gives 503", async () => {
  const simulator = await startRateSimulator();
  await simulator.close();
  await withApi(async (request, models) => {
    await models.User.create({ email: "ana@example.test", displayName: "Ana", role: "analyst", ...secret });
    const login = await request("/api/tokens", {
      method: "POST", json: { email: "ana@example.test", password: PASSWORD },
    });
    const { token } = (await login.json()).data;
    const response = await request("/api/exchange-rates/latest", { token });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), UNAVAILABLE);
  }, { exchangeRatesUrl: simulator.url });
});

test("invalid parameters are refused before the provider is asked", async () => {
  await withRates(async ({ simulator, logIn, rate }) => {
    const token = await logIn();
    for (const [query, message] of [
      ["?base=USD", "base must be one of: RON, EUR"],
      ["?quote=ron", "quote must be one of: RON, EUR"],
      ["?base=EUR&quote=EUR", "base and quote must be different currencies"],
      ["?base=RON&base=EUR", "Parameter base must be given only once"],
      ["?amount=10", "Unknown parameter: amount"],
    ]) {
      const { status, body } = await rate(token, query);
      assert.equal(status, 400, query);
      assert.deepEqual(body.error, { code: "validation_failed", message }, query);
    }
    assert.deepEqual(simulator.state.requests, []);
  });
});

test("only a complete answer for the requested pair is accepted as a rate", () => {
  const good = { date: "2026-12-24", base: "RON", quote: "EUR", rate: 0.18695 };
  assert.deepEqual(parseRate(good, "RON", "EUR"), good);
  for (const body of [
    null, [], "0.2", 0.2,
    { ...good, base: "EUR" },
    { ...good, quote: "USD" },
    { ...good, rate: "0.18695" },
    { ...good, rate: 0 },
    { ...good, rate: -1 },
    { ...good, rate: undefined },
    { ...good, date: "24.12.2026" },
    { ...good, date: undefined },
  ]) {
    assert.equal(parseRate(body, "RON", "EUR"), null, JSON.stringify(body));
  }
});
