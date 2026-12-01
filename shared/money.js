/**
 * Money, shared by the browser and the server.
 *
 * Every amount in the database is an integer in the currency's minor unit
 * (cents for USD, centavos for PHP, whole yen for JPY), so adding up an order
 * never goes through floating point. It only becomes a decimal string at the
 * edges: when PayPal is called, and when a price is printed.
 */

/**
 * The currencies PayPal will take an order in, with the number of decimals
 * each one uses. HUF, JPY and TWD are whole numbers only at PayPal.
 */
export const CURRENCIES = Object.freeze({
  AUD: { decimals: 2, label: "Australian dollar" },
  BRL: { decimals: 2, label: "Brazilian real" },
  CAD: { decimals: 2, label: "Canadian dollar" },
  CZK: { decimals: 2, label: "Czech koruna" },
  DKK: { decimals: 2, label: "Danish krone" },
  EUR: { decimals: 2, label: "Euro" },
  HKD: { decimals: 2, label: "Hong Kong dollar" },
  HUF: { decimals: 0, label: "Hungarian forint" },
  ILS: { decimals: 2, label: "Israeli new shekel" },
  JPY: { decimals: 0, label: "Japanese yen" },
  MYR: { decimals: 2, label: "Malaysian ringgit" },
  MXN: { decimals: 2, label: "Mexican peso" },
  TWD: { decimals: 0, label: "New Taiwan dollar" },
  NZD: { decimals: 2, label: "New Zealand dollar" },
  NOK: { decimals: 2, label: "Norwegian krone" },
  PHP: { decimals: 2, label: "Philippine peso" },
  PLN: { decimals: 2, label: "Polish złoty" },
  GBP: { decimals: 2, label: "Pound sterling" },
  SGD: { decimals: 2, label: "Singapore dollar" },
  SEK: { decimals: 2, label: "Swedish krona" },
  CHF: { decimals: 2, label: "Swiss franc" },
  THB: { decimals: 2, label: "Thai baht" },
  USD: { decimals: 2, label: "US dollar" },
});

export const CURRENCY_CODES = Object.freeze(Object.keys(CURRENCIES));

/** The largest single price the store accepts, in major units. A typo guard, not a business rule. */
export const MAX_PRICE_MAJOR = 1_000_000;

export function isCurrency(code) {
  return typeof code === "string" && Object.hasOwn(CURRENCIES, code);
}

export function decimalsOf(currency) {
  return CURRENCIES[currency]?.decimals ?? 2;
}

/** 1999 USD -> "19.99". 1999 JPY -> "1999". The string PayPal expects. */
export function toDecimalString(minor, currency) {
  const decimals = decimalsOf(currency);
  const value = Math.round(Number(minor) || 0);
  if (decimals === 0) return String(value);
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const factor = 10 ** decimals;
  const whole = Math.floor(abs / factor);
  const fraction = String(abs % factor).padStart(decimals, "0");
  return `${sign}${whole}.${fraction}`;
}

/**
 * "19.99" -> 1999. Returns null for anything that is not a plain positive or
 * zero decimal with at most the currency's number of places, so "1e3",
 * "0x10" and "12.345" are all refused rather than guessed at.
 */
export function parseMajor(input, currency) {
  const decimals = decimalsOf(currency);
  const text = typeof input === "number" ? String(input) : typeof input === "string" ? input.trim() : "";
  const pattern = decimals === 0 ? /^\d{1,9}$/ : new RegExp(`^\\d{1,9}(\\.\\d{1,${decimals}})?$`);
  if (!pattern.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const minor = Number(whole) * 10 ** decimals + Number(fraction.padEnd(decimals, "0") || 0);
  if (minor > MAX_PRICE_MAJOR * 10 ** decimals) return null;
  return minor;
}

/** A price for people to read, in the browser's locale. */
export function formatMoney(minor, currency, locale) {
  const decimals = decimalsOf(currency);
  const major = (Number(minor) || 0) / 10 ** decimals;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(major);
  } catch {
    return `${toDecimalString(minor, currency)} ${currency}`;
  }
}

/** A percentage of an amount, rounded half up to the minor unit. */
export function percentOf(minor, percent) {
  return Math.round((Number(minor) * Number(percent)) / 100);
}
