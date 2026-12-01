import { Router } from "express";
import env from "../config/env.js";
import { isConfigured, getDb } from "../db/mongo.js";
import { HttpError, integer, slug, text } from "../lib/validate.js";
import { isAdminRequest, optionalAccount } from "../lib/guards.js";
import { publicSettings, readAllSettings } from "../services/settings.js";
import { findPublicProduct, listPublicProducts, publicProduct } from "../services/catalog.js";
import { priceCart } from "../services/checkout.js";
import { supporterWall } from "../services/orders.js";
import { countAdmins } from "../services/adminAuth.js";

/**
 * The routes any visitor can call: the site's settings, the catalogue, a
 * cart quote, the supporters list, and a health check.
 */

const router = Router();

/** Says whether the database answers, and nothing else. No versions, no hostnames. */
router.get("/health", async (_req, res) => {
  if (!isConfigured()) return res.status(503).json({ ok: false, database: false });
  try {
    await (await getDb()).command({ ping: 1 });
    return res.json({ ok: true, database: true });
  } catch {
    return res.status(503).json({ ok: false, database: false });
  }
});

router.get("/site", async (req, res) => {
  if (!isConfigured()) {
    return res.status(503).json({ ok: false, error: "not_configured", message: "Set MONGODB_URI and restart the server." });
  }
  const [settings, isAdmin, admins] = await Promise.all([publicSettings(), isAdminRequest(req), countAdmins()]);
  // The gateway path only goes to someone already signed in to the back office, for their own links back to it.
  res.json({ ok: true, settings, viewer: { isAdmin, adminPath: isAdmin ? env.adminPath : null }, setup: { hasAdmin: admins > 0 } });
});

/** The shop is switched off on the admin Visibility tab: visitors get a 503, the admin still sees it. */
async function shopOpen(req) {
  const { visibility } = await readAllSettings();
  if (visibility.shop) return;
  if (await isAdminRequest(req)) return;
  throw new HttpError(503, "maintenance", visibility.maintenanceMessage);
}

router.get("/products", async (req, res) => {
  await shopOpen(req);
  const q = req.query;
  const result = await listPublicProducts({
    category: q.category ? slug(q.category, "category", { max: 40 }) : undefined,
    source: ["featured", "newest", "sale", "category"].includes(q.source) ? q.source : undefined,
    limit: integer(q.limit, "limit", { min: 1, max: 48, fallback: 24 }),
    page: integer(q.page, "page", { min: 1, max: 1000, fallback: 1 }),
    sort: typeof q.sort === "string" ? q.sort : "default",
    q: q.q ? text(q.q, "q", { max: 80 }) : undefined,
  });
  res.json({ ok: true, ...result });
});

router.get("/products/:slug", async (req, res) => {
  await shopOpen(req);
  const product = await findPublicProduct(slug(req.params.slug));
  res.json({ ok: true, product: publicProduct(product) });
});

/** The checkout page's summary. Prices come from the database; the cart only says what and how many. */
router.post("/cart/quote", optionalAccount, async (req, res) => {
  await shopOpen(req);
  const quote = await priceCart(req.body?.items, req.account ?? null);
  res.json({
    ok: true,
    quote: {
      ...quote,
      items: quote.items.map((item) => ({ ...item, productId: item.productId.toString() })),
    },
  });
});

router.get("/donations/supporters", async (_req, res) => {
  const { donations } = await readAllSettings();
  if (!donations.enabled || !donations.showSupporters) return res.json({ ok: true, supporters: [] });
  res.json({ ok: true, supporters: await supporterWall() });
});

export default router;
