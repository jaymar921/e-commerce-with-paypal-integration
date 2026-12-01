import { ObjectId } from "mongodb";

/**
 * Input checking.
 *
 * Every value that reaches a query or a document goes through one of these
 * first, and each one checks the type before anything else. That is most of
 * the defence against NoSQL injection: a body of {"email": {"$ne": null}}
 * fails at "must be text" and never becomes a query operator.
 *
 * They throw a ValidationError, which the error handler in app.js turns into
 * a 400 with the field name, so a form can point at the right input.
 */

export class ValidationError extends Error {
  constructor(message, field = null, status = 400) {
    super(message);
    this.name = "ValidationError";
    this.field = field;
    this.status = status;
  }
}

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message ?? code);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

export const notFound = (message = "Not found") => new HttpError(404, "not_found", message);
export const forbidden = (message = "Not allowed") => new HttpError(403, "forbidden", message);

// Control characters other than tab and newline have no business in user text.
// eslint-disable-next-line no-control-regex -- matching them is the point
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Text. Trimmed, control characters removed, length checked.
 * `multiline` keeps newlines; otherwise runs of whitespace collapse to one space.
 */
export function text(value, field, { max = 200, min = 0, optional = false, multiline = false, pattern, message } = {}) {
  if (value === undefined || value === null || value === "") {
    if (optional || min === 0) return "";
    throw new ValidationError(`${label(field)} is required`, field);
  }
  if (typeof value !== "string") throw new ValidationError(`${label(field)} must be text`, field);

  let cleaned = value.replace(CONTROL, "").normalize("NFC");
  cleaned = multiline ? cleaned.replace(/\r\n?/g, "\n").trim() : cleaned.replace(/\s+/g, " ").trim();

  if (cleaned.length < min) throw new ValidationError(`${label(field)} must be at least ${min} characters`, field);
  if (cleaned.length > max) throw new ValidationError(`${label(field)} must be ${max} characters or fewer`, field);
  if (pattern && cleaned !== "" && !pattern.test(cleaned)) {
    throw new ValidationError(message ?? `${label(field)} is not in the right format`, field);
  }
  return cleaned;
}

export function integer(value, field, { min = 0, max = Number.MAX_SAFE_INTEGER, optional = false, fallback } = {}) {
  if ((value === undefined || value === null || value === "") && (optional || fallback !== undefined)) {
    return fallback ?? null;
  }
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new ValidationError(`${label(field)} must be a whole number from ${min} to ${max}`, field);
  }
  return number;
}

export function boolean(value, field, { fallback } = {}) {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "boolean") throw new ValidationError(`${label(field)} must be true or false`, field);
  return value;
}

export function oneOf(value, field, allowed, { fallback } = {}) {
  if (value === undefined && fallback !== undefined) return fallback;
  if (!allowed.includes(value)) {
    throw new ValidationError(`${label(field)} must be one of: ${allowed.join(", ")}`, field);
  }
  return value;
}

export function objectId(value, field = "id") {
  if (typeof value !== "string" || !ObjectId.isValid(value) || !/^[a-f0-9]{24}$/i.test(value)) {
    throw new ValidationError(`${label(field)} is not a valid id`, field);
  }
  return new ObjectId(value);
}

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/;

export function email(value, field = "email", { optional = false } = {}) {
  const cleaned = text(value, field, { max: 254, optional });
  if (cleaned === "" && optional) return "";
  if (!EMAIL.test(cleaned)) throw new ValidationError("That email address does not look right", field);
  return cleaned;
}

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slug(value, field = "slug", { max = 80 } = {}) {
  return text(value, field, {
    min: 1,
    max,
    pattern: SLUG,
    message: `${label(field)} can only use lowercase letters, digits and single dashes`,
  });
}

/**
 * A link the admin typed. Either a path on this site ("/shop") or an https
 * address. javascript:, data: and the rest are refused, so a link saved in a
 * banner can never run script when someone clicks it.
 */
export function link(value, field, { optional = true } = {}) {
  const cleaned = text(value, field, { max: 500, optional });
  if (cleaned === "") return "";
  if (/^\/(?!\/)[^\s]*$/.test(cleaned)) return cleaned;
  try {
    const url = new URL(cleaned);
    if (url.protocol === "https:" || url.protocol === "http:") return url.toString();
  } catch {
    // fall through
  }
  throw new ValidationError(`${label(field)} must start with / or https://`, field);
}

/** An image address: https only, because the page is served over https and mixed content is blocked anyway. */
export function imageUrl(value, field, { optional = true } = {}) {
  const cleaned = text(value, field, { max: 1000, optional });
  if (cleaned === "") return "";
  if (/^\/(?!\/)[^\s]*$/.test(cleaned)) return cleaned;
  try {
    const url = new URL(cleaned);
    if (url.protocol === "https:") return url.toString();
  } catch {
    // fall through
  }
  throw new ValidationError(`${label(field)} must be an https:// address`, field);
}

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function color(value, field, { optional = false } = {}) {
  return text(value, field, {
    max: 7,
    optional,
    pattern: HEX_COLOR,
    message: `${label(field)} must be a colour like #1a2b3c`,
  });
}

/** A plain object, or a ValidationError. Arrays and null are not objects here. */
export function object(value, field = "body") {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ValidationError(`${label(field)} must be an object`, field);
  }
  return value;
}

export function array(value, field, { max = 100, optional = false } = {}) {
  if ((value === undefined || value === null) && optional) return [];
  if (!Array.isArray(value)) throw new ValidationError(`${label(field)} must be a list`, field);
  if (value.length > max) throw new ValidationError(`${label(field)} can have at most ${max} entries`, field);
  return value;
}

/** "YYYY-MM-DD" to a Date at UTC midnight. */
export function day(value, field, { optional = false } = {}) {
  if ((value === undefined || value === "" || value === null) && optional) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ValidationError(`${label(field)} must be a date like 2026-01-31`, field);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ValidationError(`${label(field)} is not a real date`, field);
  }
  return date;
}

function label(field) {
  if (!field) return "This value";
  const last = String(field).split(".").pop();
  const spaced = last.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
