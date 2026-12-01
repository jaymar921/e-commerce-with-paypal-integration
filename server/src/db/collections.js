import { getDb } from "./mongo.js";

/**
 * Every collection the app uses, and the indexes it relies on.
 *
 * Indexes are created once per process on first use. createIndex is a no-op
 * when the index already exists, so this is safe to run on every cold start,
 * and it means a new deploy against an empty database just works.
 */

export const COLLECTIONS = Object.freeze({
  settings: "settings",
  counters: "counters",
  admins: "admin_users",
  adminSessions: "admin_sessions",
  accounts: "accounts",
  accountSessions: "account_sessions",
  products: "products",
  orders: "orders",
  ledger: "ledger_entries",
  refundRequests: "refund_requests",
  downloads: "downloads",
  audit: "audit_log",
  rateLimits: "rate_limits",
});

const collection = (name) => async () => (await getDb()).collection(name);

export const settingsCollection = collection(COLLECTIONS.settings);
export const countersCollection = collection(COLLECTIONS.counters);
export const adminsCollection = collection(COLLECTIONS.admins);
export const adminSessionsCollection = collection(COLLECTIONS.adminSessions);
export const accountsCollection = collection(COLLECTIONS.accounts);
export const accountSessionsCollection = collection(COLLECTIONS.accountSessions);
export const productsCollection = collection(COLLECTIONS.products);
export const ordersCollection = collection(COLLECTIONS.orders);
export const ledgerCollection = collection(COLLECTIONS.ledger);
export const refundRequestsCollection = collection(COLLECTIONS.refundRequests);
export const downloadsCollection = collection(COLLECTIONS.downloads);
export const auditCollection = collection(COLLECTIONS.audit);
export const rateLimitsCollection = collection(COLLECTIONS.rateLimits);

let indexesPromise = null;

export function ensureIndexes() {
  indexesPromise ??= createIndexes().catch((error) => {
    indexesPromise = null;
    throw error;
  });
  return indexesPromise;
}

async function createIndexes() {
  const db = await getDb();
  const c = (name) => db.collection(name);

  await Promise.all([
    c(COLLECTIONS.settings).createIndex({ key: 1 }, { unique: true }),
    c(COLLECTIONS.counters).createIndex({ key: 1 }, { unique: true }),

    c(COLLECTIONS.admins).createIndex({ username: 1 }, { unique: true }),
    c(COLLECTIONS.adminSessions).createIndex({ tokenHash: 1 }, { unique: true }),
    c(COLLECTIONS.adminSessions).createIndex({ username: 1 }),
    c(COLLECTIONS.adminSessions).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),

    c(COLLECTIONS.accounts).createIndex({ emailLower: 1 }, { unique: true }),
    c(COLLECTIONS.accountSessions).createIndex({ tokenHash: 1 }, { unique: true }),
    c(COLLECTIONS.accountSessions).createIndex({ accountId: 1 }),
    c(COLLECTIONS.accountSessions).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),

    c(COLLECTIONS.products).createIndex({ slug: 1 }, { unique: true }),
    c(COLLECTIONS.products).createIndex({ active: 1, category: 1, sortOrder: 1 }),

    c(COLLECTIONS.orders).createIndex({ "paypal.orderId": 1 }, { unique: true, sparse: true }),
    c(COLLECTIONS.orders).createIndex({ "paypal.captureId": 1 }, { sparse: true }),
    c(COLLECTIONS.orders).createIndex({ accountId: 1, createdAt: -1 }),
    c(COLLECTIONS.orders).createIndex({ status: 1, createdAt: -1 }),
    c(COLLECTIONS.orders).createIndex({ number: 1 }, { unique: true }),
    c(COLLECTIONS.orders).createIndex({ "invoice.number": 1 }, { unique: true, sparse: true }),
    // Abandoned checkouts are dropped after a week; paid orders never are, because they lose the field.
    c(COLLECTIONS.orders).createIndex({ abandonAt: 1 }, { expireAfterSeconds: 0 }),

    c(COLLECTIONS.ledger).createIndex({ date: -1 }),
    c(COLLECTIONS.ledger).createIndex({ "source.orderId": 1 }),

    c(COLLECTIONS.refundRequests).createIndex({ orderId: 1, createdAt: -1 }),
    c(COLLECTIONS.refundRequests).createIndex({ status: 1, createdAt: -1 }),

    c(COLLECTIONS.downloads).createIndex({ accountId: 1, productId: 1 }),

    c(COLLECTIONS.audit).createIndex({ at: -1 }),
    // A year of history, then Mongo drops it.
    c(COLLECTIONS.audit).createIndex({ at: 1 }, { expireAfterSeconds: 365 * 24 * 3600, name: "audit_ttl" }),

    c(COLLECTIONS.rateLimits).createIndex({ key: 1 }, { unique: true }),
    c(COLLECTIONS.rateLimits).createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
}
