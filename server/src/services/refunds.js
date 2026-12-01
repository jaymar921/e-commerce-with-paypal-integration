import { downloadsCollection, ordersCollection, refundRequestsCollection } from "../db/collections.js";
import { ORDER_KINDS, PAID_STATUSES, PRODUCT_TYPES, REFUND_MODES, REFUND_REQUEST_STATUS } from "../../../shared/constants.js";
import { decimalsOf, percentOf, toDecimalString } from "../../../shared/money.js";
import { HttpError, ValidationError, boolean, integer, notFound, object, objectId, text } from "../lib/validate.js";
import { recordRefund } from "./checkout.js";
import { PayPalError, refundCapture } from "./paypal.js";
import { readAllSettings } from "./settings.js";

/**
 * Refunds, under the policy set on the admin Refunds tab.
 *
 *   none     the shop does not refund. Buyers cannot ask from their account.
 *   partial  up to partialPercent of what was paid, inside the window.
 *   full     up to everything that was paid, inside the window.
 *
 * Buyers ask; the admin decides. Nothing is refunded automatically. The
 * admin can also refund an order outright from the Orders tab, and can go
 * past the policy there, but has to tick a box to do it and the audit log
 * records that they did.
 *
 * A software item that has been downloaded can be made non-refundable,
 * since it cannot be given back.
 */

const DAY_MS = 86_400_000;

/** What the policy allows for this order, right now. */
export async function refundAllowance(order, { settings } = {}) {
  const { refunds } = settings ?? (await readAllSettings());
  const paid = order.total - (order.refundedTotal ?? 0);
  const base = { allowed: false, maxAmount: 0, remaining: paid, reason: "", mode: refunds.mode };

  if (!PAID_STATUSES.includes(order.status) || paid <= 0) return { ...base, reason: "This order has nothing left to refund." };
  if (order.kind !== ORDER_KINDS.PURCHASE) return { ...base, reason: "Donations are not refunded through the shop." };
  if (refunds.mode === REFUND_MODES.NONE) return { ...base, reason: "This shop does not offer refunds." };

  const age = Date.now() - new Date(order.capturedAt).getTime();
  if (age > refunds.windowDays * DAY_MS) {
    return { ...base, reason: `Refunds can be asked for within ${refunds.windowDays} days of buying.` };
  }

  if (refunds.softwareOnlyIfNotDownloaded && order.items.some((i) => i.type === PRODUCT_TYPES.SOFTWARE)) {
    const downloads = await downloadsCollection();
    const softwareIds = order.items.filter((i) => i.type === PRODUCT_TYPES.SOFTWARE).map((i) => i.productId);
    const downloaded = await downloads.findOne({ accountId: order.accountId, productId: { $in: softwareIds } });
    if (downloaded) return { ...base, reason: "Software that has been downloaded cannot be refunded under this shop's policy." };
  }

  const cap = refunds.mode === REFUND_MODES.FULL ? order.total : percentOf(order.total, refunds.partialPercent);
  const maxAmount = Math.max(0, Math.min(paid, cap - (order.refundedTotal ?? 0)));
  if (maxAmount <= 0) return { ...base, reason: "This order has already been refunded as far as the policy goes." };
  return { ...base, allowed: true, maxAmount };
}

/* ------------------------------------------------------------------ *
 * Buyers asking                                                       *
 * ------------------------------------------------------------------ */

export async function requestRefund(account, orderNumber, body) {
  const input = object(body);
  const orders = await ordersCollection();
  const order = await orders.findOne({ number: String(orderNumber), accountId: account._id });
  if (!order) throw notFound("No such order");
  const allowance = await refundAllowance(order);
  if (!allowance.allowed) throw new ValidationError(allowance.reason, "order", 409);

  const amount = input.amount === undefined || input.amount === null
    ? allowance.maxAmount
    : integer(input.amount, "amount", { min: 1, max: allowance.maxAmount });
  const reason = text(input.reason, "reason", { min: 10, max: 2000, multiline: true });

  const requests = await refundRequestsCollection();
  const open = await requests.findOne({ orderId: order._id, status: REFUND_REQUEST_STATUS.OPEN });
  if (open) throw new ValidationError("There is already a request open for this order. We will get back to you.", "order", 409);

  const doc = {
    orderId: order._id,
    orderNumber: order.number,
    accountId: account._id,
    amount,
    currency: order.currency,
    reason,
    status: REFUND_REQUEST_STATUS.OPEN,
    createdAt: new Date(),
  };
  await requests.insertOne(doc);
  return doc;
}

export async function requestsForOrder(orderId) {
  return (await refundRequestsCollection()).find({ orderId }).sort({ createdAt: -1 }).limit(20).toArray();
}

/* ------------------------------------------------------------------ *
 * The admin deciding                                                  *
 * ------------------------------------------------------------------ */

export async function listRefundRequests({ status = REFUND_REQUEST_STATUS.OPEN } = {}) {
  const requests = await refundRequestsCollection();
  const filter = Object.values(REFUND_REQUEST_STATUS).includes(status) ? { status } : {};
  return requests.find(filter).sort({ createdAt: -1 }).limit(200).toArray();
}

/**
 * Sends the refund to PayPal and records it. A lock field on the order makes
 * two clicks (or two admins) unable to refund the same order at once.
 */
export async function executeRefund(orderId, { amount, note, by, override = false }) {
  const orders = await ordersCollection();
  const locked = await orders.findOneAndUpdate(
    // The lock carries a time, so one left behind by a function that died mid refund clears itself.
    { _id: orderId, $or: [{ refundLock: null }, { refundLock: { $lt: new Date(Date.now() - 2 * 60_000) } }] },
    { $set: { refundLock: new Date() } },
    { returnDocument: "after" },
  );
  const order = locked?.value ?? locked;
  if (!order?._id) throw new HttpError(409, "busy", "A refund on this order is already going through. Refresh in a moment.");

  try {
    const remaining = order.total - (order.refundedTotal ?? 0);
    if (!order.paypal?.captureId || !PAID_STATUSES.includes(order.status) || remaining <= 0) {
      throw new ValidationError("This order has nothing left to refund", "order", 409);
    }
    const allowance = await refundAllowance(order);
    const ceiling = override ? remaining : allowance.maxAmount;
    if (ceiling <= 0) throw new ValidationError(allowance.reason || "The policy does not allow a refund here", "amount", 409);
    const value = integer(amount, "amount", { min: 1, max: ceiling });

    const n = (order.refunds?.length ?? 0) + 1;
    let result;
    try {
      result = await refundCapture(order.paypal.captureId, {
        amount: toDecimalString(value, order.currency),
        currency: order.currency,
        invoiceId: `${order.paypal.invoiceId}-R${n}`,
        note,
        requestId: `refund-${order._id}-${n}-${value}`,
      });
    } catch (error) {
      if (error instanceof PayPalError) {
        throw new ValidationError(`PayPal refused the refund: ${error.message}`, "amount", 502);
      }
      throw error;
    }
    const feeReturned = result?.seller_payable_breakdown?.paypal_fee?.value
      ? Math.round(Number(result.seller_payable_breakdown.paypal_fee.value) * 10 ** decimalsOf(order.currency))
      : 0;
    return await recordRefund(order, { amount: value, feeReturned, paypalRefundId: result.id, by, reason: note ?? "" });
  } finally {
    await orders.updateOne({ _id: order._id }, { $unset: { refundLock: "" } });
  }
}

export async function decideRefundRequest(id, body, { by }) {
  const input = object(body);
  const approve = boolean(input.approve, "approve");
  const note = text(input.note, "note", { max: 255 });
  const requests = await refundRequestsCollection();
  const request = await requests.findOne({ _id: objectId(id) });
  if (!request) throw notFound("No such request");
  if (request.status !== REFUND_REQUEST_STATUS.OPEN) throw new ValidationError("That request was already decided", "id", 409);

  let order = null;
  if (approve) {
    const amount = input.amount === undefined ? request.amount : input.amount;
    order = await executeRefund(request.orderId, { amount, note, by, override: input.override === true });
  }
  await requests.updateOne(
    { _id: request._id },
    { $set: { status: approve ? REFUND_REQUEST_STATUS.APPROVED : REFUND_REQUEST_STATUS.DECLINED, decidedAt: new Date(), decidedBy: by, note } },
  );
  return { request: { ...request, status: approve ? "approved" : "declined", note }, order };
}
