import { REFUND_MODES, SECTION_TYPES, VAT_STATUS } from "./constants.js";

/**
 * What every setting looks like before the admin has touched it.
 *
 * A fresh install reads these, so the site is usable the moment it boots:
 * a plain homepage, a sensible theme, payments off until PayPal is set up.
 * The server merges whatever is saved over the top, key by key, so adding a
 * field here later does not need a migration.
 */

export const DEFAULT_SETTINGS = Object.freeze({
  store: {
    name: "My Store",
    tagline: "Things we make, sold by the people who make them.",
    currency: "USD",
    contactEmail: "",
    footerNote: "",
    // Charged once per order that has at least one physical item.
    shippingFlat: 0,
    // Orders at or over this subtotal ship free. 0 turns it off.
    freeShippingOver: 0,
    logoUrl: "",
  },

  theme: {
    mode: "light",
    primary: "#2563eb",
    accent: "#f59e0b",
    background: "#f8fafc",
    surface: "#ffffff",
    text: "#0f172a",
    muted: "#64748b",
    radius: 10,
    font: "system",
  },

  homepage: {
    background: { type: "color", value: "", imageUrl: "", overlay: 0 },
    sections: [
      {
        id: "hero-1",
        type: SECTION_TYPES.HERO,
        visible: true,
        props: {
          heading: "Welcome in",
          subheading: "Have a look around. Everything here ships from us, or downloads straight after you pay.",
          ctaLabel: "Browse the shop",
          ctaHref: "/shop",
          imageUrl: "",
          align: "left",
        },
      },
      {
        id: "products-1",
        type: SECTION_TYPES.PRODUCTS,
        visible: true,
        props: { heading: "Featured", source: "featured", category: "", limit: 8, columns: 4 },
      },
      {
        id: "categories-1",
        type: SECTION_TYPES.CATEGORIES,
        visible: true,
        props: { heading: "Shop by section" },
      },
    ],
  },

  navigation: {
    // Each category is a section in the nav bar, and products are filed under one.
    categories: [
      { slug: "products", label: "Products", visible: true },
      { slug: "software", label: "Software", visible: true },
    ],
    showDonate: false,
    links: [],
  },

  visibility: {
    // Off means visitors see the maintenance page there. A signed in admin still sees everything.
    homepage: true,
    shop: true,
    checkout: true,
    maintenanceTitle: "Back shortly",
    maintenanceMessage: "We are doing some work on the shop. Please check back in a little while.",
  },

  notice: {
    enabled: false,
    // Bumped every time the notice is saved, so a visitor who closed the old one sees the new one.
    revision: 0,
    title: "",
    body: "",
    format: "markdown",
    ctaLabel: "",
    ctaHref: "",
    // "home" only on the homepage, "all" on every public page.
    where: "home",
  },

  donations: {
    enabled: false,
    title: "Support the work",
    body: "If something here helped you out, a small donation keeps it going. Thank you.",
    format: "markdown",
    presets: [300, 500, 1000, 2500],
    minimum: 100,
    maximum: 100000,
    showSupporters: true,
  },

  refunds: {
    mode: REFUND_MODES.FULL,
    windowDays: 14,
    // The most a partial refund can be, as a percentage of what was paid.
    partialPercent: 50,
    // Software can be copied once downloaded, so some shops refund it only before the first download.
    softwareOnlyIfNotDownloaded: true,
    policyText:
      "If something is not right, ask for a refund from your account within the window above and tell us what happened. We read every request.",
    format: "markdown",
  },

  paypal: {
    environment: "sandbox",
    clientId: "",
    // Stored encrypted. The admin API only ever says whether one is saved.
    clientSecret: "",
    webhookId: "",
    enabled: false,
  },

  uploadthing: {
    // Stored encrypted.
    token: "",
    // Only on a paid UploadThing plan. Downloads then go through short lived signed links.
    privateFiles: false,
    signedUrlSeconds: 300,
  },

  invoicing: {
    enabled: false,
    registeredName: "",
    tradeName: "",
    tin: "",
    branchCode: "00000",
    address: "",
    vatStatus: VAT_STATUS.NON_VAT,
    invoicePrefix: "SI",
    // The serial the next invoice gets. Kept in its own counter once invoicing is on.
    firstSerial: 1,
    atpNumber: "",
    footer: "",
  },
});

export const SETTING_KEYS = Object.freeze(Object.keys(DEFAULT_SETTINGS));

/** The settings any visitor may read. paypal, uploadthing and invoicing are trimmed before they go out. */
export const PUBLIC_SETTING_KEYS = Object.freeze([
  "store",
  "theme",
  "homepage",
  "navigation",
  "visibility",
  "notice",
  "donations",
  "refunds",
]);
