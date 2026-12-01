import { Router } from "express";
import { LIMITS } from "../config/limits.js";
import { dbLimit } from "../lib/rateLimit.js";
import { requireAccount } from "../lib/guards.js";
import { HttpError, objectId, text } from "../lib/validate.js";
import {
  accountSessions,
  changeAccountPassword,
  publicAccount,
  readAccountSession,
  signIn,
  signUp,
  updateProfile,
} from "../services/accountAuth.js";
import { buyerOrderDetail, listBuyerOrders, listDownloads, resolveDownload } from "../services/orders.js";
import { requestRefund } from "../services/refunds.js";
import { audit } from "../services/audit.js";

/**
 * /api/account: signing up, signing in, the profile and delivery address,
 * orders, invoices, refund requests and downloads.
 */

const router = Router();

const signupLimit = dbLimit({ name: "signup", ...LIMITS.signupPerHour, message: "Too many sign ups from here. Try again later." });
const signinLimit = dbLimit({ name: "signin", ...LIMITS.signinPer15Min, message: "Too many attempts. Wait a few minutes and try again." });
const downloadLimit = dbLimit({ name: "download", ...LIMITS.downloadsPerHour, keyFor: (req) => req.account?._id?.toString() });
const refundLimit = dbLimit({ name: "refund-request", ...LIMITS.refundRequestsPerDay, keyFor: (req) => req.account?._id?.toString() });

router.get("/session", async (req, res) => {
  const found = await readAccountSession(req);
  res.json({ ok: true, account: publicAccount(found?.account ?? null) });
});

router.post("/signup", signupLimit, async (req, res) => {
  const account = await signUp(req.body ?? {});
  await accountSessions.open(req, res, { accountId: account._id });
  res.status(201).json({ ok: true, account: publicAccount(account) });
});

router.post("/signin", signinLimit, async (req, res) => {
  const result = await signIn(req.body ?? {});
  if (!result.ok) {
    if (result.reason === "locked") {
      throw new HttpError(429, "locked", "Too many wrong passwords. This account is paused for a few minutes.");
    }
    throw new HttpError(401, "invalid_credentials", "That email and password do not match an account.");
  }
  // A fresh token on every sign in, so a session id planted before login is worthless after it.
  await accountSessions.close(req, res);
  await accountSessions.open(req, res, { accountId: result.account._id }, { persistent: req.body?.remember !== false });
  res.json({ ok: true, account: publicAccount(result.account) });
});

router.post("/signout", async (req, res) => {
  await accountSessions.close(req, res);
  res.json({ ok: true });
});

router.put("/profile", requireAccount, async (req, res) => {
  const account = await updateProfile(req.account, req.body);
  res.json({ ok: true, account: publicAccount(account) });
});

router.post("/password", requireAccount, signinLimit, async (req, res) => {
  await changeAccountPassword(req.account, req.body ?? {}, { keepSession: req.accountSession._id });
  res.json({ ok: true });
});

router.get("/orders", requireAccount, async (req, res) => {
  res.json({ ok: true, orders: await listBuyerOrders(req.account) });
});

router.get("/orders/:number", requireAccount, async (req, res) => {
  const number = text(req.params.number, "number", { max: 12, pattern: /^[A-Z0-9-]+$/ });
  res.json({ ok: true, ...(await buyerOrderDetail(req.account, number)) });
});

router.post("/orders/:number/refund", requireAccount, refundLimit, async (req, res) => {
  const number = text(req.params.number, "number", { max: 12, pattern: /^[A-Z0-9-]+$/ });
  const request = await requestRefund(req.account, number, req.body ?? {});
  await audit(req, { actor: `account:${req.account._id}`, action: "refund.requested", target: number, details: { amount: request.amount } });
  res.status(201).json({ ok: true });
});

router.get("/downloads", requireAccount, async (req, res) => {
  res.json({ ok: true, downloads: await listDownloads(req.account) });
});

/**
 * Answers with a short lived link rather than redirecting, so the page can
 * show an error in place when the buyer does not own the file.
 */
router.post("/downloads/:productId", requireAccount, downloadLimit, async (req, res) => {
  const productId = objectId(req.params.productId, "productId");
  const version = req.body?.version ? text(req.body.version, "version", { max: 32, pattern: /^[0-9A-Za-z.+_-]+$/ }) : undefined;
  res.json({ ok: true, ...(await resolveDownload(req.account, productId, version)) });
});

export default router;
