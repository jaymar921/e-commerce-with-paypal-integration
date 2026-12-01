import { Router } from "express";
import { createRouteHandler, createUploadthing } from "uploadthing/express";
import { UploadThingError } from "uploadthing/server";
import { LIMITS, SIZES } from "../config/limits.js";
import { isConfigured } from "../db/mongo.js";
import { memoryLimit } from "../lib/rateLimit.js";
import { readAdminSession } from "../services/adminAuth.js";
import { uploadthingCredentials } from "../services/settings.js";

/**
 * /api/uploadthing, the handshake for the admin's uploads.
 *
 * The browser asks here for permission, gets a short lived presigned URL on
 * UploadThing's servers, and sends the file straight there. The file never
 * passes through this function, which matters on Vercel where a request
 * body is capped at a few megabytes.
 *
 * Only a signed in admin with a real password gets a presigned URL. Nothing
 * is stored from UploadThing's callback: the product form saves the file
 * key afterwards, and that save is checked again on its own route.
 */

export const UPLOADTHING_PATH = "/api/uploadthing";

const f = createUploadthing();

async function requireUploader(req) {
  if (!isConfigured()) throw new UploadThingError({ code: "FORBIDDEN", message: "Not configured." });
  const found = await readAdminSession(req);
  if (!found || found.user.mustChangePassword) throw new UploadThingError({ code: "FORBIDDEN", message: "Sign in to upload." });
  return { by: found.user.username };
}

const IMAGE_NAME = /\.(png|jpe?g|webp|gif|avif)$/i;
// Executables are fine to sell; what is refused is anything a browser would render as a page if opened from the file host.
const UNSAFE_DOWNLOAD = /\.(html?|xhtml|svg|xml|js|mjs)$/i;

function buildRouter({ privateFiles }) {
  return {
    productImage: f({ image: { maxFileSize: SIZES.productImageMax, maxFileCount: SIZES.imagesPerProduct } }, { awaitServerData: false })
      .middleware(async ({ req, files }) => {
        const who = await requireUploader(req);
        if (files.some((file) => !IMAGE_NAME.test(file.name ?? ""))) {
          throw new UploadThingError({ code: "BAD_REQUEST", message: "Photos have to be PNG, JPEG, WebP, GIF or AVIF." });
        }
        return who;
      })
      .onUploadComplete(() => undefined),

    siteImage: f({ image: { maxFileSize: SIZES.bannerImageMax, maxFileCount: 1 } }, { awaitServerData: false })
      .middleware(async ({ req, files }) => {
        const who = await requireUploader(req);
        if (files.some((file) => !IMAGE_NAME.test(file.name ?? ""))) {
          throw new UploadThingError({ code: "BAD_REQUEST", message: "Images have to be PNG, JPEG, WebP, GIF or AVIF." });
        }
        return who;
      })
      .onUploadComplete(() => undefined),

    softwareFile: f(
      { blob: { maxFileSize: SIZES.softwareFileMax, maxFileCount: 1, ...(privateFiles ? { acl: "private" } : {}) } },
      { awaitServerData: false },
    )
      .middleware(async ({ req, files }) => {
        const who = await requireUploader(req);
        if (files.some((file) => UNSAFE_DOWNLOAD.test(file.name ?? ""))) {
          throw new UploadThingError({ code: "BAD_REQUEST", message: "Zip web files before uploading them, so they download instead of opening." });
        }
        return who;
      })
      .onUploadComplete(() => undefined),
  };
}

const router = Router();
router.use(memoryLimit({ name: "uploadthing", ...LIMITS.adminPerMinute }));

let cached = { key: null, handler: null };

router.use(async (req, res, next) => {
  const creds = isConfigured() ? await uploadthingCredentials() : { token: "" };
  if (!creds.token) {
    return res.status(503).json({ ok: false, error: "not_configured", message: "Add the UploadThing token on the admin Storage tab first." });
  }
  const key = `${creds.token}:${creds.privateFiles}`;
  if (cached.key !== key) {
    cached = {
      key,
      handler: createRouteHandler({ router: buildRouter(creds), config: { token: creds.token, logLevel: "Error" } }),
    };
  }
  return cached.handler(req, res, next);
});

export default router;
