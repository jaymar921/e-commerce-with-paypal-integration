import helmet from "helmet";
import { HttpError } from "./validate.js";

/**
 * The request level defences that are not about one route.
 */

/**
 * Response headers. The API only ever answers JSON or a redirect, so its CSP
 * is "nothing at all". The pages themselves get theirs from vercel.json (and
 * from the dev server), because they are static files the API never serves.
 */
export const securityHeaders = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"] },
  },
  crossOriginResourcePolicy: { policy: "same-origin" },
  referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  strictTransportSecurity: { maxAge: 63_072_000, includeSubDomains: true, preload: false },
});

/** API answers are about one person at one moment. Nothing in between should keep a copy. */
export function noStore(_req, res, next) {
  res.setHeader("Cache-Control", "no-store");
  next();
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Cross-site request forgery.
 *
 * The session cookies are SameSite=Strict, which already stops a browser from
 * sending them on a request another site started. This is the second lock:
 * any request that changes something has to come from this site's own pages.
 *
 * Sec-Fetch-Site is sent by every current browser and cannot be set by page
 * script. Where it is missing (an older browser), the Origin header is
 * compared to the Host instead. A request with neither is not from a browser
 * at all, so there is no cookie a forger could be riding on; it is let
 * through and the route's own session check decides.
 *
 * `exempt` lists the paths that are called by other servers and carry their
 * own signature: the PayPal webhook and UploadThing's callback.
 */
export function sameOriginWrites({ exempt = [] } = {}) {
  const exemptSet = new Set(exempt);
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method) || exemptSet.has(req.path)) return next();

    const site = req.headers["sec-fetch-site"];
    if (typeof site === "string") {
      if (site === "same-origin" || site === "none") return next();
      return next(new HttpError(403, "cross_site", "That request came from another site and was refused."));
    }

    const origin = req.headers.origin;
    if (typeof origin === "string" && origin !== "") {
      try {
        if (new URL(origin).host === req.headers.host) return next();
      } catch {
        // fall through to the refusal
      }
      return next(new HttpError(403, "cross_site", "That request came from another site and was refused."));
    }

    return next();
  };
}

/**
 * Refuses a JSON body that carries a key starting with "$" or containing a
 * dot, anywhere in it. Validation already checks types field by field; this
 * is the backstop for a field someone forgets to check, so a body can never
 * smuggle a query operator ({"$gt": ""}) or a dotted path into a query or an
 * update. Also refuses __proto__ and friends.
 */
export function rejectOperatorKeys(req, _res, next) {
  if (req.body && typeof req.body === "object" && hasUnsafeKey(req.body, 0)) {
    return next(new HttpError(400, "invalid_request", "The request contained a field name that is not allowed."));
  }
  return next();
}

const PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function hasUnsafeKey(value, depth) {
  if (depth > 12) return true;
  if (Array.isArray(value)) return value.some((item) => item && typeof item === "object" && hasUnsafeKey(item, depth + 1));
  for (const key of Object.keys(value)) {
    if (key.startsWith("$") || key.includes(".") || PROTO_KEYS.has(key)) return true;
    const child = value[key];
    if (child && typeof child === "object" && hasUnsafeKey(child, depth + 1)) return true;
  }
  return false;
}

/** Writes to the API have to be JSON, which a plain HTML form on another site cannot send. */
export function requireJson(req, _res, next) {
  if (SAFE_METHODS.has(req.method) || req.method === "DELETE") return next();
  if (req.is("application/json")) return next();
  if (!req.headers["content-length"] || req.headers["content-length"] === "0") return next();
  return next(new HttpError(415, "unsupported_media_type", "Send the request as JSON."));
}
