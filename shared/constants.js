/**
 * Names that both halves of the app have to agree on. A typo in one of these
 * on either side fails at import time instead of quietly matching nothing.
 */

export const PRODUCT_TYPES = Object.freeze({
  PHYSICAL: "physical",
  SOFTWARE: "software",
});

export const TEXT_FORMATS = Object.freeze({
  MARKDOWN: "markdown",
  BBCODE: "bbcode",
});

export const ORDER_KINDS = Object.freeze({
  PURCHASE: "purchase",
  DONATION: "donation",
});

export const ORDER_STATUS = Object.freeze({
  CREATED: "created",
  PENDING: "pending",
  COMPLETED: "completed",
  DENIED: "denied",
  PARTIALLY_REFUNDED: "partially_refunded",
  REFUNDED: "refunded",
});

export const ORDER_STATUS_LABELS = Object.freeze({
  created: "Awaiting payment",
  pending: "Payment pending",
  completed: "Paid",
  denied: "Payment failed",
  partially_refunded: "Partly refunded",
  refunded: "Refunded",
});

/** An order in one of these gives the buyer what they paid for. */
export const PAID_STATUSES = Object.freeze([ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_REFUNDED]);

export const FULFILLMENT_STATUS = Object.freeze({
  UNFULFILLED: "unfulfilled",
  SHIPPED: "shipped",
  DELIVERED: "delivered",
  NOT_REQUIRED: "not_required",
});

export const REFUND_MODES = Object.freeze({
  NONE: "none",
  PARTIAL: "partial",
  FULL: "full",
});

export const REFUND_MODE_LABELS = Object.freeze({
  none: "No refunds",
  partial: "Partial refunds only",
  full: "Full refunds",
});

export const REFUND_REQUEST_STATUS = Object.freeze({
  OPEN: "open",
  APPROVED: "approved",
  DECLINED: "declined",
});

export const VAT_STATUS = Object.freeze({
  NON_VAT: "non-vat",
  VAT: "vat",
});

/** The Philippine VAT rate. Only used when the seller is VAT registered. */
export const VAT_RATE_PERCENT = 12;

/** Percentage tax for non-VAT sellers under Section 116 of the Tax Code. */
export const PERCENTAGE_TAX_PERCENT = 3;

/** The chart of accounts the ledger posts to. Manual entries may use any of these. */
export const LEDGER_ACCOUNTS = Object.freeze({
  CASH_PAYPAL: "Cash in PayPal",
  CASH: "Cash on hand / bank",
  SALES: "Sales",
  SHIPPING_INCOME: "Shipping income",
  OUTPUT_VAT: "Output VAT payable",
  SALES_RETURNS: "Sales returns and refunds",
  DONATIONS: "Other income, donations",
  PAYPAL_FEES: "PayPal fees",
  COST_OF_GOODS: "Cost of goods sold",
  INVENTORY: "Inventory",
  HOSTING: "Hosting and domain expense",
  SUPPLIES: "Supplies expense",
  SHIPPING_EXPENSE: "Shipping expense",
  TAXES: "Taxes and licenses",
  OTHER_EXPENSE: "Other expense",
  OWNER_EQUITY: "Owner's capital",
  OWNER_DRAWINGS: "Owner's drawings",
});

export const LEDGER_ACCOUNT_LIST = Object.freeze(Object.values(LEDGER_ACCOUNTS));

/** The sections the homepage can be built from. The admin editor and the renderer both read this. */
export const SECTION_TYPES = Object.freeze({
  HERO: "hero",
  BANNER: "banner",
  PRODUCTS: "products",
  CATEGORIES: "categories",
  TEXT: "text",
  DONATE: "donate",
});

export const SECTION_LABELS = Object.freeze({
  hero: "Hero",
  banner: "Banner",
  products: "Product grid",
  categories: "Category tiles",
  text: "Text block",
  donate: "Donation call",
});

export const PREVIEW_PATHS = Object.freeze({
  ADMIN: "/admin",
});
