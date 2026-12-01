import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";

/**
 * The API end to end against a throwaway in-memory MongoDB: sign up and
 * sign in, the admin flow from the terminal script's function through the
 * forced password change, settings, products, and the defences that are
 * easy to break by accident (CSRF, operator injection, secrets leaking).
 *
 * PayPal and UploadThing are not called; nothing here needs their keys.
 */

let mongo;
let server;
let base;

before(async () => {
  // The first start on Windows can be slow while the fresh mongod binary is scanned.
  mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 90_000 } });
  process.env.MONGODB_URI = `${mongo.getUri()}storefront-test`;
  process.env.ADMIN_PATH = "/backroom-test";
  const { createApp } = await import("../src/app.js");
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  const { closeClient } = await import("../src/db/mongo.js");
  await closeClient();
  await mongo?.stop();
});

/** A tiny cookie keeping client, so each "browser" holds its own session. */
function browser({ gateway } = {}) {
  const jar = new Map();
  return async (method, path, body, headers = {}) => {
    if (gateway && path.startsWith("/api/admin")) headers = { "X-Admin-Gateway": gateway, ...headers };
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        "Sec-Fetch-Site": "same-origin",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const [name, value] = pair.split("=");
      if (value === "" || /Max-Age=0/.test(line)) jar.delete(name);
      else jar.set(name, value);
    }
    return { status: response.status, headers: response.headers, body: await response.json().catch(() => null) };
  };
}

test("health and public settings answer without leaking secrets", async () => {
  const visitor = browser();
  const health = await visitor("GET", "/api/health");
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { ok: true, database: true });

  const site = await visitor("GET", "/api/site");
  assert.equal(site.status, 200);
  assert.equal(site.body.settings.store.currency, "USD");
  assert.equal(site.body.settings.payments.enabled, false);
  assert.equal(site.body.settings.paypal, undefined, "the PayPal block is never public");
  assert.equal(site.body.settings.uploadthing, undefined);
  assert.equal(site.body.setup.hasAdmin, false);
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.equal(health.headers.get("x-powered-by"), null);
});

test("shopper: sign up, sign in, profile, and refusals", async () => {
  const shopper = browser();
  const weak = await shopper("POST", "/api/account/signup", { name: "Ana", email: "ana@example.com", password: "short" });
  assert.equal(weak.status, 400);
  assert.equal(weak.body.field, "password");

  const signup = await shopper("POST", "/api/account/signup", { name: "Ana", email: "ana@example.com", password: "a long and quiet river" });
  assert.equal(signup.status, 201);
  assert.equal(signup.body.account.email, "ana@example.com");
  assert.equal(signup.body.account.passwordHash, undefined);

  const dupe = await browser()("POST", "/api/account/signup", { name: "Ana", email: "ANA@example.com", password: "a second quiet river" });
  assert.equal(dupe.status, 409);

  const profile = await shopper("PUT", "/api/account/profile", {
    address: { fullName: "Ana Cruz", line1: "1 Mabini St", city: "Cebu", postalCode: "6000", country: "PH" },
  });
  assert.equal(profile.status, 200);
  assert.equal(profile.body.account.address.city, "Cebu");

  const injected = await browser()("POST", "/api/account/signin", { email: { $ne: null }, password: { $ne: null } });
  assert.equal(injected.status, 400, "operator objects are refused before any query");

  const wrong = await browser()("POST", "/api/account/signin", { email: "ana@example.com", password: "not the password" });
  assert.equal(wrong.status, 401);

  const fresh = browser();
  const signin = await fresh("POST", "/api/account/signin", { email: "ana@example.com", password: "a long and quiet river" });
  assert.equal(signin.status, 200);
  assert.equal((await fresh("GET", "/api/account/orders")).status, 200);

  const nobody = await browser()("GET", "/api/account/orders");
  assert.equal(nobody.status, 401);
});

test("csrf: a cross-site write is refused even with a session", async () => {
  const shopper = browser();
  await shopper("POST", "/api/account/signin", { email: "ana@example.com", password: "a long and quiet river" });
  const forged = await shopper("PUT", "/api/account/profile", { name: "Mallory" }, { "Sec-Fetch-Site": "cross-site" });
  assert.equal(forged.status, 403);
  const formPost = await shopper("PUT", "/api/account/profile", undefined, { "Content-Type": "application/x-www-form-urlencoded", "Content-Length": "4" });
  assert.ok([400, 415].includes(formPost.status));
});

test("admin: temporary password, forced change, settings, products", async () => {
  const { issueTemporaryPassword } = await import("../src/services/adminAuth.js");
  const { password } = await issueTemporaryPassword("owner");
  const admin = browser({ gateway: "/backroom-test" });

  assert.equal((await admin("GET", "/api/admin/settings")).status, 401);
  const login = await admin("POST", "/api/admin/login", { username: "owner", password });
  assert.equal(login.status, 200);
  assert.equal(login.body.admin.mustChangePassword, true);

  const blocked = await admin("GET", "/api/admin/settings");
  assert.equal(blocked.status, 403, "nothing opens until the temporary password is replaced");

  const changed = await admin("POST", "/api/admin/password", { currentPassword: password, newPassword: "lantern over the harbour" });
  assert.equal(changed.status, 200);

  const paypal = await admin("PUT", "/api/admin/settings/paypal", {
    environment: "sandbox",
    clientId: "AbcDEF123_client",
    clientSecret: "EFG456_secret_value",
    webhookId: "",
    enabled: true,
  });
  assert.equal(paypal.status, 200);
  assert.equal(paypal.body.settings.paypal.clientSecret.saved, true);
  assert.equal(JSON.stringify(paypal.body).includes("EFG456_secret_value"), false, "the secret never comes back");

  const { getDb } = await import("../src/db/mongo.js");
  const stored = await (await getDb()).collection("settings").findOne({ key: "paypal" });
  assert.match(stored.value.clientSecret, /^v1\./, "stored sealed, not in plain text");

  const site = await browser()("GET", "/api/site");
  assert.equal(site.body.settings.payments.clientId, "AbcDEF123_client");
  assert.equal(JSON.stringify(site.body).includes("EFG456"), false);

  const badLink = await admin("PUT", "/api/admin/settings/notice", { enabled: true, title: "Sale", body: "x", ctaLabel: "Go", ctaHref: "javascript:alert(1)" });
  assert.equal(badLink.status, 400);

  const product = await admin("POST", "/api/admin/products", {
    type: "physical",
    name: "Canvas tote",
    slug: "canvas-tote",
    category: "products",
    price: 2500,
    stock: 3,
    active: true,
  });
  assert.equal(product.status, 201);

  const list = await browser()("GET", "/api/products");
  assert.equal(list.body.total, 1);
  assert.equal(list.body.items[0].price, 2500);

  const quote = await browser()("POST", "/api/cart/quote", { items: [{ productId: product.body.product.id, quantity: 5 }] });
  assert.equal(quote.status, 200);
  assert.equal(quote.body.quote.items.length, 0, "more than the stock is not quoted");
  assert.match(quote.body.quote.problems[0].message, /Only 3/);

  const audit = await admin("GET", "/api/admin/audit");
  const actions = audit.body.entries.map((e) => e.action);
  assert.ok(actions.includes("admin.login"));
  assert.ok(actions.includes("settings.updated"));
  assert.equal(JSON.stringify(audit.body).includes("EFG456"), false, "the audit log holds field names, not values");
});

test("admin gateway: the admin API is invisible without the path", async () => {
  const outsider = browser();
  assert.equal((await outsider("GET", "/api/admin/session")).status, 404);
  assert.equal((await outsider("POST", "/api/admin/login", { username: "owner", password: "x" })).status, 404);
  const wrongPath = browser({ gateway: "/admin" });
  assert.equal((await wrongPath("GET", "/api/admin/session")).status, 404);

  assert.equal((await outsider("POST", "/api/gateway", { path: "/admin" })).body.match, false);
  assert.equal((await outsider("POST", "/api/gateway", { path: "/backroom-test" })).body.match, true);
  assert.equal((await outsider("POST", "/api/gateway", { path: { $ne: null } })).status, 400);

  const insider = browser({ gateway: "/backroom-test" });
  assert.equal((await insider("GET", "/api/admin/session")).status, 200);
  const site = await outsider("GET", "/api/site");
  assert.equal(site.body.viewer.adminPath, null, "the path is only told to a signed in admin");
});

test("maintenance: a closed shop answers 503 to visitors", async () => {
  const { writeSetting, readSetting } = await import("../src/services/settings.js");
  const current = await readSetting("visibility");
  await writeSetting("visibility", { ...current, shop: false }, { by: "test" });
  const visitor = await browser()("GET", "/api/products");
  assert.equal(visitor.status, 503);
  await writeSetting("visibility", { ...current, shop: true }, { by: "test" });
});

test("rate limit: sign in attempts are capped per address", async () => {
  const attacker = browser();
  let limited = false;
  for (let i = 0; i < 15; i += 1) {
    const r = await attacker("POST", "/api/account/signin", { email: `nobody${i}@example.com`, password: "whatever it is" });
    if (r.status === 429) {
      limited = true;
      break;
    }
  }
  assert.ok(limited, "the 11th attempt inside fifteen minutes is refused");
});
