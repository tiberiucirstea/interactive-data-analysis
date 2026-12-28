import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createAuthenticate, createAuthRouter, TOKEN_TTL_MS } from "./auth.js";
import { createDatabase } from "./database.js";
import { HttpError, sendError } from "./errors.js";
import { createExchangeRates, PROVIDER_URL, TIMEOUT_MS } from "./external/exchangeRates.js";
import { createAnalysesRouter } from "./routes/analyses.js";
import { createDatasetsRouter } from "./routes/datasets.js";
import { createExchangeRatesRouter } from "./routes/exchangeRates.js";

const IMPORTS_DIR = fileURLToPath(new URL("../data/imports/", import.meta.url));
const CLIENT_DIR = fileURLToPath(new URL("../client/dist/", import.meta.url));

export async function createApp({
  storage = ":memory:", now = Date.now, tokenTtlMs = TOKEN_TTL_MS, importsDir = IMPORTS_DIR,
  exchangeRatesUrl = PROVIDER_URL, rateTimeoutMs = TIMEOUT_MS, clientDir = CLIENT_DIR,
} = {}) {
  const database = await createDatabase({ storage });
  const app = express();
  app.disable("x-powered-by");
  app.locals.database = database;
  app.locals.closeDatabase = database.close;

  app.use(express.json({ limit: "16kb" }));
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  app.get("/health", async (_req, res) => {
    await database.sequelize.query("SELECT 1");
    res.json({ status: "ok" });
  });

  const { models } = database;
  const authenticate = createAuthenticate({ models, now });
  app.use("/api", createAuthRouter({ models, authenticate, now, tokenTtlMs }));
  app.use("/api", createDatasetsRouter({ database, authenticate, importsDir }));
  app.use("/api", createAnalysesRouter({ models, authenticate }));
  const latestRate = createExchangeRates({ url: exchangeRatesUrl, now, timeoutMs: rateTimeoutMs });
  app.use("/api", createExchangeRatesRouter({ authenticate, latestRate }));

  app.use("/api", (_req, res) => sendError(res, 404, "not_found", "Resource not found"));

  // The built page (npm run build). Its own addresses, such as /datasets/1, exist only in the browser,
  // so every address without a file extension gets index.html and a reload still works. A missing file,
  // such as /assets/old.js, gets 404. Without a build (development, tests) only the API is served.
  app.locals.servesPage = existsSync(join(clientDir, "index.html"));
  if (app.locals.servesPage) {
    app.use(express.static(clientDir));
    app.get(/^[^.]*$/, (_req, res) => res.sendFile(join(clientDir, "index.html")));
  }

  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) return sendError(res, err.status, err.code, err.message);
    if (err.type === "entity.parse.failed") {
      return sendError(res, 400, "invalid_json", "Request body is not valid JSON");
    }
    if (err.type === "entity.too.large") {
      return sendError(res, 413, "payload_too_large", "Request body is too large");
    }
    return sendError(res, 500, "internal_error", "Internal server error");
  });

  return app;
}
