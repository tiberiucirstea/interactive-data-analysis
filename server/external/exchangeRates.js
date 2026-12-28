// Official rates of the National Bank of Romania (BNR), served as JSON by Frankfurter, with no API key.
// GET <url>/ron/eur → { "date": "2026-12-24", "base": "RON", "quote": "EUR", "rate": 0.18695 }
export const PROVIDER_URL = "https://api.frankfurter.dev/v2/providers/bnr/rate";
export const TIMEOUT_MS = 2000;
export const CACHE_MS = 24 * 60 * 60 * 1000;

// Checks the provider's answer; anything unexpected means there is no rate we can trust.
export function parseRate(body, base, quote) {
  if (body === null || typeof body !== "object") return null;
  const { date, rate } = body;
  if (body.base !== base || body.quote !== quote) return null;
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) return null;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { base, quote, rate, date };
}

// Returns latestRate(base, quote): the rate, or null when the provider does not answer in time,
// answers with an error or sends something we cannot use. Only good rates are kept, for one day.
export function createExchangeRates({ url = PROVIDER_URL, now = Date.now, timeoutMs = TIMEOUT_MS } = {}) {
  const cache = new Map();

  async function askProvider(base, quote) {
    try {
      const response = await fetch(`${url}/${base.toLowerCase()}/${quote.toLowerCase()}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return null;
      }
      return parseRate(await response.json(), base, quote);
    } catch {
      return null; // no answer in time, no connection, or a body that is not JSON
    }
  }

  return async function latestRate(base, quote) {
    const key = `${base}/${quote}`;
    const cached = cache.get(key);
    if (cached && now() < cached.expiresAt) return cached.rate;
    const rate = await askProvider(base, quote);
    if (rate) cache.set(key, { rate, expiresAt: now() + CACHE_MS });
    return rate;
  };
}
