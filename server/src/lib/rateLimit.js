import { rateLimitsCollection } from "../db/collections.js";
import { ipHash } from "./clientInfo.js";

/**
 * Two kinds of rate limit.
 *
 * memoryLimit is a fixed window kept in this process. It costs nothing and
 * catches a runaway loop, but on Vercel every instance has its own counters,
 * so it is only the outer fence.
 *
 * dbLimit keeps its counter in MongoDB with one atomic upsert per request,
 * so the number holds however many instances are running. Everything that
 * matters (sign in, sign up, checkout, downloads, the admin area) uses it.
 * The counters expire on their own through a TTL index.
 */

const buckets = new Map();
let lastSweep = 0;

function sweep(now) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
}

function hitMemory(key, { limit, windowMs }) {
  const now = Date.now();
  sweep(now);
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, resetAt: now + windowMs };
  }
  existing.count += 1;
  return { allowed: existing.count <= limit, remaining: Math.max(0, limit - existing.count), resetAt: existing.resetAt };
}

async function hitDb(key, { limit, windowMs }) {
  const now = Date.now();
  const windowStart = now - (now % windowMs);
  const resetAt = new Date(windowStart + windowMs);
  const collection = await rateLimitsCollection();
  const run = () =>
    collection.findOneAndUpdate(
      { key: `${key}:${windowStart}` },
      { $inc: { count: 1 }, $setOnInsert: { resetAt } },
      { upsert: true, returnDocument: "after" },
    );
  let doc;
  try {
    doc = await run();
  } catch (error) {
    // Two first hits in the same window can both try to insert; the loser retries as an update.
    if (error?.code !== 11000) throw error;
    doc = await run();
  }
  const count = (doc?.value ?? doc)?.count ?? 1;
  return { allowed: count <= limit, remaining: Math.max(0, limit - count), resetAt: resetAt.getTime() };
}

const byAddress = (req) => ipHash(req);

function middleware(hit, { name, limit, windowMs, keyFor = byAddress, message }) {
  return async (req, res, next) => {
    const subject = keyFor(req);
    if (!subject) return next();
    let result;
    try {
      result = await hit(`${name}:${subject}`, { limit, windowMs });
    } catch (error) {
      // If the counter store is down, the request is let through rather than
      // locking everyone out; the database being down will fail it anyway.
      console.error(`[rate-limit] ${name}:`, error?.message ?? error);
      return next();
    }
    res.setHeader("RateLimit-Limit", String(limit));
    res.setHeader("RateLimit-Remaining", String(result.remaining));
    res.setHeader("RateLimit-Reset", String(Math.max(0, Math.ceil((result.resetAt - Date.now()) / 1000))));
    if (result.allowed) return next();
    res.setHeader("Retry-After", String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))));
    return res.status(429).json({
      ok: false,
      error: "rate_limited",
      message: message ?? "Too many requests. Give it a minute and try again.",
    });
  };
}

export function memoryLimit(options) {
  return middleware(async (key, opts) => hitMemory(key, opts), options);
}

export function dbLimit(options) {
  return middleware(hitDb, options);
}

/** Only counts requests that change something. */
export function writesOnly(limiter) {
  return (req, res, next) => (req.method === "GET" || req.method === "HEAD" ? next() : limiter(req, res, next));
}
