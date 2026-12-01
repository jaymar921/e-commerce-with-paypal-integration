import { paypalCredentials } from "./settings.js";

/**
 * The PayPal REST calls the shop needs, over plain fetch.
 *
 * Orders v2 with intent CAPTURE. The server creates the order with amounts it
 * worked out itself, the buyer approves it in PayPal's window, and the server
 * captures it. The browser only ever holds an order id, so there is nothing
 * in it worth tampering with.
 *
 * Credentials come from the admin Payments tab, decrypted per call. The base
 * URL is one of two fixed hosts and never comes from input, so there is no
 * way to point the server's requests somewhere else.
 */

const HOSTS = Object.freeze({
  sandbox: "https://api-m.sandbox.paypal.com",
  live: "https://api-m.paypal.com",
});

export class PayPalError extends Error {
  constructor(message, { status = 0, issue = null, debugId = null } = {}) {
    super(message);
    this.name = "PayPalError";
    this.status = status;
    this.issue = issue;
    this.debugId = debugId;
  }
}

let tokenCache = null;

async function config() {
  const creds = await paypalCredentials();
  if (!creds.clientId || !creds.clientSecret) throw new PayPalError("PayPal is not set up yet", { status: 503, issue: "NOT_CONFIGURED" });
  return { ...creds, base: HOSTS[creds.environment] ?? HOSTS.sandbox };
}

async function accessToken(cfg) {
  const cacheKey = `${cfg.environment}:${cfg.clientId}:${cfg.clientSecret.length}`;
  if (tokenCache?.key === cacheKey && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.value;

  const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64");
  const response = await fetch(`${cfg.base}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.access_token) {
    throw new PayPalError("PayPal did not accept the client id and secret", { status: response.status, issue: "AUTH_FAILED" });
  }
  tokenCache = { key: cacheKey, value: payload.access_token, expiresAt: Date.now() + (Number(payload.expires_in) || 300) * 1000 };
  return tokenCache.value;
}

async function call(path, { method = "GET", body, rawBody, requestId } = {}) {
  const cfg = await config();
  const token = await accessToken(cfg);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=representation" };
  if (requestId) headers["PayPal-Request-Id"] = requestId;

  const response = await fetch(`${cfg.base}${path}`, {
    method,
    headers,
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
    signal: AbortSignal.timeout(20_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) tokenCache = null;
    throw new PayPalError(payload?.message ?? `PayPal answered ${response.status}`, {
      status: response.status,
      issue: payload?.details?.[0]?.issue ?? payload?.name ?? null,
      debugId: payload?.debug_id ?? null,
    });
  }
  return payload;
}

/** For the admin's "Test connection" button. */
export async function testCredentials() {
  const cfg = await config();
  tokenCache = null;
  await accessToken(cfg);
  return { environment: cfg.environment };
}

export async function environment() {
  return (await paypalCredentials()).environment;
}

/**
 * One purchase unit with an item breakdown. PayPal checks that the items add
 * up to the totals, which is a second check on our own arithmetic.
 */
export function createOrder({ invoiceId, customId, description, currency, items, itemTotal, shipping, total, brandName, shippingAddress }) {
  const unit = {
    reference_id: "default",
    invoice_id: invoiceId,
    custom_id: customId,
    description: description.slice(0, 127),
    amount: {
      currency_code: currency,
      value: total,
      breakdown: {
        item_total: { currency_code: currency, value: itemTotal },
        shipping: { currency_code: currency, value: shipping },
      },
    },
    items: items.map((item) => ({
      name: item.name.slice(0, 127),
      quantity: String(item.quantity),
      unit_amount: { currency_code: currency, value: item.unitAmount },
      category: item.category,
      sku: item.sku?.slice(0, 127),
    })),
  };
  if (shippingAddress) {
    unit.shipping = {
      name: { full_name: shippingAddress.fullName.slice(0, 300) },
      address: {
        address_line_1: shippingAddress.line1,
        address_line_2: shippingAddress.line2 || undefined,
        admin_area_2: shippingAddress.city,
        admin_area_1: shippingAddress.region || undefined,
        postal_code: shippingAddress.postalCode,
        country_code: shippingAddress.country,
      },
    };
  }
  return call("/v2/checkout/orders", {
    method: "POST",
    requestId: `create-${invoiceId}`,
    body: {
      intent: "CAPTURE",
      purchase_units: [unit],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: brandName.slice(0, 127),
            // The address was taken on our checkout page; PayPal shows it but does not let the buyer swap it.
            shipping_preference: shippingAddress ? "SET_PROVIDED_ADDRESS" : "NO_SHIPPING",
            user_action: "PAY_NOW",
          },
        },
      },
    },
  });
}

export function captureOrder(orderId) {
  return call(`/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, { method: "POST", requestId: `capture-${orderId}`, body: {} });
}

export function getOrder(orderId) {
  return call(`/v2/checkout/orders/${encodeURIComponent(orderId)}`);
}

export function refundCapture(captureId, { amount, currency, invoiceId, note, requestId }) {
  return call(`/v2/payments/captures/${encodeURIComponent(captureId)}/refund`, {
    method: "POST",
    requestId,
    body: {
      amount: { value: amount, currency_code: currency },
      invoice_id: invoiceId,
      note_to_payer: note ? note.slice(0, 255) : undefined,
    },
  });
}

/**
 * Asks PayPal whether a webhook really came from PayPal. The event goes back
 * as the raw text it arrived as, spliced in rather than parsed and written
 * out again, because re-serialising can change the bytes the signature
 * covers.
 */
export async function verifyWebhook(headers, rawEvent) {
  const { webhookId } = await paypalCredentials();
  if (!webhookId || typeof rawEvent !== "string" || rawEvent === "") return false;
  const pick = (name) => (typeof headers[name] === "string" ? headers[name] : "");
  const names = ["paypal-auth-algo", "paypal-cert-url", "paypal-transmission-id", "paypal-transmission-sig", "paypal-transmission-time"];
  if (names.some((name) => pick(name) === "")) return false;
  const envelope = JSON.stringify({
    auth_algo: pick("paypal-auth-algo"),
    cert_url: pick("paypal-cert-url"),
    transmission_id: pick("paypal-transmission-id"),
    transmission_sig: pick("paypal-transmission-sig"),
    transmission_time: pick("paypal-transmission-time"),
    webhook_id: webhookId,
  });
  const result = await call("/v1/notifications/verify-webhook-signature", {
    method: "POST",
    rawBody: `${envelope.slice(0, -1)},"webhook_event":${rawEvent}}`,
  });
  return result?.verification_status === "SUCCESS";
}

export function firstCapture(order) {
  return order?.purchase_units?.[0]?.payments?.captures?.[0] ?? null;
}
