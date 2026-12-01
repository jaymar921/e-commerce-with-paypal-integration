import { isConfigured } from "../db/mongo.js";
import { readAdminSession } from "../services/adminAuth.js";
import { readAccountSession } from "../services/accountAuth.js";
import { HttpError } from "./validate.js";

/**
 * Route guards. Every protected route names its guard explicitly, so access
 * is denied unless a route says otherwise.
 */

function databaseReady(next) {
  if (isConfigured()) return true;
  next(new HttpError(503, "not_configured", "The database is not configured."));
  return false;
}

/**
 * An admin with a real password. `allowTemporary` lets the one route that
 * changes the password through while the account still has its temporary one.
 */
export function requireAdmin({ allowTemporary = false } = {}) {
  return async (req, _res, next) => {
    if (!databaseReady(next)) return;
    const found = await readAdminSession(req);
    if (!found) return next(new HttpError(401, "unauthorized", "Sign in to the admin area."));
    if (found.user.mustChangePassword && !allowTemporary) {
      return next(new HttpError(403, "password_change_required", "Set a new password first."));
    }
    req.admin = found.user;
    req.adminSession = found.session;
    return next();
  };
}

/** A shopper's session if there is one; the route decides what to do without. */
export async function optionalAccount(req, _res, next) {
  if (!isConfigured()) return next();
  const found = await readAccountSession(req);
  if (found) {
    req.account = found.account;
    req.accountSession = found.session;
  }
  return next();
}

export async function requireAccount(req, _res, next) {
  if (!databaseReady(next)) return;
  const found = await readAccountSession(req);
  if (!found) return next(new HttpError(401, "unauthorized", "Sign in to continue."));
  req.account = found.account;
  req.accountSession = found.session;
  return next();
}

/** Lets a signed in admin see a page that is switched off for everyone else. */
export async function isAdminRequest(req) {
  if (!isConfigured()) return false;
  const found = await readAdminSession(req);
  return Boolean(found && !found.user.mustChangePassword);
}
