import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import env from "../config/env.js";

/**
 * Encryption for the secrets the admin types in: the PayPal client secret and
 * the UploadThing token.
 *
 * The deploy only has one environment variable, so the key is derived from
 * it: HKDF-SHA256 over MONGODB_URI. What that buys is specific. A copy of the
 * database on its own (a backup, a dump, an export someone left in a bucket)
 * does not hand out the payment keys, because the connection string is not in
 * the database. Anyone who holds the connection string can of course read the
 * data directly, so this is not a defence against that, and it does not try to
 * be. Keep MONGODB_URI secret and scoped to this one database.
 *
 * One side effect worth knowing: rotating the database password changes the
 * URI and therefore the key. The admin page then shows the saved secrets as
 * unreadable and asks for them again. Nothing breaks silently.
 *
 * Format: v1.<iv>.<tag>.<ciphertext>, each part base64url. AES-256-GCM, so a
 * tampered value fails to decrypt instead of decrypting to garbage.
 */

const VERSION = "v1";

let cachedKey = null;
let keySource = null;

function key() {
  if (!env.mongo.configured) throw new Error("MONGODB_URI is not set, so there is no key to encrypt with");
  if (cachedKey && keySource === env.mongo.uri) return cachedKey;
  cachedKey = Buffer.from(hkdfSync("sha256", env.mongo.uri, "storefront.secretbox", "settings-secrets-v1", 32));
  keySource = env.mongo.uri;
  return cachedKey;
}

/** A second key from the same root, for things that need a stable salt (hashing IP addresses). */
export function derivedKey(purpose) {
  if (!env.mongo.configured) return Buffer.from("not-configured");
  return Buffer.from(hkdfSync("sha256", env.mongo.uri, "storefront.derived", purpose, 32));
}

export function seal(plaintext) {
  if (typeof plaintext !== "string" || plaintext === "") return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), body.toString("base64url")].join(".");
}

/**
 * The plaintext, or null when the value cannot be opened (wrong key after a
 * URI change, or tampering). Never throws, so a bad value reads as "not set".
 */
export function open(sealed) {
  if (typeof sealed !== "string" || sealed === "") return null;
  const parts = sealed.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) return null;
  try {
    const [, iv, tag, body] = parts.map((part, index) => (index === 0 ? part : Buffer.from(part, "base64url")));
    const decipher = createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** For the admin page: never the value, only whether there is one and whether it opens. */
export function describeSecret(sealed) {
  if (typeof sealed !== "string" || sealed === "") return { saved: false, readable: false, hint: "" };
  const plain = open(sealed);
  if (plain === null) return { saved: true, readable: false, hint: "" };
  return { saved: true, readable: true, hint: plain.length > 8 ? `…${plain.slice(-4)}` : "" };
}
