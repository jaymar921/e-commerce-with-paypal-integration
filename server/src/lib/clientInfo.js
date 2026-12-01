import { createHmac } from "node:crypto";
import { derivedKey } from "./secretBox.js";

/**
 * Who is asking, as far as rate limits and the audit log need to know.
 *
 * The raw IP address is never stored. It is turned into a keyed hash (HMAC
 * with a key derived from the deploy's secret), which is stable enough to
 * count requests by and useless to anyone reading the database.
 *
 * req.ip is trustworthy because app.js sets "trust proxy" to exactly one hop,
 * the platform's own proxy. Trusting more would let a client pick its own
 * address with an X-Forwarded-For header.
 */

let ipKey = null;

export function clientIp(req) {
  return typeof req.ip === "string" && req.ip !== "" ? req.ip : req.socket?.remoteAddress ?? "";
}

export function ipHash(req) {
  const ip = clientIp(req);
  if (!ip) return "";
  ipKey ??= derivedKey("ip-hash");
  return createHmac("sha256", ipKey).update(ip).digest("hex").slice(0, 32);
}

export function userAgent(req) {
  const value = req.headers["user-agent"];
  return typeof value === "string" ? value.slice(0, 300) : "";
}
