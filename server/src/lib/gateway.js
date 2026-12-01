import { timingSafeEqual } from "node:crypto";
import env from "../config/env.js";
import { HttpError } from "./validate.js";

/**
 * The admin gateway: the back office lives at ADMIN_PATH, not at a fixed
 * /admin, and the path is never in the JavaScript bundle.
 *
 * The page finds out whether the address it was opened at is the gateway by
 * asking POST /api/gateway, which is rate limited so it cannot be used to
 * guess. Every admin API call then carries the path in a header, and without
 * it /api/admin/* answers a plain 404, the same as a route that does not
 * exist. So someone who has not been told the path cannot find the sign in
 * form, and cannot tell that the admin API is there.
 *
 * This is a layer on top of the real locks (passwords, the second factor,
 * lockouts, rate limits), not a replacement for them. It mostly keeps the
 * sign in form out of reach of the bots that try /admin on every site.
 */

export const GATEWAY_HEADER = "x-admin-gateway";

export function isGatewayPath(candidate) {
  if (typeof candidate !== "string" || candidate.length > 80) return false;
  const a = Buffer.from(candidate.toLowerCase());
  const b = Buffer.from(env.adminPath.toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** In front of /api/admin: no header, or the wrong one, and it is as if nothing were there. */
export function requireGatewayHeader(req, _res, next) {
  if (isGatewayPath(req.headers[GATEWAY_HEADER])) return next();
  return next(new HttpError(404, "not_found", "Not found"));
}
