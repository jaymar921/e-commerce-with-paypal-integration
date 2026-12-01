import { createHash, randomBytes } from "node:crypto";
import { appendCookie, cookieName, isSecureRequest, parseCookies, serializeCookie } from "./cookies.js";

/**
 * Sessions, for admins and shoppers alike.
 *
 * The browser holds a random 256 bit token in an HttpOnly cookie. The
 * database holds only its SHA-256, so a leaked copy of the sessions
 * collection cannot be replayed. A session ends after `idleMinutes` without
 * a request or `maxHours` after it began, whichever comes first, and the
 * TTL index on expiresAt clears the dead ones out.
 */

const TOUCH_EVERY_MS = 60_000;

export function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export function createSessionStore({ collection, cookieBase, idleMinutes, maxHours }) {
  const idleMs = idleMinutes * 60_000;
  const maxMs = maxHours * 3_600_000;

  function readToken(req) {
    const jar = parseCookies(req.headers.cookie);
    const token = jar[cookieName(req, cookieBase)];
    return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  }

  async function open(req, res, fields, { persistent = true } = {}) {
    const token = randomBytes(32).toString("base64url");
    const now = new Date();
    const hardEnd = new Date(now.getTime() + maxMs);
    const sessions = await collection();
    await sessions.insertOne({
      ...fields,
      tokenHash: hashToken(token),
      createdAt: now,
      lastSeenAt: now,
      hardExpiresAt: hardEnd,
      expiresAt: new Date(Math.min(now.getTime() + idleMs, hardEnd.getTime())),
    });
    appendCookie(
      res,
      serializeCookie(cookieName(req, cookieBase), token, {
        secure: isSecureRequest(req),
        // Without Max-Age the cookie goes when the browser closes; the server side limits still apply.
        maxAge: persistent ? Math.floor(maxMs / 1000) : undefined,
      }),
    );
    return token;
  }

  /** The session document for this request, or null. Slides the idle window forward. */
  async function read(req) {
    const token = readToken(req);
    if (!token) return null;
    const sessions = await collection();
    const session = await sessions.findOne({ tokenHash: hashToken(token) });
    if (!session) return null;
    const now = Date.now();
    if (session.expiresAt <= new Date(now) || session.hardExpiresAt <= new Date(now)) {
      await sessions.deleteOne({ _id: session._id });
      return null;
    }
    if (now - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
      const expiresAt = new Date(Math.min(now + idleMs, session.hardExpiresAt.getTime()));
      await sessions.updateOne({ _id: session._id }, { $set: { lastSeenAt: new Date(now), expiresAt } });
    }
    return session;
  }

  async function close(req, res) {
    const token = readToken(req);
    if (token) {
      const sessions = await collection();
      await sessions.deleteOne({ tokenHash: hashToken(token) });
    }
    clearCookie(req, res);
  }

  function clearCookie(req, res) {
    appendCookie(res, serializeCookie(cookieName(req, cookieBase), "", { secure: isSecureRequest(req), maxAge: 0 }));
  }

  return { open, read, close, clearCookie, readToken };
}
