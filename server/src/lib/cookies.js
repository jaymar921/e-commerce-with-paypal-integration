/**
 * Reading and writing the session cookies.
 *
 * Express 5 does not parse cookies on its own, and cookie-parser would be a
 * dependency for two names, so the two functions live here.
 */

export function parseCookies(header) {
  if (typeof header !== "string" || header === "") return {};
  const jar = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 1) continue;
    const name = part.slice(0, index).trim();
    if (name === "" || Object.hasOwn(jar, name)) continue;
    let value = part.slice(index + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try {
      jar[name] = decodeURIComponent(value);
    } catch {
      jar[name] = value;
    }
  }
  return jar;
}

const NAME_SHAPE = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/;

/**
 * The defaults are the safe ones: HttpOnly so no script can read the session,
 * SameSite=Strict so the browser never sends it on a request another site
 * started, Secure on https.
 */
export function serializeCookie(name, value, options = {}) {
  if (!NAME_SHAPE.test(name)) throw new Error(`Unsafe cookie name: ${name}`);
  const { maxAge, path = "/", httpOnly = true, secure = true, sameSite = "Strict" } = options;
  const parts = [`${name}=${encodeURIComponent(value)}`];
  if (path) parts.push(`Path=${path}`);
  if (typeof maxAge === "number") parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  if (httpOnly) parts.push("HttpOnly");
  if (secure) parts.push("Secure");
  if (sameSite) parts.push(`SameSite=${sameSite}`);
  return parts.join("; ");
}

/** Whether this request came in over https, as the proxy in front of us saw it. */
export function isSecureRequest(req) {
  return req.secure === true || req.protocol === "https";
}

/**
 * The __Host- prefix tells the browser to refuse the cookie unless it is
 * Secure, has Path=/ and no Domain, so a sibling subdomain cannot plant or
 * overwrite it. Browsers only accept it over https, so plain http on the dev
 * server falls back to the bare name.
 */
export function cookieName(req, base) {
  return isSecureRequest(req) ? `__Host-${base}` : base;
}

export function appendCookie(res, value) {
  const existing = res.getHeader("Set-Cookie");
  const list = Array.isArray(existing) ? existing : existing ? [String(existing)] : [];
  res.setHeader("Set-Cookie", [...list, value]);
}
