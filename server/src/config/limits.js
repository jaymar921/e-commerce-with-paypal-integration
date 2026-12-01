/**
 * Rate limits, session lifetimes and size caps.
 *
 * These live in code rather than in .env so the deploy stays one variable.
 * They are the strict end of reasonable; loosen them here if your traffic
 * needs it, and the change is reviewed like any other.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const LIMITS = Object.freeze({
  // Every /api request, per address. Cheap, in memory, catches loops.
  apiPerMinute: { limit: 240, windowMs: MINUTE },

  // Counted in MongoDB, so they hold across serverless instances.
  signupPerHour: { limit: 5, windowMs: HOUR },
  signinPer15Min: { limit: 10, windowMs: 15 * MINUTE },
  adminLoginPer15Min: { limit: 8, windowMs: 15 * MINUTE },
  // "Is this address the admin gateway?" Generous for a person with typos, useless for guessing.
  gatewayChecksPer15Min: { limit: 30, windowMs: 15 * MINUTE },
  adminPerMinute: { limit: 120, windowMs: MINUTE },
  adminWritesPer15Min: { limit: 300, windowMs: 15 * MINUTE },
  checkoutPer15Min: { limit: 20, windowMs: 15 * MINUTE },
  donationsPer15Min: { limit: 10, windowMs: 15 * MINUTE },
  downloadsPerHour: { limit: 30, windowMs: HOUR },
  refundRequestsPerDay: { limit: 5, windowMs: 24 * HOUR },
  webhookPerMinute: { limit: 120, windowMs: MINUTE },
});

export const AUTH = Object.freeze({
  // Wrong passwords before an account stands down, and for how long.
  maxFailedAttempts: 5,
  lockMinutes: 15,

  admin: {
    idleMinutes: 30,
    maxHours: 12,
    tempPasswordHours: 24,
  },

  account: {
    idleMinutes: 60 * 24 * 7,
    maxHours: 24 * 30,
  },
});

export const SIZES = Object.freeze({
  jsonBody: "100kb",
  productImageMax: "8MB",
  bannerImageMax: "8MB",
  softwareFileMax: "512MB",
  imagesPerProduct: 12,
  cartLines: 50,
  quantityMax: 99,
});
