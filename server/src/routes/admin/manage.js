import { Router } from "express";
import { LIMITS } from "../../config/limits.js";
import { SETTING_KEYS } from "../../../../shared/defaults.js";
import { dbLimit, writesOnly } from "../../lib/rateLimit.js";
import { requireAdmin } from "../../lib/guards.js";
import { ValidationError, boolean, integer, notFound, object, objectId, oneOf, text } from "../../lib/validate.js";
import { ordersCollection, accountsCollection } from "../../db/collections.js";
import { adminSettings, writeSetting } from "../../services/settings.js";
import { audit, readAudit } from "../../services/audit.js";
import {
  addVersion,
  adminProduct,
  createProduct,
  deleteProduct,
  editVersion,
  getProduct,
  listAdminProducts,
  removeVersion,
  updateProduct,
} from "../../services/catalog.js";
import { adminOrder, listAdminOrders, productHasOrders, updateFulfillment } from "../../services/orders.js";
import { decideRefundRequest, executeRefund, listRefundRequests, refundAllowance } from "../../services/refunds.js";
import { listEntries, postManual, readBooks, voidEntry } from "../../services/ledger.js";
import { invoiceView } from "../../services/invoicing.js";
import { peekSerial } from "../../services/counters.js";
import { salesOverview } from "../../services/stats.js";
import { testCredentials } from "../../services/paypal.js";
import { deleteFiles, testStorage } from "../../services/uploads.js";

/**
 * Everything behind the admin sign in. requireAdmin() runs first on every
 * route in this file, so nothing here is reachable without a session and a
 * real (not temporary) password.
 */

const router = Router();
router.use(requireAdmin());
router.use(writesOnly(dbLimit({ name: "admin-writes", ...LIMITS.adminWritesPer15Min, keyFor: (req) => req.admin?.username })));

const by = (req) => req.admin.username;

/* ------------------------------------------------------------------ *
 * Overview and settings                                               *
 * ------------------------------------------------------------------ */

router.get("/overview", async (req, res) => {
  res.json({ ok: true, overview: await salesOverview(req.query) });
});

router.get("/settings", async (_req, res) => {
  res.json({ ok: true, settings: await adminSettings(), invoiceCounter: await peekSerial("invoice-serial") });
});

router.put("/settings/:key", async (req, res) => {
  const key = oneOf(req.params.key, "key", SETTING_KEYS);
  await writeSetting(key, req.body, { by: by(req) });
  // Field names only: the PayPal secret and UploadThing token must never reach the log.
  await audit(req, { actor: by(req), action: "settings.updated", target: key, details: { fields: Object.keys(req.body ?? {}) } });
  res.json({ ok: true, settings: await adminSettings() });
});

router.post("/settings/paypal/test", async (req, res) => {
  try {
    const result = await testCredentials();
    res.json({ ok: true, message: `PayPal accepted the ${result.environment} credentials.` });
  } catch (error) {
    res.status(400).json({ ok: false, error: "paypal_test_failed", message: error.message });
  }
});

router.post("/settings/uploadthing/test", async (_req, res) => {
  try {
    res.json({ ok: true, usage: await testStorage() });
  } catch (error) {
    res.status(400).json({ ok: false, error: "storage_test_failed", message: error?.message ?? "UploadThing did not accept the token." });
  }
});

/* ------------------------------------------------------------------ *
 * Products                                                            *
 * ------------------------------------------------------------------ */

router.get("/products", async (_req, res) => {
  res.json({ ok: true, products: await listAdminProducts() });
});

router.post("/products", async (req, res) => {
  const product = await createProduct(req.body, { by: by(req) });
  await audit(req, { actor: by(req), action: "product.created", target: product.slug });
  res.status(201).json({ ok: true, product: adminProduct(product) });
});

router.put("/products/:id", async (req, res) => {
  const before = await getProduct(req.params.id);
  const product = await updateProduct(req.params.id, req.body, { by: by(req) });
  const removed = (before.images ?? []).map((i) => i.key).filter((key) => key && !product.images.some((i) => i.key === key));
  await deleteFiles(removed);
  await audit(req, {
    actor: by(req),
    action: "product.updated",
    target: product.slug,
    details: before.price !== product.price || before.salePrice !== product.salePrice ? { price: [before.price, product.price], salePrice: [before.salePrice, product.salePrice] } : null,
  });
  res.json({ ok: true, product: adminProduct(product) });
});

router.delete("/products/:id", async (req, res) => {
  const id = objectId(req.params.id);
  const result = await deleteProduct(req.params.id, { hasOrders: await productHasOrders(id) });
  if (result.deleted) {
    await deleteFiles([...(result.product.images ?? []).map((i) => i.key), ...(result.product.versions ?? []).map((v) => v.file?.key)]);
  }
  await audit(req, { actor: by(req), action: result.deleted ? "product.deleted" : "product.hidden", target: result.product.slug });
  res.json({ ok: true, deleted: result.deleted, hidden: result.hidden });
});

router.post("/products/:id/versions", async (req, res) => {
  const product = await addVersion(req.params.id, req.body, { by: by(req) });
  await audit(req, { actor: by(req), action: "product.version_added", target: product.slug, details: { version: product.currentVersion } });
  res.status(201).json({ ok: true, product: adminProduct(product) });
});

router.put("/products/:id/versions/:version", async (req, res) => {
  const product = await editVersion(req.params.id, String(req.params.version).slice(0, 32), req.body, { by: by(req) });
  res.json({ ok: true, product: adminProduct(product) });
});

router.delete("/products/:id/versions/:version", async (req, res) => {
  const { product, removedKey } = await removeVersion(req.params.id, String(req.params.version).slice(0, 32), { by: by(req) });
  await deleteFiles([removedKey]);
  await audit(req, { actor: by(req), action: "product.version_removed", target: product.slug, details: { version: req.params.version } });
  res.json({ ok: true, product: adminProduct(product) });
});

/* ------------------------------------------------------------------ *
 * Orders, fulfilment, refunds                                         *
 * ------------------------------------------------------------------ */

const orderNumber = (value) => text(value, "number", { min: 9, max: 9, pattern: /^[A-Z0-9]{4}-[A-Z0-9]{4}$/ });

router.get("/orders", async (req, res) => {
  res.json({ ok: true, ...(await listAdminOrders(req.query)) });
});

router.get("/orders/:number", async (req, res) => {
  const order = await (await ordersCollection()).findOne({ number: orderNumber(req.params.number) });
  if (!order) throw notFound("No such order");
  res.json({ ok: true, order: adminOrder(order), invoice: invoiceView(order), refund: await refundAllowance(order) });
});

router.put("/orders/:number/fulfillment", async (req, res) => {
  const order = await updateFulfillment(orderNumber(req.params.number), req.body, { by: by(req) });
  await audit(req, { actor: by(req), action: "order.fulfillment", target: order.number, details: { status: order.fulfillment.status } });
  res.json({ ok: true, order: adminOrder(order) });
});

router.post("/orders/:number/refund", async (req, res) => {
  const input = object(req.body);
  const order = await (await ordersCollection()).findOne({ number: orderNumber(req.params.number) });
  if (!order) throw notFound("No such order");
  const override = boolean(input.override, "override", { fallback: false });
  const updated = await executeRefund(order._id, {
    amount: integer(input.amount, "amount", { min: 1 }),
    note: text(input.note, "note", { max: 255 }),
    by: by(req),
    override,
  });
  await audit(req, { actor: by(req), action: "order.refunded", target: order.number, details: { amount: input.amount, override } });
  res.json({ ok: true, order: adminOrder(updated ?? order) });
});

router.get("/refund-requests", async (req, res) => {
  const rows = await listRefundRequests({ status: req.query.status });
  res.json({ ok: true, requests: rows.map((r) => ({ ...r, id: r._id.toString(), _id: undefined })) });
});

router.post("/refund-requests/:id", async (req, res) => {
  const result = await decideRefundRequest(req.params.id, req.body, { by: by(req) });
  await audit(req, {
    actor: by(req),
    action: result.request.status === "approved" ? "refund.approved" : "refund.declined",
    target: result.request.orderNumber,
  });
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 * Ledger and books                                                    *
 * ------------------------------------------------------------------ */

router.get("/ledger", async (req, res) => {
  const before = typeof req.query.before === "string" && req.query.before ? req.query.before : undefined;
  res.json({ ok: true, entries: await listEntries({ before }) });
});

router.post("/ledger", async (req, res) => {
  const entry = await postManual(req.body, { by: by(req) });
  await audit(req, { actor: by(req), action: "ledger.entry", target: entry._id.toString(), details: { memo: entry.memo } });
  res.status(201).json({ ok: true, entry });
});

router.post("/ledger/:id/void", async (req, res) => {
  const reason = text(req.body?.reason, "reason", { min: 3, max: 200 });
  const entry = await voidEntry(req.params.id, { by: by(req), reason });
  await audit(req, { actor: by(req), action: "ledger.void", target: req.params.id, details: { reason } });
  res.json({ ok: true, entry });
});

router.get("/books", async (req, res) => {
  res.json({ ok: true, books: await readBooks(req.query) });
});

/* ------------------------------------------------------------------ *
 * Shoppers and the audit log                                          *
 * ------------------------------------------------------------------ */

router.get("/accounts", async (req, res) => {
  const page = integer(req.query.page, "page", { min: 1, max: 10_000, fallback: 1 });
  const accounts = await accountsCollection();
  const rows = await accounts
    .find({}, { projection: { passwordHash: 0, failedAttempts: 0 } })
    .sort({ createdAt: -1 })
    .skip((page - 1) * 50)
    .limit(50)
    .toArray();
  res.json({ ok: true, accounts: rows.map((a) => ({ ...a, id: a._id.toString(), _id: undefined })), total: await accounts.estimatedDocumentCount() });
});

router.get("/audit", async (req, res) => {
  let before;
  if (typeof req.query.before === "string" && req.query.before) {
    before = new Date(req.query.before);
    if (Number.isNaN(before.getTime())) throw new ValidationError("Not a date", "before");
  }
  res.json({ ok: true, entries: await readAudit({ before }) });
});

export default router;
