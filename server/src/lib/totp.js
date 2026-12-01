import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Time based one time passwords (RFC 6238), for the admin's second factor.
 *
 * Thirty second steps, six digits, SHA-1: the settings every authenticator
 * app (Google Authenticator, Aegis, 1Password, Authy) assumes when it scans
 * an otpauth:// link. One step either side is accepted to allow for a phone
 * clock that has drifted, and a code that was already used is refused, so a
 * code read over someone's shoulder cannot be replayed in the same minute.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;

export function generateSecret() {
  const bytes = randomBytes(20);
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  let out = "";
  for (let index = 0; index + 5 <= bits.length; index += 5) out += ALPHABET[Number.parseInt(bits.slice(index, index + 5), 2)];
  return out;
}

function base32Decode(secret) {
  const clean = secret.replace(/=+$/, "").toUpperCase();
  let bits = "";
  for (const char of clean) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) throw new Error("Not base32");
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let index = 0; index + 8 <= bits.length; index += 8) bytes.push(Number.parseInt(bits.slice(index, index + 8), 2));
  return Buffer.from(bytes);
}

function codeAt(secret, counter) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0xf;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** DIGITS).padStart(DIGITS, "0");
}

/**
 * Checks a code. Returns the step it matched (to be stored as the last used
 * one) or null. `lastStep` is the step of the previous accepted code.
 */
export function verifyTotp(secret, code, { lastStep = -1, now = Date.now() } = {}) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code.replace(/\s/g, ""))) return null;
  const clean = Buffer.from(code.replace(/\s/g, ""));
  const current = Math.floor(now / 1000 / STEP_SECONDS);
  for (const step of [current - 1, current, current + 1]) {
    if (step <= lastStep) continue;
    const expected = Buffer.from(codeAt(secret, step));
    if (timingSafeEqual(expected, clean)) return step;
  }
  return null;
}

export function otpauthUri({ secret, account, issuer }) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: String(DIGITS), period: String(STEP_SECONDS) });
  return `otpauth://totp/${label}?${params.toString()}`;
}
