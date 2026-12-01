import { adminSessionsCollection, adminsCollection, ensureIndexes } from "../db/collections.js";
import { AUTH } from "../config/limits.js";
import {
  MIN_ADMIN_PASSWORD_LENGTH,
  assertUsablePassword,
  burnTime,
  generateTemporaryPassword,
  hashPassword,
  needsRehash,
  verifyPassword,
} from "../lib/password.js";
import { createSessionStore } from "../lib/sessions.js";
import { generateSecret, otpauthUri, verifyTotp } from "../lib/totp.js";
import { open, seal } from "../lib/secretBox.js";
import { ValidationError } from "../lib/validate.js";

/**
 * Admin accounts.
 *
 * There is no sign up and no reset by email. An account is made from a
 * terminal that already holds the database credentials (scripts/admin.mjs),
 * which prints a temporary password once. That password only opens the
 * change password screen; the dashboard stays shut until a real one is set.
 *
 * A second factor (TOTP) can be switched on from the Security tab. Once it
 * is on, a sign in needs the code as well, and the secret is stored sealed
 * like the payment keys.
 */

export const adminSessions = createSessionStore({
  collection: adminSessionsCollection,
  cookieBase: "store_admin",
  idleMinutes: AUTH.admin.idleMinutes,
  maxHours: AUTH.admin.maxHours,
});

const USERNAME_SHAPE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function normalizeUsername(value) {
  if (typeof value !== "string") throw new ValidationError("A username is required", "username");
  const cleaned = value.trim().toLowerCase();
  if (!USERNAME_SHAPE.test(cleaned)) {
    throw new ValidationError("A username is 3 to 32 characters: letters, digits, dot, dash or underscore", "username");
  }
  return cleaned;
}

export async function findAdmin(username) {
  await ensureIndexes();
  return (await adminsCollection()).findOne({ username });
}

export async function countAdmins() {
  await ensureIndexes();
  return (await adminsCollection()).countDocuments();
}

export async function listAdmins() {
  await ensureIndexes();
  return (await adminsCollection())
    .find({}, { projection: { _id: 0, passwordHash: 0, totpSecret: 0 } })
    .sort({ username: 1 })
    .toArray();
}

export async function issueTemporaryPassword(rawUsername) {
  await ensureIndexes();
  const username = normalizeUsername(rawUsername);
  const password = generateTemporaryPassword();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + AUTH.admin.tempPasswordHours * 3_600_000);
  const admins = await adminsCollection();
  const existing = await admins.findOne({ username }, { projection: { _id: 1 } });

  await admins.updateOne(
    { username },
    {
      $set: {
        passwordHash: await hashPassword(password),
        passwordChangedAt: now,
        mustChangePassword: true,
        passwordExpiresAt: expiresAt,
        failedAttempts: 0,
        lockedUntil: null,
        updatedAt: now,
      },
      $setOnInsert: { username, createdAt: now, lastLoginAt: null, onboardedAt: null, totpEnabled: false },
    },
    { upsert: true },
  );
  await revokeAllSessions(username);
  return { username, password, expiresAt, created: existing === null };
}

export async function deleteAdmin(rawUsername) {
  const username = normalizeUsername(rawUsername);
  const result = await (await adminsCollection()).deleteOne({ username });
  await revokeAllSessions(username);
  return result.deletedCount === 1;
}

export async function revokeAllSessions(username, { except } = {}) {
  const sessions = await adminSessionsCollection();
  const filter = except ? { username, _id: { $ne: except } } : { username };
  return (await sessions.deleteMany(filter)).deletedCount;
}

/** Removes the second factor. Only from the terminal, for an admin who lost their phone. */
export async function resetTotp(rawUsername) {
  const username = normalizeUsername(rawUsername);
  const result = await (await adminsCollection()).updateOne(
    { username },
    { $set: { totpEnabled: false, totpSecret: "", totpPending: "", updatedAt: new Date() } },
  );
  await revokeAllSessions(username);
  return result.matchedCount === 1;
}

/* ------------------------------------------------------------------ *
 * Signing in                                                          *
 * ------------------------------------------------------------------ */

/**
 * Returns { ok, reason, user }. Every failure that is not a lock answers the
 * same way at the route, so the response never says whether the username
 * exists or whether it was the password or the code that was wrong.
 */
export async function verifyAdminCredentials({ username: rawUsername, password, code }) {
  await ensureIndexes();
  let username;
  try {
    username = normalizeUsername(rawUsername);
  } catch {
    await burnTime(password);
    return { ok: false, reason: "invalid" };
  }

  const admins = await adminsCollection();
  const user = await admins.findOne({ username });
  if (!user) {
    await burnTime(password);
    return { ok: false, reason: "invalid" };
  }

  const now = new Date();
  if (user.lockedUntil instanceof Date && user.lockedUntil > now) {
    return { ok: false, reason: "locked", retryAfterSeconds: Math.ceil((user.lockedUntil - now) / 1000) };
  }

  const passwordOk = await verifyPassword(password ?? "", user.passwordHash ?? "");
  let codeStep = null;
  const needsCode = passwordOk && user.totpEnabled === true;
  if (needsCode) {
    const secret = open(user.totpSecret);
    codeStep = secret ? verifyTotp(secret, typeof code === "string" ? code : "", { lastStep: user.totpLastStep ?? -1 }) : null;
    if (codeStep === null && (typeof code !== "string" || code === "")) {
      // The password was right; ask for the code without counting it as a failure.
      return { ok: false, reason: "code_required" };
    }
  }

  if (!passwordOk || (needsCode && codeStep === null)) {
    const attempts = (user.failedAttempts ?? 0) + 1;
    const lock = attempts >= AUTH.maxFailedAttempts;
    await admins.updateOne(
      { _id: user._id },
      {
        $set: {
          failedAttempts: lock ? 0 : attempts,
          lockedUntil: lock ? new Date(now.getTime() + AUTH.lockMinutes * 60_000) : user.lockedUntil ?? null,
        },
      },
    );
    return { ok: false, reason: lock ? "locked" : "invalid", retryAfterSeconds: lock ? AUTH.lockMinutes * 60 : undefined };
  }

  if (user.mustChangePassword && user.passwordExpiresAt instanceof Date && user.passwordExpiresAt < now) {
    return { ok: false, reason: "expired" };
  }

  const update = { failedAttempts: 0, lockedUntil: null, lastLoginAt: now };
  if (codeStep !== null) update.totpLastStep = codeStep;
  if (needsRehash(user.passwordHash)) update.passwordHash = await hashPassword(password);
  await admins.updateOne({ _id: user._id }, { $set: update });

  return { ok: true, user };
}

export async function readAdminSession(req) {
  const session = await adminSessions.read(req);
  if (!session) return null;
  const user = await findAdmin(session.username);
  if (!user) return null;
  return { session, user };
}

export async function changeAdminPassword(user, { currentPassword, newPassword }, { keepSession }) {
  if (!(await verifyPassword(currentPassword ?? "", user.passwordHash))) {
    throw new ValidationError("The current password is not right", "currentPassword");
  }
  const value = assertUsablePassword(newPassword, { identity: user.username, field: "newPassword", min: MIN_ADMIN_PASSWORD_LENGTH });
  if (await verifyPassword(value, user.passwordHash)) {
    throw new ValidationError("Pick a password you have not used here before", "newPassword");
  }
  await (await adminsCollection()).updateOne(
    { _id: user._id },
    {
      $set: { passwordHash: await hashPassword(value), passwordChangedAt: new Date(), mustChangePassword: false, passwordExpiresAt: null, updatedAt: new Date() },
    },
  );
  // Every other browser signed in as this admin is signed out.
  await revokeAllSessions(user.username, { except: keepSession });
}

/* ------------------------------------------------------------------ *
 * Second factor                                                       *
 * ------------------------------------------------------------------ */

export async function beginTotp(user, issuer) {
  const secret = generateSecret();
  await (await adminsCollection()).updateOne({ _id: user._id }, { $set: { totpPending: seal(secret) } });
  return { secret, uri: otpauthUri({ secret, account: user.username, issuer }) };
}

export async function confirmTotp(user, code) {
  const secret = open(user.totpPending ?? "");
  if (!secret) throw new ValidationError("Start the setup again", "code");
  const step = verifyTotp(secret, code);
  if (step === null) throw new ValidationError("That code did not match. Check the time on your phone and try again.", "code");
  await (await adminsCollection()).updateOne(
    { _id: user._id },
    { $set: { totpEnabled: true, totpSecret: user.totpPending, totpPending: "", totpLastStep: step, updatedAt: new Date() } },
  );
}

export async function disableTotp(user, { password, code }) {
  if (!(await verifyPassword(password ?? "", user.passwordHash))) throw new ValidationError("The password is not right", "password");
  const secret = open(user.totpSecret ?? "");
  if (!secret || verifyTotp(secret, code, { lastStep: user.totpLastStep ?? -1 }) === null) {
    throw new ValidationError("That code did not match", "code");
  }
  await (await adminsCollection()).updateOne(
    { _id: user._id },
    { $set: { totpEnabled: false, totpSecret: "", updatedAt: new Date() } },
  );
}

export async function markAdminOnboarded(user, done) {
  await (await adminsCollection()).updateOne({ _id: user._id }, { $set: { onboardedAt: done ? new Date() : null } });
}
