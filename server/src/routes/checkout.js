import { Router, raw } from "express";
import { LIMITS } from "../config/limits.js";
import { ORDER_KINDS } from "../../../shared/constants.js";
import { dbLimit, memoryLimit } from "../lib/rateLimit.js";
import { optionalAccount, requireAccount } from "../lib/guards.js";
import { HttpError, notFound } from "../lib/validate.js";
import { buyerOrder } from "../services/orders.js";
import { captureFor, handleWebhookEvent, startDonation, startPurchase } from "../services/checkout.js";
import { verifyWebhook } from "../services/paypal.js";

/**
 * /api/checkout: creating and capturing PayPal orders, for purchases and
 * donations, and PayPal's webhook.
 */

export const WEBHOOK_PATH = "/api/checkout/webhook";

const router = Router();

const checkoutLimit = dbLimit({ name: "checkout", ...LIMITS.checkoutPer15Min });
const donationLimit = dbLimit({ name: "donation", ...LIMITS.donationsPer15Min });

router.post("/orders", requireAccount, checkoutLimit, async (req, res) => {
  res.status(201).json({ ok: true, ...(await startPurchase(req.account, req.body)) });
});

router.post("/orders/:orderId/capture", requireAccount, checkoutLimit, async (req, res) => {
  const order = await captureFor({ account: req.account, orderId: req.params.orderId, kind: ORDER_KINDS.PURCHASE });
  if (!order) throw notFound("No such order");
  res.json({ ok: true, order: buyerOrder(order) });
});

router.post("/donations", optionalAccount, donationLimit, async (req, res) => {
  res.status(201).json({ ok: true, ...(await startDonation(req.account ?? null, req.body)) });
});

router.post("/donations/:orderId/capture", optionalAccount, donationLimit, async (req, res) => {
  const order = await captureFor({ account: req.account ?? null, orderId: req.params.orderId, kind: ORDER_KINDS.DONATION });
  if (!order) throw notFound("No such donation");
  res.json({ ok: true, status: order.status, number: order.number });
});

/**
 * PayPal's webhook. The body is read raw, because PayPal's signature check
 * needs the exact bytes, and the event is only acted on once PayPal itself
 * has confirmed the signature. Anything else gets a 400 and is dropped.
 */
router.post(
  "/webhook",
  memoryLimit({ name: "webhook", ...LIMITS.webhookPerMinute }),
  raw({ type: "*/*", limit: "256kb" }),
  async (req, res) => {
    const text = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    let event;
    try {
      event = JSON.parse(text);
    } catch {
      throw new HttpError(400, "invalid_json", "Not JSON");
    }
    if (!(await verifyWebhook(req.headers, text))) throw new HttpError(400, "bad_signature", "Signature not verified");
    const result = await handleWebhookEvent(event);
    res.json({ ok: true, result });
  },
);

export default router;
