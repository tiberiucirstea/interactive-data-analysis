import express from "express";
import { createDatabase } from "./database.js";

export const sendError = (res, status, code, message) =>
  res.status(status).json({ error: { code, message } });

export async function createApp({ storage = ":memory:" } = {}) {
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

  app.use("/api", (_req, res) => sendError(res, 404, "not_found", "Resource not found"));

  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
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
