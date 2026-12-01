import { randomBytes } from "node:crypto";
import { countersCollection } from "../db/collections.js";

/**
 * Atomic counters, for invoice serials. One $inc per number handed out, so
 * two sales captured in the same millisecond still get different numbers and
 * no number is ever skipped or reused.
 *
 * `floor` makes sure the next number is at least that: the admin can start a
 * new series (a new ATP from the BIR, say) by raising the first serial, but
 * can never lower it back into numbers already issued.
 */
export async function nextSerial(key, { floor = 1 } = {}) {
  const counters = await countersCollection();
  await counters.updateOne({ key }, { $max: { seq: floor - 1 } }, { upsert: true });
  const doc = await counters.findOneAndUpdate({ key }, { $inc: { seq: 1 } }, { returnDocument: "after" });
  return (doc?.value ?? doc).seq;
}

export async function peekSerial(key) {
  const counters = await countersCollection();
  const doc = await counters.findOne({ key });
  return doc?.seq ?? 0;
}

const ORDER_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Order numbers are random rather than sequential, so a customer cannot
 * read the shop's sales volume off their own receipt. 8 characters from 32
 * is 40 bits; the unique index catches the rare collision and the caller
 * tries again.
 */
export function randomOrderNumber() {
  const bytes = randomBytes(8);
  let out = "";
  for (const byte of bytes) out += ORDER_ALPHABET[byte % ORDER_ALPHABET.length];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}
