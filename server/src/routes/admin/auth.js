import { Router } from "express";
import { LIMITS } from "../../config/limits.js";
import { dbLimit } from "../../lib/rateLimit.js";
import { requireAdmin } from "../../lib/guards.js";
import { HttpError, boolean, text } from "../../lib/validate.js";
import {
  adminSessions,
  beginTotp,
  changeAdminPassword,
  confirmTotp,
  disableTotp,
  findAdmin,
  markAdminOnboarded,
  readAdminSession,
  verifyAdminCredentials,
} from "../../services/adminAuth.js";
import { audit } from "../../services/audit.js";
import { readSetting } from "../../services/settings.js";

/**
 * Signing in to the admin area, the password change, and the second factor.
 */

const router = Router();

const loginLimit = dbLimit({ name: "admin-login", ...LIMITS.adminLoginPer15Min, message: "Too many sign in attempts from here. Wait a while." });

function sessionView(user) {
  return {
    username: user.username,
    mustChangePassword: user.mustChangePassword === true,
    totpEnabled: user.totpEnabled === true,
    onboarded: Boolean(user.onboardedAt),
    lastLoginAt: user.lastLoginAt ?? null,
  };
}

router.get("/session", async (req, res) => {
  const found = await readAdminSession(req);
  res.json({ ok: true, admin: found ? sessionView(found.user) : null });
});

router.post("/login", loginLimit, async (req, res) => {
  const body = req.body ?? {};
  const result = await verifyAdminCredentials({ username: body.username, password: body.password, code: body.code });
  const who = typeof body.username === "string" ? body.username.slice(0, 40).toLowerCase() : "";

  if (!result.ok) {
    if (result.reason === "code_required") return res.status(401).json({ ok: false, error: "code_required", message: "Enter the code from your authenticator app." });
    await audit(req, { actor: who || "unknown", action: "admin.login", outcome: result.reason });
    if (result.reason === "locked") {
      if (result.retryAfterSeconds) res.setHeader("Retry-After", String(result.retryAfterSeconds));
      throw new HttpError(429, "locked", "Too many wrong attempts. This account is paused for a while.");
    }
    if (result.reason === "expired") {
      throw new HttpError(401, "expired", "That temporary password has expired. Run npm run admin -- reset <username> for a new one.");
    }
    throw new HttpError(401, "invalid_credentials", "Those details are not right.");
  }

  await adminSessions.close(req, res);
  await adminSessions.open(req, res, { username: result.user.username }, { persistent: false });
  await audit(req, { actor: result.user.username, action: "admin.login" });
  res.json({ ok: true, admin: sessionView(result.user) });
});

router.post("/logout", async (req, res) => {
  const found = await readAdminSession(req);
  await adminSessions.close(req, res);
  if (found) await audit(req, { actor: found.user.username, action: "admin.logout" });
  res.json({ ok: true });
});

router.post("/password", requireAdmin({ allowTemporary: true }), loginLimit, async (req, res) => {
  await changeAdminPassword(req.admin, req.body ?? {}, { keepSession: req.adminSession._id });
  await audit(req, { actor: req.admin.username, action: "admin.password_changed" });
  res.json({ ok: true, admin: sessionView(await findAdmin(req.admin.username)) });
});

router.post("/totp/begin", requireAdmin(), async (req, res) => {
  const { name } = await readSetting("store");
  res.json({ ok: true, ...(await beginTotp(req.admin, name || "Store admin")) });
});

router.post("/totp/confirm", requireAdmin(), loginLimit, async (req, res) => {
  await confirmTotp(await findAdmin(req.admin.username), text(req.body?.code, "code", { min: 6, max: 8 }));
  await audit(req, { actor: req.admin.username, action: "admin.totp_enabled" });
  res.json({ ok: true });
});

router.post("/totp/disable", requireAdmin(), loginLimit, async (req, res) => {
  await disableTotp(req.admin, { password: req.body?.password, code: req.body?.code });
  await audit(req, { actor: req.admin.username, action: "admin.totp_disabled" });
  res.json({ ok: true });
});

router.post("/onboarding", requireAdmin(), async (req, res) => {
  await markAdminOnboarded(req.admin, boolean(req.body?.done, "done"));
  res.json({ ok: true });
});

export default router;
