import { test } from "node:test";
import assert from "node:assert/strict";

// A throwaway connection string, so the key derivation has something to work with. Nothing connects to it.
process.env.MONGODB_URI ??= "mongodb://localhost:1/unit-tests";

const { parseMajor, toDecimalString, formatMoney } = await import("../../shared/money.js");
const { seal, open, describeSecret } = await import("../src/lib/secretBox.js");
const { generateSecret, verifyTotp } = await import("../src/lib/totp.js");
const { link, imageUrl, text, ValidationError } = await import("../src/lib/validate.js");
const { rejectOperatorKeys, sameOriginWrites } = await import("../src/lib/security.js");
const { assertUsablePassword, hashPassword, verifyPassword } = await import("../src/lib/password.js");
const { splitVat } = await import("../src/services/ledger.js");

test("money: parses only plain decimals, in minor units", () => {
  assert.equal(parseMajor("19.99", "USD"), 1999);
  assert.equal(parseMajor("19.9", "USD"), 1990);
  assert.equal(parseMajor("1500", "JPY"), 1500);
  assert.equal(parseMajor("15.5", "JPY"), null);
  assert.equal(parseMajor("1e3", "USD"), null);
  assert.equal(parseMajor("-5", "USD"), null);
  assert.equal(parseMajor("12.345", "USD"), null);
  assert.equal(toDecimalString(1999, "USD"), "19.99");
  assert.equal(toDecimalString(5, "PHP"), "0.05");
  assert.equal(toDecimalString(1500, "JPY"), "1500");
  assert.match(formatMoney(1999, "USD", "en-US"), /19\.99/);
});

test("secret box: round trips, and refuses tampering", () => {
  const sealed = seal("paypal-secret-value");
  assert.notEqual(sealed, "paypal-secret-value");
  assert.equal(open(sealed), "paypal-secret-value");
  const parts = sealed.split(".");
  parts[3] = Buffer.from("tampered").toString("base64url");
  assert.equal(open(parts.join(".")), null);
  assert.deepEqual(describeSecret(sealed), { saved: true, readable: true, hint: "…alue" });
  assert.equal(describeSecret("").saved, false);
});

test("totp: accepts the current code once, refuses replays", async () => {
  const { createHmac } = await import("node:crypto");
  const secret = generateSecret();
  // Work out the current code the same way an authenticator app does.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2)));
  const step = Math.floor(Date.now() / 30_000);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[19] & 0xf;
  const code = String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");

  const matched = verifyTotp(secret, code);
  assert.equal(matched, step);
  assert.equal(verifyTotp(secret, code, { lastStep: matched }), null, "the same code cannot be used twice");
  assert.equal(verifyTotp(secret, "000000x"), null);
});

test("validation: links and images refuse script schemes", () => {
  assert.equal(link("/shop", "href"), "/shop");
  assert.equal(link("https://example.com/a", "href"), "https://example.com/a");
  assert.throws(() => link("javascript:alert(1)", "href"), ValidationError);
  assert.throws(() => link("//evil.example", "href"), ValidationError);
  assert.throws(() => imageUrl("http://insecure.example/x.png", "img"), ValidationError);
  assert.throws(() => imageUrl("data:image/png;base64,AAAA", "img"), ValidationError);
  assert.throws(() => text({ $ne: null }, "email"), ValidationError, "objects are never text");
  assert.equal(text("  a\u0000b  ", "name"), "ab");
});

test("passwords: hash, verify, and refuse weak ones", async () => {
  const hash = await hashPassword("correct horse battery");
  assert.ok(await verifyPassword("correct horse battery", hash));
  assert.ok(!(await verifyPassword("wrong", hash)));
  assert.ok(!(await verifyPassword("x", "garbage")));
  assert.throws(() => assertUsablePassword("short"), ValidationError);
  assert.throws(() => assertUsablePassword("mypassword123"), ValidationError);
  assert.throws(() => assertUsablePassword("aaaaaaaaaaaa"), ValidationError);
});

test("operator keys: a body with $ or dotted keys is refused", () => {
  const run = (body) => {
    let result;
    rejectOperatorKeys({ body }, {}, (error) => (result = error ?? "ok"));
    return result;
  };
  assert.equal(run({ email: "a@b.co", nested: { list: [{ ok: 1 }] } }), "ok");
  assert.equal(run({ email: { $ne: null } }).status, 400);
  assert.equal(run({ "a.b": 1 }).status, 400);
  assert.equal(run({ list: [{ $where: "1" }] }).status, 400);
  assert.equal(run(JSON.parse('{"__proto__": {"admin": true}}')).status, 400);
});

test("csrf: writes from another site are refused", () => {
  const guard = sameOriginWrites({ exempt: ["/api/checkout/webhook"] });
  const run = (req) => {
    let result;
    guard({ method: "POST", path: "/api/account/profile", headers: {}, ...req }, {}, (error) => (result = error ?? "ok"));
    return result;
  };
  assert.equal(run({ headers: { "sec-fetch-site": "same-origin" } }), "ok");
  assert.equal(run({ headers: { "sec-fetch-site": "cross-site" } }).status, 403);
  assert.equal(run({ headers: { "sec-fetch-site": "same-site" } }).status, 403);
  assert.equal(run({ headers: { origin: "https://shop.example", host: "shop.example" } }), "ok");
  assert.equal(run({ headers: { origin: "https://evil.example", host: "shop.example" } }).status, 403);
  assert.equal(run({ path: "/api/checkout/webhook", headers: { "sec-fetch-site": "cross-site" } }), "ok");
  assert.equal(run({ method: "GET", headers: { "sec-fetch-site": "cross-site" } }), "ok");
});

test("vat: 112 inclusive is 100 net and 12 VAT; non-VAT has none", () => {
  assert.deepEqual(splitVat(11200, "vat"), { net: 10000, vat: 1200 });
  assert.deepEqual(splitVat(11200, "non-vat"), { net: 11200, vat: 0 });
});
