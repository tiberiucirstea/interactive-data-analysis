import { createHash, randomBytes } from "node:crypto";
import { Router } from "express";
import { sendError } from "./errors.js";
import { hashPassword, verifyPassword } from "./security/passwords.js";

export const TOKEN_TTL_MS = 60 * 60 * 1000;

const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/i;
const digest = (value) => createHash("sha256").update(value).digest("hex");

const present = (user) => ({
  id: String(user.id),
  email: user.email,
  displayName: user.displayName,
  role: user.role,
});

export function createAuthenticate({ models, now }) {
  return async function authenticate(req, res, next) {
    const match = bearer.exec(req.get("Authorization") ?? "");
    const token = match
      ? await models.AuthToken.findOne({ where: { tokenHash: digest(match[1]) }, include: models.User })
      : null;
    const user = token?.User;
    if (!token || token.revokedAt !== null || token.expiresAt.getTime() <= now() || !user.enabled) {
      res.set("WWW-Authenticate", "Bearer");
      return sendError(res, 401, "authentication_required", "Log in to continue");
    }
    req.principal = { id: user.id, role: user.role };
    req.user = user;
    req.authToken = token;
    return next();
  };
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.principal) {
      res.set("WWW-Authenticate", "Bearer");
      return sendError(res, 401, "authentication_required", "Log in to continue");
    }
    if (!roles.includes(req.principal.role)) {
      return sendError(res, 403, "forbidden", "Your role does not allow this operation");
    }
    return next();
  };
}

export function createAuthRouter({ models, authenticate, now, tokenTtlMs = TOKEN_TTL_MS }) {
  const router = Router();
  let unknownUser;

  router.post("/tokens", async (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== "string" || typeof password !== "string"
      || email.length > 254 || password.length > 512) {
      return sendError(res, 400, "validation_failed", "Send an email and a password");
    }
    const user = await models.User.findOne({ where: { email: email.trim().toLowerCase() } });
    unknownUser ??= hashPassword(randomBytes(16).toString("hex"));
    const valid = await verifyPassword(password, user ?? await unknownUser);
    if (!user || !valid || !user.enabled) {
      return sendError(res, 401, "invalid_credentials", "Wrong email or password");
    }
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now() + tokenTtlMs);
    await models.AuthToken.create({ tokenHash: digest(token), expiresAt, userId: user.id });
    return res.status(201).json({
      data: { token, tokenType: "Bearer", expiresAt: expiresAt.toISOString() },
    });
  });

  router.delete("/tokens/current", authenticate, async (req, res) => {
    await req.authToken.update({ revokedAt: new Date(now()) });
    res.sendStatus(204);
  });

  router.get("/me", authenticate, (req, res) => {
    res.json({ data: present(req.user) });
  });

  return router;
}
