import { randomUUID } from "node:crypto";
import { ensureIndexes, ordersCollection, productsCollection } from "../db/collections.js";
import {
  FULFILLMENT_STATUS,
  ORDER_KINDS,
  ORDER_STATUS,
  PAID_STATUSES,
  PRODUCT_TYPES,
} from "../../../shared/constants.js";
import { decimalsOf, toDecimalString } from "../../../shared/money.js";
import { SIZES } from "../config/limits.js";
import { HttpError, ValidationError, array, boolean, integer, object, objectId, text } from "../lib/validate.js";
import { sanitizeAddress, updateProfile } from "./accountAuth.js";
import { effectivePrice } from "./catalog.js";
import { randomOrderNumber } from "./counters.js";
import { issueInvoice } from "./invoicing.js";
import { postCapturedOrder, postRefund } from "./ledger.js";
import { PayPalError, captureOrder, createOrder, environment, firstCapture, getOrder } from "./paypal.js";
import { readAllSettings } from "./settings.js";

/**
 * Buying things, and donating.
 *
 * The browser sends product ids and quantities, nothing else. Every price,
 * the shipping and the total are worked out here from the database, and the
 * PayPal order is created with those numbers. When PayPal reports the
 * capture, the amount and currency it took are compared to what was asked
 * for, and an order that does not match is marked denied instead of paid.
 *
 * Settling an order is one conditional update (created -> completed), so the
 * capture route and the webhook can both arrive for the same order and only
 * one of them writes the invoice and the ledger entry.
 */

const ABANDON_AFTER_MS = 7 * 24 * 3_600_000;

/* ------------------------------------------------------------------ *
 * Ownership                                                           *
 * ------------------------------------------------------------------ */

/**
 * Ownership only counts orders made in the PayPal environment the shop is
 * running in now, so a sandbox test purchase does not keep granting a
 * download after the shop goes live.
 */
export async function ownedProductIds(accountId) {
  const orders = await ordersCollection();
  const rows = await orders
    .find({ accountId, kind: ORDER_KINDS.PURCHASE, status: { $in: PAID_STATUSES }, "paypal.environment": await environment() }, { projection: { "items.productId": 1, "items.type": 1 } })
    .toArray();
  const ids = new Set();
  for (const order of rows) for (const item of order.items) if (item.type === PRODUCT_TYPES.SOFTWARE) ids.add(item.productId.toString());
  return ids;
}

/** The paid order through which this account owns a software product, or null. */
export async function ownershipOrder(accountId, productId) {
  const orders = await ordersCollection();
  return orders.findOne(
    { accountId, kind: ORDER_KINDS.PURCHASE, status: { $in: PAID_STATUSES }, "items.productId": productId, "paypal.environment": await environment() },
    { sort: { capturedAt: 1 } },
  );
}

/* ------------------------------------------------------------------ *
 * Pricing a cart                                                      *
 * ------------------------------------------------------------------ */

function parseLines(input) {
  const seen = new Map();
  for (const [index, raw] of array(input, "items", { max: SIZES.cartLines }).entries()) {
    const line = object(raw, `items.${index}`);
    const id = objectId(line.productId, `items.${index}.productId`);
    const quantity = integer(line.quantity, `items.${index}.quantity`, { min: 1, max: SIZES.quantityMax });
    const key = id.toString();
    seen.set(key, { id, quantity: Math.min(SIZES.quantityMax, (seen.get(key)?.quantity ?? 0) + quantity) });
  }
  if (seen.size === 0) throw new ValidationError("The cart is empty", "items");
  return [...seen.values()];
}

/**
 * The priced cart, from the database. Used for the checkout page's summary
 * and again, from scratch, when the order is created.
 */
export async function priceCart(rawLines, account) {
  const settings = await readAllSettings();
  const lines = parseLines(rawLines);
  const products = await (await productsCollection()).find({ _id: { $in: lines.map((l) => l.id) }, active: true }).toArray();
  const byId = new Map(products.map((p) => [p._id.toString(), p]));
  const hiddenCategories = new Set(settings.navigation.categories.filter((c) => !c.visible).map((c) => c.slug));
  const owned = account ? await ownedProductIds(account._id) : new Set();

  const items = [];
  const problems = [];
  for (const line of lines) {
    const product = byId.get(line.id.toString());
    if (!product || hiddenCategories.has(product.category)) {
      problems.push({ productId: line.id.toString(), message: "This item is no longer for sale and was taken out." });
      continue;
    }
    if (product.type === PRODUCT_TYPES.SOFTWARE) {
      if (!product.versions?.some((v) => v.file?.key)) {
        problems.push({ productId: line.id.toString(), message: `${product.name} has no download yet, so it cannot be bought.` });
        continue;
      }
      if (owned.has(product._id.toString())) {
        problems.push({ productId: line.id.toString(), message: `You already own ${product.name}. It is in your downloads.` });
        continue;
      }
    }
    // Software is one licence per account, whatever the cart said.
    const quantity = product.type === PRODUCT_TYPES.SOFTWARE ? 1 : line.quantity;
    if (product.type === PRODUCT_TYPES.PHYSICAL && product.stock !== null && product.stock < quantity) {
      problems.push({
        productId: line.id.toString(),
        message: product.stock === 0 ? `${product.name} is out of stock.` : `Only ${product.stock} of ${product.name} left.`,
      });
      continue;
    }
    const price = effectivePrice(product);
    items.push({
      productId: product._id,
      slug: product.slug,
      name: product.name,
      type: product.type,
      quantity,
      unitPrice: price.amount,
      version: product.type === PRODUCT_TYPES.SOFTWARE ? product.currentVersion : null,
      image: product.images?.[0]?.url ?? "",
    });
  }

  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const needsShipping = items.some((item) => item.type === PRODUCT_TYPES.PHYSICAL);
  const { shippingFlat, freeShippingOver } = settings.store;
  const shipping = needsShipping && !(freeShippingOver > 0 && subtotal >= freeShippingOver) ? shippingFlat : 0;

  return { items, problems, subtotal, shipping, total: subtotal + shipping, needsShipping, currency: settings.store.currency };
}

/* ------------------------------------------------------------------ *
 * Is the shop taking money                                            *
 * ------------------------------------------------------------------ */

async function assertCheckoutOpen({ donation = false } = {}) {
  const settings = await readAllSettings();
  if (!donation && (!settings.visibility.checkout || !settings.visibility.shop)) {
    throw new HttpError(503, "checkout_closed", "Checkout is closed for maintenance right now.");
  }
  if (donation && !settings.donations.enabled) throw new HttpError(404, "not_found", "Donations are not open.");
  if (!settings.paypal.enabled) throw new HttpError(503, "payments_off", "Payments are not switched on yet.");
  return settings;
}

/* ------------------------------------------------------------------ *
 * Creating orders                                                     *
 * ------------------------------------------------------------------ */

async function insertOrder(doc) {
  const orders = await ordersCollection();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const number = randomOrderNumber();
    try {
      const result = await orders.insertOne({ ...doc, number });
      return { ...doc, number, _id: result.insertedId };
    } catch (error) {
      if (error?.code !== 11000 || !String(error.message).includes("number")) throw error;
    }
  }
  throw new Error("Could not find a free order number");
}

export async function startPurchase(account, body) {
  await ensureIndexes();
  const settings = await assertCheckoutOpen();
  const input = object(body);
  const cart = await priceCart(input.items, account);
  if (cart.problems.length) {
    throw Object.assign(new ValidationError(cart.problems[0].message, "items", 409), { problems: cart.problems });
  }
  if (cart.items.length === 0) throw new ValidationError("The cart is empty", "items");
  if (cart.total <= 0) throw new ValidationError("There is nothing to pay for", "items");

  let shippingAddress = null;
  if (cart.needsShipping) {
    shippingAddress = sanitizeAddress(input.shippingAddress, "shippingAddress", { required: true });
  }

  const currency = cart.currency;
  const invoiceId = randomUUID();
  const env = await environment();
  const draft = {
    kind: ORDER_KINDS.PURCHASE,
    accountId: account._id,
    buyer: { name: account.name, email: account.email },
    items: cart.items,
    currency,
    subtotal: cart.subtotal,
    shipping: cart.shipping,
    total: cart.total,
    shippingAddress,
    status: ORDER_STATUS.CREATED,
    fulfillment: { status: cart.needsShipping ? FULFILLMENT_STATUS.UNFULFILLED : FULFILLMENT_STATUS.NOT_REQUIRED, carrier: "", tracking: "", updatedAt: null },
    paypal: { invoiceId, environment: env },
    invoice: null,
    refunds: [],
    refundedTotal: 0,
    createdAt: new Date(),
    abandonAt: new Date(Date.now() + ABANDON_AFTER_MS),
  };
  const order = await insertOrder(draft);

  if (input.saveAddress === true && shippingAddress) {
    await updateProfile(account, { address: shippingAddress });
  }

  const paypalOrder = await createOrder({
    invoiceId,
    customId: order._id.toString(),
    description: `${settings.store.name} order ${order.number}`,
    currency,
    items: cart.items.map((item) => ({
      name: item.version ? `${item.name} ${item.version}` : item.name,
      quantity: item.quantity,
      unitAmount: toDecimalString(item.unitPrice, currency),
      category: item.type === PRODUCT_TYPES.SOFTWARE ? "DIGITAL_GOODS" : "PHYSICAL_GOODS",
      sku: item.slug,
    })),
    itemTotal: toDecimalString(cart.subtotal, currency),
    shipping: toDecimalString(cart.shipping, currency),
    total: toDecimalString(cart.total, currency),
    brandName: settings.store.name,
    shippingAddress,
  });

  await (await ordersCollection()).updateOne({ _id: order._id }, { $set: { "paypal.orderId": paypalOrder.id } });
  return { orderId: paypalOrder.id, number: order.number };
}

export async function startDonation(account, body) {
  await ensureIndexes();
  const settings = await assertCheckoutOpen({ donation: true });
  const input = object(body);
  const { minimum, maximum } = settings.donations;
  const amount = integer(input.amount, "amount", { min: minimum, max: maximum });
  const name = text(input.name, "name", { max: 60 });
  const message = text(input.message, "message", { max: 280 });
  const showOnWall = boolean(input.showOnWall, "showOnWall", { fallback: false }) && name !== "";
  const currency = settings.store.currency;
  const invoiceId = randomUUID();

  const order = await insertOrder({
    kind: ORDER_KINDS.DONATION,
    accountId: account?._id ?? null,
    buyer: { name: name || account?.name || "", email: account?.email ?? "" },
    donation: { name, message, showOnWall },
    items: [{ productId: null, name: "Donation", type: "donation", quantity: 1, unitPrice: amount }],
    currency,
    subtotal: amount,
    shipping: 0,
    total: amount,
    shippingAddress: null,
    status: ORDER_STATUS.CREATED,
    fulfillment: { status: FULFILLMENT_STATUS.NOT_REQUIRED },
    paypal: { invoiceId, environment: await environment() },
    invoice: null,
    refunds: [],
    refundedTotal: 0,
    createdAt: new Date(),
    abandonAt: new Date(Date.now() + ABANDON_AFTER_MS),
  });

  const value = toDecimalString(amount, currency);
  const paypalOrder = await createOrder({
    invoiceId,
    customId: order._id.toString(),
    description: `Donation to ${settings.store.name}`,
    currency,
    items: [{ name: "Donation", quantity: 1, unitAmount: value, category: "DONATION" }],
    itemTotal: value,
    shipping: toDecimalString(0, currency),
    total: value,
    brandName: settings.store.name,
    shippingAddress: null,
  });
  await (await ordersCollection()).updateOne({ _id: order._id }, { $set: { "paypal.orderId": paypalOrder.id } });
  return { orderId: paypalOrder.id, number: order.number };
}

/* ------------------------------------------------------------------ *
 * Capturing and settling                                              *
 * ------------------------------------------------------------------ */

export function checkPayPalOrderId(orderId) {
  if (typeof orderId !== "string" || !/^[A-Z0-9]{8,32}$/.test(orderId)) {
    throw new ValidationError("That order id is not valid", "orderId");
  }
  return orderId;
}

async function captureAtPayPal(orderId) {
  try {
    return await captureOrder(orderId);
  } catch (error) {
    if (error instanceof PayPalError && error.issue === "ORDER_ALREADY_CAPTURED") return getOrder(orderId);
    if (error instanceof PayPalError && error.issue === "INSTRUMENT_DECLINED") {
      throw new ValidationError("PayPal declined that payment method. Try another one.", "payment", 402);
    }
    throw error;
  }
}

/**
 * The buyer is back from PayPal's window. A purchase has to belong to the
 * signed in account; a donation may have been made without one.
 */
export async function captureFor({ account, orderId, kind }) {
  checkPayPalOrderId(orderId);
  const orders = await ordersCollection();
  const filter = { "paypal.orderId": orderId, kind };
  if (kind === ORDER_KINDS.PURCHASE) filter.accountId = account._id;
  const stored = await orders.findOne(filter);
  if (!stored) return null;
  if (stored.status !== ORDER_STATUS.CREATED && stored.status !== ORDER_STATUS.PENDING) return stored;
  return settle(stored, await captureAtPayPal(orderId));
}

export async function settle(stored, paypalOrder) {
  const orders = await ordersCollection();
  const capture = firstCapture(paypalOrder);
  const expected = toDecimalString(stored.total, stored.currency);
  const unit = paypalOrder?.purchase_units?.[0];
  const matches =
    capture &&
    capture.amount?.value === expected &&
    capture.amount?.currency_code === stored.currency &&
    (unit?.custom_id ?? capture.custom_id) === stored._id.toString();

  if (capture && !matches) {
    console.error("[checkout] capture does not match the order", stored.number);
    await orders.updateOne({ _id: stored._id }, { $set: { status: ORDER_STATUS.DENIED, problem: "amount_mismatch", updatedAt: new Date() } });
    return { ...stored, status: ORDER_STATUS.DENIED };
  }

  const status = capture?.status;
  if (status === "COMPLETED") {
    const breakdown = capture.seller_receivable_breakdown;
    const feeMinor = breakdown?.paypal_fee?.value ? toMinor(breakdown.paypal_fee.value, stored.currency) : 0;
    const now = new Date();
    const result = await orders.findOneAndUpdate(
      { _id: stored._id, status: { $in: [ORDER_STATUS.CREATED, ORDER_STATUS.PENDING] } },
      {
        $set: {
          status: ORDER_STATUS.COMPLETED,
          capturedAt: now,
          updatedAt: now,
          "paypal.captureId": capture.id,
          "paypal.payerId": paypalOrder?.payer?.payer_id ?? null,
          "paypal.payerEmail": paypalOrder?.payer?.email_address ?? null,
          "paypal.fee": feeMinor,
        },
        $unset: { abandonAt: "" },
      },
      { returnDocument: "after" },
    );
    const updated = result?.value ?? result;
    if (!updated?._id) return orders.findOne({ _id: stored._id });

    // From here on, only the caller that moved the order to completed runs.
    await takeStock(updated);
    // A sandbox order is a test: no invoice number is used up and nothing goes in the books.
    if (updated.paypal?.environment !== "live") return updated;
    const invoice = await issueInvoice(updated);
    const withInvoice = invoice ? { ...updated, invoice } : updated;
    try {
      await postCapturedOrder(withInvoice);
    } catch (error) {
      // The sale stands either way. A missing ledger row is a gap the admin can fill by hand.
      console.error("[checkout] ledger entry not written for", updated.number, error?.message ?? error);
    }
    return withInvoice;
  }

  if (status === "PENDING") {
    await orders.updateOne(
      { _id: stored._id, status: ORDER_STATUS.CREATED },
      { $set: { status: ORDER_STATUS.PENDING, "paypal.captureId": capture.id, updatedAt: new Date() } },
    );
    return { ...stored, status: ORDER_STATUS.PENDING };
  }

  if (status === "DECLINED" || status === "FAILED") {
    await orders.updateOne(
      { _id: stored._id, status: { $in: [ORDER_STATUS.CREATED, ORDER_STATUS.PENDING] } },
      { $set: { status: ORDER_STATUS.DENIED, updatedAt: new Date() } },
    );
    return { ...stored, status: ORDER_STATUS.DENIED };
  }

  return stored;
}

function toMinor(value, currency) {
  return Math.round(Number(value) * 10 ** decimalsOf(currency));
}

/**
 * Takes physical stock down. Stock is checked when the order is created but
 * not reserved, so two buyers can race for the last one; the second capture
 * then flags the order as oversold for the admin rather than failing a
 * payment that already went through.
 */
async function takeStock(order) {
  const products = await productsCollection();
  let oversold = false;
  for (const item of order.items) {
    if (item.type !== PRODUCT_TYPES.PHYSICAL) continue;
    const result = await products.updateOne(
      { _id: item.productId, stock: { $ne: null, $gte: item.quantity } },
      { $inc: { stock: -item.quantity } },
    );
    if (result.matchedCount === 0) {
      const product = await products.findOne({ _id: item.productId }, { projection: { stock: 1 } });
      if (product && product.stock !== null) oversold = true;
    }
  }
  if (oversold) await (await ordersCollection()).updateOne({ _id: order._id }, { $set: { oversold: true } });
}

/* ------------------------------------------------------------------ *
 * Webhooks                                                            *
 * ------------------------------------------------------------------ */

function captureIdFromRefund(resource) {
  const up = (resource?.links ?? []).find((link) => link?.rel === "up");
  const match = typeof up?.href === "string" ? up.href.match(/\/captures\/([A-Z0-9]+)/) : null;
  return match ? match[1] : null;
}

/** One verified PayPal event. Unknown types are acknowledged and ignored. */
export async function handleWebhookEvent(event) {
  const type = event?.event_type;
  const resource = event?.resource ?? {};
  const orders = await ordersCollection();

  if (type === "PAYMENT.CAPTURE.COMPLETED" || type === "PAYMENT.CAPTURE.DENIED" || type === "PAYMENT.CAPTURE.PENDING") {
    const orderId = resource?.supplementary_data?.related_ids?.order_id;
    if (typeof orderId !== "string") return "no_order";
    const stored = await orders.findOne({ "paypal.orderId": orderId });
    if (!stored) return "unknown_order";
    if (stored.status !== ORDER_STATUS.CREATED && stored.status !== ORDER_STATUS.PENDING) return "settled";
    await settle(stored, await getOrder(orderId));
    return "settled";
  }

  if (type === "PAYMENT.CAPTURE.REFUNDED" || type === "PAYMENT.CAPTURE.REVERSED") {
    // A refund made in the PayPal dashboard, or a chargeback. Ours are recorded when we make them.
    const captureId = type === "PAYMENT.CAPTURE.REVERSED" ? resource?.id : captureIdFromRefund(resource);
    const refundId = resource?.id;
    if (typeof captureId !== "string" || typeof refundId !== "string") return "no_capture";
    const stored = await orders.findOne({ "paypal.captureId": captureId });
    if (!stored) return "unknown_capture";
    if ((stored.refunds ?? []).some((r) => r.paypalRefundId === refundId)) return "known";
    const amount = toMinor(resource?.amount?.value ?? "0", stored.currency);
    if (!(amount > 0)) return "no_amount";
    const feeReturned = resource?.seller_payable_breakdown?.paypal_fee?.value
      ? toMinor(resource.seller_payable_breakdown.paypal_fee.value, stored.currency)
      : 0;
    await recordRefund(stored, { amount, feeReturned, paypalRefundId: refundId, by: type === "PAYMENT.CAPTURE.REVERSED" ? "chargeback" : "paypal" });
    return "recorded";
  }

  return "ignored";
}

/**
 * Puts a refund on the order and in the ledger. Guarded on the PayPal refund
 * id so the webhook echo of a refund we made ourselves is not counted twice.
 */
export async function recordRefund(order, { amount, feeReturned = 0, paypalRefundId, by, reason = "" }) {
  const orders = await ordersCollection();
  const entry = { paypalRefundId, amount, feeReturned, at: new Date(), by, reason };
  const result = await orders.findOneAndUpdate(
    { _id: order._id, "refunds.paypalRefundId": { $ne: paypalRefundId } },
    [
      {
        $set: {
          // $literal, so a reason that happens to start with "$" stays text and is not read as a field path.
          refunds: { $concatArrays: [{ $ifNull: ["$refunds", []] }, [{ $literal: entry }]] },
          refundedTotal: { $add: [{ $ifNull: ["$refundedTotal", 0] }, amount] },
          updatedAt: entry.at,
        },
      },
      {
        $set: {
          status: { $cond: [{ $gte: ["$refundedTotal", "$total"] }, ORDER_STATUS.REFUNDED, ORDER_STATUS.PARTIALLY_REFUNDED] },
        },
      },
    ],
    { returnDocument: "after" },
  );
  const updated = result?.value ?? result;
  if (!updated?._id) return null;
  if (updated.paypal?.environment !== "live") return updated;
  try {
    await postRefund(updated, { amount, feeReturned, refundId: paypalRefundId, by });
  } catch (error) {
    console.error("[checkout] refund ledger entry not written for", order.number, error?.message ?? error);
  }
  return updated;
}
