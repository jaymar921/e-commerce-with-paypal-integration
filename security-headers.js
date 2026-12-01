/**
 * The Content Security Policy and other headers for the pages.
 *
 * This file is the source. vercel.json is written from it by
 * scripts/sync-headers.mjs, which runs before every build, so production and
 * `npm run preview` always send the same policy.
 *
 * What each line allows, and why:
 *
 *   script-src   our own bundle, and PayPal's JS SDK (the buttons)
 *   style-src    'unsafe-inline' because the theme is applied as CSS
 *                variables on style attributes, and PayPal's SDK injects
 *                styles. No inline script is allowed anywhere.
 *   img-src      https: because product photos and banners can be any
 *                https address the admin pastes, plus UploadThing's CDN
 *   connect-src  our API, PayPal, and UploadThing's ingest servers, which
 *                is where the admin's browser sends files directly
 *   frame-src    PayPal's checkout window
 *   frame-ancestors 'none', so the shop cannot be framed for clickjacking
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://www.paypal.com https://*.paypal.com https://*.paypalobjects.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.paypal.com https://*.paypalobjects.com https://*.uploadthing.com https://*.ingest.uploadthing.com https://*.ufs.sh https://utfs.io",
  "frame-src https://www.paypal.com https://*.paypal.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");

export const PAGE_HEADERS = [
  { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self \"https://www.paypal.com\")" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
];
