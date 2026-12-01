import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { ValidationError } from "./validate.js";

/**
 * Password hashing for admins and shoppers.
 *
 * scrypt from node:crypto: memory hard, in the standard library, and no
 * native module to build on a serverless host. The stored string carries its
 * own parameters (scrypt$N$r$p$salt$hash), so the cost can be raised later
 * and old hashes still verify.
 */

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;
const PARAMS = Object.freeze({ N: 16_384, r: 8, p: 1 });
const MAXMEM = 64 * 1024 * 1024;

export const MIN_PASSWORD_LENGTH = 10;
export const MIN_ADMIN_PASSWORD_LENGTH = 14;
export const MAX_PASSWORD_LENGTH = 200;

function derive(password, salt, { N, r, p }) {
  return scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, { N, r, p, maxmem: MAXMEM });
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await derive(password, salt, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("hex"), derived.toString("hex")].join("$");
}

/** Never throws; a malformed stored value is just a wrong password. */
export async function verifyPassword(password, stored) {
  if (typeof password !== "string" || typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltHex, hashHex] = parts;
  const params = { N: Number(n), r: Number(r), p: Number(p) };
  if (![params.N, params.r, params.p].every(Number.isInteger)) return false;
  try {
    const expected = Buffer.from(hashHex, "hex");
    const actual = await derive(password, Buffer.from(saltHex, "hex"), params);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/** Whether a stored hash was made with weaker settings than today's, so it can be upgraded on sign in. */
export function needsRehash(stored) {
  const parts = typeof stored === "string" ? stored.split("$") : [];
  return parts.length !== 6 || Number(parts[1]) < PARAMS.N;
}

let dummyHashPromise = null;

/**
 * Spends the same time on a login for an unknown email or username as on a
 * real one, so a quick 401 cannot be used to find out who has an account.
 */
export async function burnTime(password) {
  dummyHashPromise ??= hashPassword(randomBytes(32).toString("hex"));
  await verifyPassword(typeof password === "string" ? password : "", await dummyHashPromise);
  return false;
}

const SAFE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** Four groups of five from an alphabet without 0/O/1/l/I. About 99 bits. */
export function generateTemporaryPassword({ groups = 4, size = 5 } = {}) {
  const length = groups * size;
  const limit = 256 - (256 % SAFE_ALPHABET.length);
  const chars = [];
  while (chars.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (chars.length === length) break;
      if (byte < limit) chars.push(SAFE_ALPHABET[byte % SAFE_ALPHABET.length]);
    }
  }
  const out = [];
  for (let index = 0; index < length; index += size) out.push(chars.slice(index, index + size).join(""));
  return out.join("-");
}

const OBVIOUS = ["password", "letmein", "changeme", "qwerty", "123456", "admin", "welcome", "iloveyou"];

/** What a chosen password has to clear. Length matters most, so it is the strict one. */
export function assertUsablePassword(password, { identity = "", field = "password", min = MIN_PASSWORD_LENGTH } = {}) {
  if (typeof password !== "string") throw new ValidationError("A password is required", field);
  const value = password.normalize("NFKC");
  if (value.length < min) throw new ValidationError(`Use at least ${min} characters`, field);
  if (value.length > MAX_PASSWORD_LENGTH) throw new ValidationError(`Use ${MAX_PASSWORD_LENGTH} characters or fewer`, field);
  if (value.trim() === "") throw new ValidationError("The password cannot be only spaces", field);
  const lowered = value.toLowerCase();
  const name = identity.split("@")[0].toLowerCase();
  if (name.length >= 3 && lowered.includes(name)) throw new ValidationError("Leave your name or email out of the password", field);
  if (/^(.)\1+$/.test(value)) throw new ValidationError("The password cannot be one repeated character", field);
  if (OBVIOUS.some((word) => lowered.includes(word))) throw new ValidationError("Pick something less guessable", field);
  return value;
}
