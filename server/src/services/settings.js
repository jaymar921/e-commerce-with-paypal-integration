import { settingsCollection } from "../db/collections.js";
import { DEFAULT_SETTINGS, PUBLIC_SETTING_KEYS, SETTING_KEYS } from "../../../shared/defaults.js";
import { CURRENCY_CODES, MAX_PRICE_MAJOR, decimalsOf } from "../../../shared/money.js";
import { REFUND_MODES, SECTION_TYPES, TEXT_FORMATS, VAT_STATUS } from "../../../shared/constants.js";
import {
  ValidationError,
  array,
  boolean,
  color,
  email,
  imageUrl,
  integer,
  link,
  object,
  oneOf,
  slug,
  text,
} from "../lib/validate.js";
import { describeSecret, open, seal } from "../lib/secretBox.js";

/**
 * Everything the admin can change without a deploy, stored as one document
 * per key in the settings collection.
 *
 * Reads are cached in memory for a few seconds. On a busy site that turns
 * one read per request into one read per instance every few seconds, and
 * the admin's own saves clear the cache straight away on the instance that
 * handled them. Other instances catch up within CACHE_MS.
 *
 * Every write goes through a sanitizer for its key. The sanitizer builds a
 * new object from known fields only, so nothing the browser sends that is
 * not part of the shape is ever stored.
 */

const CACHE_MS = 5_000;
let cache = null;

function merge(defaults, stored) {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return structuredClone(defaults);
  const out = structuredClone(defaults);
  for (const key of Object.keys(defaults)) {
    if (stored[key] !== undefined && stored[key] !== null) out[key] = stored[key];
  }
  return out;
}

export async function readAllSettings() {
  if (cache && cache.expiresAt > Date.now()) return cache.value;
  const collection = await settingsCollection();
  const docs = await collection.find({ key: { $in: SETTING_KEYS } }).toArray();
  const byKey = Object.fromEntries(docs.map((doc) => [doc.key, doc.value]));
  const value = Object.fromEntries(SETTING_KEYS.map((key) => [key, merge(DEFAULT_SETTINGS[key], byKey[key])]));
  cache = { value, expiresAt: Date.now() + CACHE_MS };
  return value;
}

export async function readSetting(key) {
  return (await readAllSettings())[key];
}

async function store(key, value, by) {
  const collection = await settingsCollection();
  await collection.updateOne(
    { key },
    { $set: { value, updatedAt: new Date(), updatedBy: by } },
    { upsert: true },
  );
  cache = null;
}

/* ------------------------------------------------------------------ *
 * What visitors get                                                   *
 * ------------------------------------------------------------------ */

export async function publicSettings() {
  const all = await readAllSettings();
  const out = Object.fromEntries(PUBLIC_SETTING_KEYS.map((key) => [key, all[key]]));
  // Only what the browser needs to draw the PayPal buttons. The client id is public by design.
  const paypalReady = all.paypal.enabled && all.paypal.clientId !== "" && open(all.paypal.clientSecret) !== null;
  out.payments = {
    enabled: paypalReady,
    clientId: paypalReady ? all.paypal.clientId : "",
    environment: all.paypal.environment,
    currency: all.store.currency,
  };
  out.invoicing = { enabled: all.invoicing.enabled };
  return out;
}

/* ------------------------------------------------------------------ *
 * What the admin gets                                                 *
 * ------------------------------------------------------------------ */

export async function adminSettings() {
  const all = structuredClone(await readAllSettings());
  all.paypal.clientSecret = describeSecret(all.paypal.clientSecret);
  all.uploadthing.token = describeSecret(all.uploadthing.token);
  return all;
}

/** Decrypted secrets, for the server's own use only. Never return these from a route. */
export async function paypalCredentials() {
  const { paypal } = await readAllSettings();
  return { ...paypal, clientSecret: open(paypal.clientSecret) ?? "" };
}

export async function uploadthingCredentials() {
  const { uploadthing } = await readAllSettings();
  return { ...uploadthing, token: open(uploadthing.token) ?? "" };
}

/* ------------------------------------------------------------------ *
 * Sanitizers, one per key                                             *
 * ------------------------------------------------------------------ */

const format = (value, field) => oneOf(value, field, Object.values(TEXT_FORMATS), { fallback: TEXT_FORMATS.MARKDOWN });

const SANITIZERS = {
  store(input, current) {
    const currency = oneOf(input.currency, "currency", CURRENCY_CODES);
    const maxMinor = MAX_PRICE_MAJOR * 10 ** decimalsOf(currency);
    return {
      name: text(input.name, "name", { min: 1, max: 80 }),
      tagline: text(input.tagline, "tagline", { max: 200 }),
      currency,
      contactEmail: email(input.contactEmail, "contactEmail", { optional: true }),
      footerNote: text(input.footerNote, "footerNote", { max: 500, multiline: true }),
      shippingFlat: integer(input.shippingFlat, "shippingFlat", { max: maxMinor, fallback: current.shippingFlat }),
      freeShippingOver: integer(input.freeShippingOver, "freeShippingOver", { max: maxMinor, fallback: 0 }),
      logoUrl: imageUrl(input.logoUrl, "logoUrl"),
    };
  },

  theme(input) {
    return {
      mode: oneOf(input.mode, "mode", ["light", "dark"]),
      primary: color(input.primary, "primary"),
      accent: color(input.accent, "accent"),
      background: color(input.background, "background"),
      surface: color(input.surface, "surface"),
      text: color(input.text, "text"),
      muted: color(input.muted, "muted"),
      radius: integer(input.radius, "radius", { min: 0, max: 32 }),
      font: oneOf(input.font, "font", ["system", "serif", "rounded", "mono"]),
    };
  },

  homepage(input) {
    const background = object(input.background ?? {}, "background");
    const sections = array(input.sections, "sections", { max: 30 }).map((section, index) => sanitizeSection(section, index));
    const ids = new Set();
    for (const section of sections) {
      if (ids.has(section.id)) throw new ValidationError("Two sections share an id", "sections");
      ids.add(section.id);
    }
    return {
      background: {
        type: oneOf(background.type, "background.type", ["color", "gradient", "image"], { fallback: "color" }),
        value: background.value ? color(background.value, "background.value") : "",
        value2: background.value2 ? color(background.value2, "background.value2") : "",
        imageUrl: imageUrl(background.imageUrl, "background.imageUrl"),
        overlay: integer(background.overlay, "background.overlay", { min: 0, max: 90, fallback: 0 }),
      },
      sections,
    };
  },

  navigation(input) {
    const categories = array(input.categories, "categories", { max: 12 }).map((entry, index) => {
      const item = object(entry, `categories.${index}`);
      return {
        slug: slug(item.slug, `categories.${index}.slug`, { max: 40 }),
        label: text(item.label, `categories.${index}.label`, { min: 1, max: 40 }),
        visible: boolean(item.visible, `categories.${index}.visible`, { fallback: true }),
      };
    });
    if (new Set(categories.map((c) => c.slug)).size !== categories.length) {
      throw new ValidationError("Two sections share the same slug", "categories");
    }
    const links = array(input.links, "links", { max: 8, optional: true }).map((entry, index) => {
      const item = object(entry, `links.${index}`);
      return {
        label: text(item.label, `links.${index}.label`, { min: 1, max: 40 }),
        href: link(item.href, `links.${index}.href`, { optional: false }),
      };
    });
    return { categories, showDonate: boolean(input.showDonate, "showDonate", { fallback: false }), links };
  },

  visibility(input) {
    return {
      homepage: boolean(input.homepage, "homepage"),
      shop: boolean(input.shop, "shop"),
      checkout: boolean(input.checkout, "checkout"),
      maintenanceTitle: text(input.maintenanceTitle, "maintenanceTitle", { min: 1, max: 80 }),
      maintenanceMessage: text(input.maintenanceMessage, "maintenanceMessage", { max: 1000, multiline: true }),
    };
  },

  notice(input, current) {
    return {
      enabled: boolean(input.enabled, "enabled"),
      revision: (current.revision ?? 0) + 1,
      title: text(input.title, "title", { max: 120 }),
      body: text(input.body, "body", { max: 4000, multiline: true }),
      format: format(input.format, "format"),
      ctaLabel: text(input.ctaLabel, "ctaLabel", { max: 40 }),
      ctaHref: link(input.ctaHref, "ctaHref"),
      where: oneOf(input.where, "where", ["home", "all"], { fallback: "home" }),
    };
  },

  donations(input) {
    const minimum = integer(input.minimum, "minimum", { min: 1, max: 10_000_000 });
    const maximum = integer(input.maximum, "maximum", { min: minimum, max: 100_000_000 });
    const presets = array(input.presets, "presets", { max: 6 }).map((value, index) =>
      integer(value, `presets.${index}`, { min: minimum, max: maximum }),
    );
    return {
      enabled: boolean(input.enabled, "enabled"),
      title: text(input.title, "title", { min: 1, max: 80 }),
      body: text(input.body, "body", { max: 4000, multiline: true }),
      format: format(input.format, "format"),
      presets,
      minimum,
      maximum,
      showSupporters: boolean(input.showSupporters, "showSupporters", { fallback: true }),
    };
  },

  refunds(input) {
    return {
      mode: oneOf(input.mode, "mode", Object.values(REFUND_MODES)),
      windowDays: integer(input.windowDays, "windowDays", { min: 0, max: 365 }),
      partialPercent: integer(input.partialPercent, "partialPercent", { min: 1, max: 100 }),
      softwareOnlyIfNotDownloaded: boolean(input.softwareOnlyIfNotDownloaded, "softwareOnlyIfNotDownloaded"),
      policyText: text(input.policyText, "policyText", { max: 6000, multiline: true }),
      format: format(input.format, "format"),
    };
  },

  paypal(input, current) {
    const secret = input.clientSecret;
    return {
      environment: oneOf(input.environment, "environment", ["sandbox", "live"]),
      clientId: text(input.clientId, "clientId", { max: 128, pattern: /^[A-Za-z0-9_-]*$/, message: "That client id has characters PayPal does not use" }),
      // Empty means "keep the saved one". The secret is never sent back to the browser, so it cannot round trip.
      clientSecret:
        typeof secret === "string" && secret.trim() !== ""
          ? seal(text(secret, "clientSecret", { max: 256, pattern: /^[A-Za-z0-9_-]+$/, message: "That secret has characters PayPal does not use" }))
          : input.clearSecret === true
            ? ""
            : current.clientSecret,
      webhookId: text(input.webhookId, "webhookId", { max: 64, pattern: /^[A-Za-z0-9]*$/, message: "A webhook id is letters and digits" }),
      enabled: boolean(input.enabled, "enabled"),
    };
  },

  uploadthing(input, current) {
    const token = input.token;
    return {
      token:
        typeof token === "string" && token.trim() !== ""
          ? seal(text(token, "token", { max: 1024, pattern: /^[A-Za-z0-9+/=_-]+$/, message: "That does not look like an UploadThing token" }))
          : input.clearToken === true
            ? ""
            : current.token,
      privateFiles: boolean(input.privateFiles, "privateFiles"),
      signedUrlSeconds: integer(input.signedUrlSeconds, "signedUrlSeconds", { min: 30, max: 604_800 }),
    };
  },

  invoicing(input) {
    return {
      enabled: boolean(input.enabled, "enabled"),
      registeredName: text(input.registeredName, "registeredName", { max: 120 }),
      tradeName: text(input.tradeName, "tradeName", { max: 120 }),
      tin: text(input.tin, "tin", { max: 20, pattern: /^\d{3}-?\d{3}-?\d{3}(-?\d{3,5})?$/, message: "A TIN is nine digits, like 123-456-789" }),
      branchCode: text(input.branchCode, "branchCode", { max: 5, pattern: /^\d{0,5}$/, message: "The branch code is up to five digits" }),
      address: text(input.address, "address", { max: 240 }),
      vatStatus: oneOf(input.vatStatus, "vatStatus", Object.values(VAT_STATUS)),
      invoicePrefix: text(input.invoicePrefix, "invoicePrefix", { max: 8, pattern: /^[A-Z0-9-]*$/, message: "Use capital letters, digits and dashes" }),
      firstSerial: integer(input.firstSerial, "firstSerial", { min: 1, max: 99_999_999 }),
      atpNumber: text(input.atpNumber, "atpNumber", { max: 120 }),
      footer: text(input.footer, "footer", { max: 400, multiline: true }),
    };
  },
};

function sanitizeSection(raw, index) {
  const field = `sections.${index}`;
  const section = object(raw, field);
  const type = oneOf(section.type, `${field}.type`, Object.values(SECTION_TYPES));
  const props = object(section.props ?? {}, `${field}.props`);
  const id = text(section.id, `${field}.id`, { min: 1, max: 40, pattern: /^[a-z0-9-]+$/ });
  const p = (name) => `${field}.props.${name}`;

  const shapes = {
    hero: () => ({
      heading: text(props.heading, p("heading"), { max: 120 }),
      subheading: text(props.subheading, p("subheading"), { max: 400, multiline: true }),
      ctaLabel: text(props.ctaLabel, p("ctaLabel"), { max: 40 }),
      ctaHref: link(props.ctaHref, p("ctaHref")),
      imageUrl: imageUrl(props.imageUrl, p("imageUrl")),
      align: oneOf(props.align, p("align"), ["left", "center"], { fallback: "left" }),
    }),
    banner: () => ({
      imageUrl: imageUrl(props.imageUrl, p("imageUrl")),
      heading: text(props.heading, p("heading"), { max: 120 }),
      text: text(props.text, p("text"), { max: 300 }),
      href: link(props.href, p("href")),
      height: integer(props.height, p("height"), { min: 120, max: 640, fallback: 260 }),
      background: props.background ? color(props.background, p("background")) : "",
    }),
    products: () => ({
      heading: text(props.heading, p("heading"), { max: 120 }),
      source: oneOf(props.source, p("source"), ["featured", "newest", "category", "sale"], { fallback: "featured" }),
      category: props.category ? slug(props.category, p("category"), { max: 40 }) : "",
      limit: integer(props.limit, p("limit"), { min: 1, max: 24, fallback: 8 }),
      columns: integer(props.columns, p("columns"), { min: 2, max: 5, fallback: 4 }),
    }),
    categories: () => ({ heading: text(props.heading, p("heading"), { max: 120 }) }),
    text: () => ({
      heading: text(props.heading, p("heading"), { max: 120 }),
      body: text(props.body, p("body"), { max: 8000, multiline: true }),
      format: format(props.format, p("format")),
      align: oneOf(props.align, p("align"), ["left", "center"], { fallback: "left" }),
    }),
    donate: () => ({
      heading: text(props.heading, p("heading"), { max: 120 }),
      text: text(props.text, p("text"), { max: 400 }),
      ctaLabel: text(props.ctaLabel, p("ctaLabel"), { max: 40 }),
    }),
  };

  return { id, type, visible: boolean(section.visible, `${field}.visible`, { fallback: true }), props: shapes[type]() };
}

export async function writeSetting(key, body, { by }) {
  if (!Object.hasOwn(SANITIZERS, key)) throw new ValidationError("Unknown setting", "key", 404);
  const current = await readSetting(key);
  const value = SANITIZERS[key](object(body), current);
  await store(key, value, by);
  return value;
}
