import { downloadsCollection, ordersCollection, productsCollection, refundRequestsCollection } from "../db/collections.js";
import { FULFILLMENT_STATUS, ORDER_KINDS, ORDER_STATUS, PAID_STATUSES, PRODUCT_TYPES } from "../../../shared/constants.js";
import { HttpError, ValidationError, integer, notFound, object, oneOf, text } from "../lib/validate.js";
import { ownershipOrder } from "./checkout.js";
import { invoiceView } from "./invoicing.js";
import { refundAllowance } from "./refunds.js";
import { downloadUrl } from "./uploads.js";

/**
 * Orders as the buyer sees them, the admin's order list, fulfilment, and
 * the software download.
 */

/** The fields of an order its buyer may see. No PayPal payer ids, no fees, no internal flags. */
export function buyerOrder(order) {
  return {
    number: order.number,
    kind: order.kind,
    status: order.status,
    items: order.items.map((item) => ({
      productId: item.productId?.toString() ?? null,
      slug: item.slug ?? null,
      name: item.name,
      type: item.type,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      version: item.version ?? null,
      image: item.image ?? "",
    })),
    currency: order.currency,
    subtotal: order.subtotal,
    shipping: order.shipping,
    total: order.total,
    refundedTotal: order.refundedTotal ?? 0,
    shippingAddress: order.shippingAddress,
    fulfillment: order.fulfillment,
    createdAt: order.createdAt,
    capturedAt: order.capturedAt ?? null,
    invoiceNumber: order.invoice?.number ?? null,
  };
}

export async function listBuyerOrders(account) {
  const orders = await ordersCollection();
  const rows = await orders
    .find({ accountId: account._id, status: { $ne: ORDER_STATUS.CREATED } })
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();
  return rows.map(buyerOrder);
}

export async function buyerOrderDetail(account, number) {
  const orders = await ordersCollection();
  const order = await orders.findOne({ number: String(number).slice(0, 20), accountId: account._id });
  if (!order) throw notFound("No such order");
  const [allowance, requests] = await Promise.all([
    refundAllowance(order),
    (await refundRequestsCollection()).find({ orderId: order._id }).sort({ createdAt: -1 }).limit(10).toArray(),
  ]);
  return {
    order: buyerOrder(order),
    invoice: invoiceView(order),
    refund: { allowed: allowance.allowed, maxAmount: allowance.maxAmount, reason: allowance.reason },
    requests: requests.map((r) => ({ amount: r.amount, status: r.status, createdAt: r.createdAt, note: r.note ?? "" })),
  };
}

/* ------------------------------------------------------------------ *
 * Downloads                                                           *
 * ------------------------------------------------------------------ */

export async function listDownloads(account) {
  const orders = await ordersCollection();
  const rows = await orders
    .find({ accountId: account._id, kind: ORDER_KINDS.PURCHASE, status: { $in: PAID_STATUSES }, "items.type": PRODUCT_TYPES.SOFTWARE })
    .toArray();
  const ids = [...new Set(rows.flatMap((o) => o.items.filter((i) => i.type === PRODUCT_TYPES.SOFTWARE).map((i) => i.productId.toString())))];
  if (ids.length === 0) return [];
  const products = await (await productsCollection()).find({ _id: { $in: rows.flatMap((o) => o.items.map((i) => i.productId)).filter(Boolean) } }).toArray();
  return products
    .filter((p) => ids.includes(p._id.toString()))
    .map((p) => ({
      productId: p._id.toString(),
      slug: p.slug,
      name: p.name,
      image: p.images?.[0]?.url ?? "",
      currentVersion: p.currentVersion,
      versions: (p.versions ?? []).filter((v) => v.file?.key).map((v) => ({
        version: v.version,
        releasedAt: v.releasedAt,
        fileName: v.file.name,
        size: v.file.size,
        changelog: v.changelog,
        changelogFormat: v.changelogFormat,
      })),
    }));
}

/**
 * The download itself. The ownership check is here, on the server, every
 * time: owning the product through a paid order that has not been fully
 * refunded. The file key is looked up from the product, never taken from
 * the request.
 */
export async function resolveDownload(account, productId, version) {
  const owner = await ownershipOrder(account._id, productId);
  if (!owner) throw new HttpError(403, "not_owned", "You do not own this, or it was refunded.");
  const product = await (await productsCollection()).findOne({ _id: productId });
  if (!product) throw notFound("That product is gone");
  const wanted = version ?? product.currentVersion;
  const entry = (product.versions ?? []).find((v) => v.version === wanted && v.file?.key);
  if (!entry) throw notFound("That version is not available");
  const url = await downloadUrl(entry.file.key);
  await (await downloadsCollection()).insertOne({
    accountId: account._id,
    productId,
    orderId: owner._id,
    version: entry.version,
    at: new Date(),
  });
  return { url, fileName: entry.file.name };
}

/* ------------------------------------------------------------------ *
 * The admin's view                                                    *
 * ------------------------------------------------------------------ */

export async function listAdminOrders(query) {
  const orders = await ordersCollection();
  const filter = {};
  const status = typeof query.status === "string" ? query.status : "";
  if (status === "open") filter.status = { $ne: ORDER_STATUS.CREATED };
  else if (Object.values(ORDER_STATUS).includes(status)) filter.status = status;
  else filter.status = { $ne: ORDER_STATUS.CREATED };
  if (query.kind === "purchase" || query.kind === "donation") filter.kind = query.kind;
  if (query.fulfillment === "unfulfilled") filter["fulfillment.status"] = FULFILLMENT_STATUS.UNFULFILLED;
  if (typeof query.q === "string" && query.q.trim() !== "") {
    const q = query.q.trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(q, "i");
    filter.$or = [{ number: pattern }, { "buyer.email": pattern }, { "buyer.name": pattern }, { "invoice.number": pattern }];
  }
  const page = integer(query.page, "page", { min: 1, max: 10_000, fallback: 1 });
  const [rows, total] = await Promise.all([
    orders.find(filter).sort({ createdAt: -1 }).skip((page - 1) * 50).limit(50).toArray(),
    orders.countDocuments(filter),
  ]);
  return { items: rows.map(adminOrder), total, page };
}

export function adminOrder(order) {
  return { ...order, id: order._id.toString(), _id: undefined, refundLock: undefined };
}

export async function updateFulfillment(number, body, { by }) {
  const input = object(body);
  const orders = await ordersCollection();
  const order = await orders.findOne({ number: String(number).slice(0, 20) });
  if (!order) throw notFound("No such order");
  if (order.fulfillment?.status === FULFILLMENT_STATUS.NOT_REQUIRED) {
    throw new ValidationError("Nothing in this order ships", "status");
  }
  if (!PAID_STATUSES.includes(order.status)) throw new ValidationError("Only paid orders ship", "status");
  const fulfillment = {
    status: oneOf(input.status, "status", [FULFILLMENT_STATUS.UNFULFILLED, FULFILLMENT_STATUS.SHIPPED, FULFILLMENT_STATUS.DELIVERED]),
    carrier: text(input.carrier, "carrier", { max: 60 }),
    tracking: text(input.tracking, "tracking", { max: 80 }),
    updatedAt: new Date(),
    updatedBy: by,
  };
  await orders.updateOne({ _id: order._id }, { $set: { fulfillment } });
  return { ...order, fulfillment };
}

export async function productHasOrders(productId) {
  return Boolean(await (await ordersCollection()).findOne({ "items.productId": productId }, { projection: { _id: 1 } }));
}

export async function supporterWall() {
  const orders = await ordersCollection();
  const rows = await orders
    .find({ kind: ORDER_KINDS.DONATION, status: { $in: PAID_STATUSES }, "donation.showOnWall": true })
    .sort({ capturedAt: -1 })
    .limit(50)
    .project({ "donation.name": 1, "donation.message": 1, total: 1, currency: 1, capturedAt: 1 })
    .toArray();
  return rows.map((r) => ({ name: r.donation.name, message: r.donation.message, amount: r.total, currency: r.currency, at: r.capturedAt }));
}
