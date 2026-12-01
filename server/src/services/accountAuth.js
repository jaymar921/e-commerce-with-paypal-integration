import { accountSessionsCollection, accountsCollection, ensureIndexes } from "../db/collections.js";
import { AUTH } from "../config/limits.js";
import { assertUsablePassword, burnTime, hashPassword, needsRehash, verifyPassword } from "../lib/password.js";
import { createSessionStore } from "../lib/sessions.js";
import { ValidationError, email, object, text } from "../lib/validate.js";

/**
 * Shopper accounts: sign up with an email and a password, keep a delivery
 * address for physical orders, see orders, downloads and invoices.
 *
 * Email verification would need an SMTP server, and the deploy is meant to
 * need nothing but the database, so there is none. The email is used as a
 * contact detail on orders and is never trusted to prove anything.
 */

export const accountSessions = createSessionStore({
  collection: accountSessionsCollection,
  cookieBase: "store_session",
  idleMinutes: AUTH.account.idleMinutes,
  maxHours: AUTH.account.maxHours,
});

/** The fields of an account that are safe to send back to its owner. */
export function publicAccount(account) {
  if (!account) return null;
  return {
    id: account._id.toString(),
    email: account.email,
    name: account.name,
    address: account.address ?? emptyAddress(),
    createdAt: account.createdAt,
    tourDone: account.tourDone === true,
  };
}

export function emptyAddress() {
  return { fullName: "", phone: "", line1: "", line2: "", city: "", region: "", postalCode: "", country: "" };
}

/** A delivery address. Country is the ISO two letter code. */
export function sanitizeAddress(input, field = "address", { required = false } = {}) {
  const source = object(input ?? {}, field);
  const min = required ? 1 : 0;
  return {
    fullName: text(source.fullName, `${field}.fullName`, { min, max: 100 }),
    phone: text(source.phone, `${field}.phone`, { max: 30, pattern: /^[0-9+()\-. ]*$/, message: "A phone number is digits, spaces, + ( ) - and ." }),
    line1: text(source.line1, `${field}.line1`, { min, max: 160 }),
    line2: text(source.line2, `${field}.line2`, { max: 160 }),
    city: text(source.city, `${field}.city`, { min, max: 80 }),
    region: text(source.region, `${field}.region`, { max: 80 }),
    postalCode: text(source.postalCode, `${field}.postalCode`, { min, max: 20, pattern: /^[A-Za-z0-9 -]*$/, message: "A postal code is letters, digits, spaces and dashes" }),
    country: text(source.country, `${field}.country`, { min, max: 2, pattern: /^[A-Z]{0,2}$/, message: "Use the two letter country code, like PH or US" }),
  };
}

export async function signUp({ email: rawEmail, password, name }) {
  await ensureIndexes();
  const cleanEmail = email(rawEmail);
  const cleanName = text(name, "name", { min: 1, max: 80 });
  const value = assertUsablePassword(password, { identity: cleanEmail });
  const accounts = await accountsCollection();
  const now = new Date();
  try {
    const result = await accounts.insertOne({
      email: cleanEmail,
      emailLower: cleanEmail.toLowerCase(),
      name: cleanName,
      passwordHash: await hashPassword(value),
      address: emptyAddress(),
      failedAttempts: 0,
      lockedUntil: null,
      tourDone: false,
      createdAt: now,
      updatedAt: now,
    });
    return accounts.findOne({ _id: result.insertedId });
  } catch (error) {
    // Said plainly: hiding it would only make the sign up form confusing, and
    // the sign in rate limit is what stops anyone probing addresses at scale.
    if (error?.code === 11000) throw new ValidationError("There is already an account with that email. Try signing in.", "email", 409);
    throw error;
  }
}

export async function signIn({ email: rawEmail, password }) {
  await ensureIndexes();
  if (typeof rawEmail !== "string" || typeof password !== "string") {
    await burnTime(password);
    return { ok: false, reason: "invalid" };
  }
  const accounts = await accountsCollection();
  const account = await accounts.findOne({ emailLower: rawEmail.trim().toLowerCase().slice(0, 254) });
  if (!account) {
    await burnTime(password);
    return { ok: false, reason: "invalid" };
  }
  const now = new Date();
  if (account.lockedUntil instanceof Date && account.lockedUntil > now) {
    return { ok: false, reason: "locked", retryAfterSeconds: Math.ceil((account.lockedUntil - now) / 1000) };
  }
  if (!(await verifyPassword(password, account.passwordHash))) {
    const attempts = (account.failedAttempts ?? 0) + 1;
    const lock = attempts >= AUTH.maxFailedAttempts;
    await accounts.updateOne(
      { _id: account._id },
      { $set: { failedAttempts: lock ? 0 : attempts, lockedUntil: lock ? new Date(now.getTime() + AUTH.lockMinutes * 60_000) : null } },
    );
    return { ok: false, reason: lock ? "locked" : "invalid" };
  }
  const update = { failedAttempts: 0, lockedUntil: null, lastLoginAt: now };
  if (needsRehash(account.passwordHash)) update.passwordHash = await hashPassword(password);
  await accounts.updateOne({ _id: account._id }, { $set: update });
  return { ok: true, account };
}

export async function readAccountSession(req) {
  const session = await accountSessions.read(req);
  if (!session) return null;
  const account = await (await accountsCollection()).findOne({ _id: session.accountId });
  return account ? { session, account } : null;
}

export async function updateProfile(account, body) {
  const input = object(body);
  const set = { updatedAt: new Date() };
  if (input.name !== undefined) set.name = text(input.name, "name", { min: 1, max: 80 });
  if (input.address !== undefined) set.address = sanitizeAddress(input.address);
  if (input.tourDone !== undefined) set.tourDone = input.tourDone === true;
  await (await accountsCollection()).updateOne({ _id: account._id }, { $set: set });
  return (await accountsCollection()).findOne({ _id: account._id });
}

export async function changeAccountPassword(account, { currentPassword, newPassword }, { keepSession }) {
  if (!(await verifyPassword(currentPassword ?? "", account.passwordHash))) {
    throw new ValidationError("The current password is not right", "currentPassword");
  }
  const value = assertUsablePassword(newPassword, { identity: account.email, field: "newPassword" });
  await (await accountsCollection()).updateOne(
    { _id: account._id },
    { $set: { passwordHash: await hashPassword(value), updatedAt: new Date() } },
  );
  await (await accountSessionsCollection()).deleteMany({ accountId: account._id, _id: { $ne: keepSession } });
}
