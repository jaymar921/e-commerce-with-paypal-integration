import { auditCollection } from "../db/collections.js";
import { ipHash, userAgent } from "../lib/clientInfo.js";

/**
 * The audit log: who did what on the admin side, and every sign in attempt.
 *
 * Writes never throw. A failed audit write is logged to the console and the
 * request carries on, because refusing a refund because the log was slow
 * would be the wrong trade. Entries expire after a year (see collections.js).
 *
 * `details` must never hold a secret. Callers pass field names, not values,
 * for anything sensitive.
 */
export async function audit(req, { actor, action, target = null, details = null, outcome = "ok" }) {
  try {
    const log = await auditCollection();
    await log.insertOne({
      at: new Date(),
      actor: actor ?? "anonymous",
      action,
      target,
      details,
      outcome,
      ipHash: req ? ipHash(req) : "",
      userAgent: req ? userAgent(req) : "",
    });
  } catch (error) {
    console.error("[audit] write failed:", action, error?.message ?? error);
  }
}

export async function readAudit({ limit = 100, before } = {}) {
  const log = await auditCollection();
  const filter = before instanceof Date ? { at: { $lt: before } } : {};
  return log.find(filter, { projection: { userAgent: 0 } }).sort({ at: -1 }).limit(Math.min(limit, 500)).toArray();
}
