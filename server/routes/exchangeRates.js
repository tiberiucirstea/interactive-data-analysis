import { Router } from "express";
import { requireRole } from "../auth.js";
import { HttpError } from "../errors.js";
import { CURRENCIES } from "./analyses.js";
import { invalid, oneOf, readParameters } from "./validation.js";

export function createExchangeRatesRouter({ authenticate, latestRate }) {
  const router = Router();

  // When there is no rate the answer is 503 and the page keeps showing RON (AC-3.3).
  router.get("/exchange-rates/latest", authenticate, requireRole("analyst", "admin"), async (req, res) => {
    const values = readParameters(req.query, ["base", "quote"]);
    const base = oneOf("base", values.base, CURRENCIES, "RON");
    const quote = oneOf("quote", values.quote, CURRENCIES, "EUR");
    if (base === quote) throw invalid("base and quote must be different currencies");
    const rate = await latestRate(base, quote);
    if (!rate) throw new HttpError(503, "rate_unavailable", "The exchange rate is not available right now");
    res.json({ data: rate });
  });

  return router;
}
