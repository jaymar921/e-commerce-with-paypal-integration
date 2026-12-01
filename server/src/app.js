import express from "express";
import { LIMITS, SIZES } from "./config/limits.js";
import env from "./config/env.js";
import { ensureIndexes } from "./db/collections.js";
import { HttpError, ValidationError } from "./lib/validate.js";
import { dbLimit, memoryLimit } from "./lib/rateLimit.js";
import { isGatewayPath, requireGatewayHeader } from "./lib/gateway.js";
import { noStore, rejectOperatorKeys, requireJson, sameOriginWrites, securityHeaders } from "./lib/security.js";
import publicRouter from "./routes/public.js";
import accountRouter from "./routes/account.js";
import checkoutRouter, { WEBHOOK_PATH } from "./routes/checkout.js";
import uploadthingRouter, { UPLOADTHING_PATH } from "./routes/uploadthing.js";
import adminAuthRouter from "./routes/admin/auth.js";
import adminManageRouter from "./routes/admin/manage.js";

/**
 * The API, assembled.
 *
 * This module exports an Express app and never calls listen, because it has
 * two homes: server/src/index.js runs it as a normal Node process, and
 * api/index.js hands the same app to Vercel. One copy of the routing.
 *
 * The order of the middleware is the security model, top to bottom:
 *
 *   headers      helmet, and no-store on every answer
 *   rate limit   a cheap in-memory fence on every /api call
 *   CSRF         writes have to come from this site (two signed callbacks excepted)
 *   body         JSON only, 100kb, no "$" or dotted keys anywhere in it
 *   routes       each one names its own guard and its own stricter limit
 *   errors       one handler, which never sends a stack trace or a driver message
 */

/** Paths called by other servers. They read their own raw body and carry their own signature. */
const SIGNED_CALLBACKS = [WEBHOOK_PATH, UPLOADTHING_PATH];

export function createApp() {
  const app = express();

  // Exactly one proxy hop (Vercel's, or whatever sits in front of `npm start`).
  // Trusting more would let a client choose its own req.ip with X-Forwarded-For.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.set("query parser", "simple");

  app.use(securityHeaders);
  app.use("/api", noStore);
  app.use("/api", memoryLimit({ name: "api", ...LIMITS.apiPerMinute }));
  app.use(sameOriginWrites({ exempt: SIGNED_CALLBACKS }));

  const parseJson = express.json({ limit: SIZES.jsonBody, strict: true });
  app.use((req, res, next) => (SIGNED_CALLBACKS.some((path) => req.path.startsWith(path)) ? next() : parseJson(req, res, next)));
  app.use((req, res, next) => (SIGNED_CALLBACKS.some((path) => req.path.startsWith(path)) ? next() : requireJson(req, res, next)));
  app.use(rejectOperatorKeys);

  // Indexes (unique emails, TTLs on sessions) have to exist before the first
  // write. Created once per instance; a no-op when they are already there.
  app.use("/api", async (_req, _res, next) => {
    if (env.mongo.configured) {
      await ensureIndexes().catch((error) => console.error("[db] index setup failed:", error?.message ?? error));
    }
    next();
  });

  app.use("/api", publicRouter);
  app.use("/api/account", accountRouter);
  app.use("/api/checkout", checkoutRouter);
  app.use(UPLOADTHING_PATH, uploadthingRouter);

  // Whether a page address is the admin gateway (ADMIN_PATH). See lib/gateway.js.
  app.post("/api/gateway", dbLimit({ name: "gateway", ...LIMITS.gatewayChecksPer15Min }), (req, res) => {
    res.json({ ok: true, match: isGatewayPath(req.body?.path) });
  });

  // Without the gateway header the admin API does not exist, as far as anyone can tell.
  app.use("/api/admin", requireGatewayHeader);
  // The whole admin area shares one per address ceiling, counted before any cookie is read.
  app.use("/api/admin", dbLimit({ name: "admin", ...LIMITS.adminPerMinute }));
  app.use("/api/admin", adminAuthRouter);
  app.use("/api/admin", adminManageRouter);

  app.use("/api", (_req, res) => res.status(404).json({ ok: false, error: "not_found" }));
  app.use(errorHandler);

  return app;
}

/**
 * Where every error becomes a response. A validation problem comes back with
 * the field, so the form can point at it. Anything unexpected is logged in
 * full on the server and answered with a generic line, because a driver
 * error can carry a hostname or a connection string.
 */
function errorHandler(error, req, res, _next) {
  if (res.headersSent) return;

  if (error instanceof ValidationError) {
    return res.status(error.status ?? 400).json({
      ok: false,
      error: "invalid_request",
      field: error.field ?? null,
      message: error.message,
      problems: error.problems,
    });
  }
  if (error instanceof HttpError) {
    return res.status(error.status).json({ ok: false, error: error.code, message: error.message });
  }
  if (error?.type === "entity.too.large") {
    return res.status(413).json({ ok: false, error: "payload_too_large", message: "That is more than this form accepts." });
  }
  if (error instanceof SyntaxError && "body" in error) {
    return res.status(400).json({ ok: false, error: "invalid_json", message: "The request body was not valid JSON." });
  }
  if (error?.name === "PayPalError") {
    console.error("[paypal]", error.status, error.issue, error.debugId, error.message);
    const status = error.issue === "NOT_CONFIGURED" ? 503 : 502;
    return res.status(status).json({
      ok: false,
      error: "payment_provider",
      message: status === 503 ? "Payments are not set up yet." : "PayPal could not complete that. Please try again in a moment.",
    });
  }

  console.error(`[api] ${req.method} ${req.path}:`, env.isProduction ? error?.message ?? error : error);
  return res.status(500).json({ ok: false, error: "server_error", message: "Something went wrong on our end." });
}

export default createApp;
