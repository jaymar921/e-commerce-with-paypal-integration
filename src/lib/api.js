/**
 * The one way the browser talks to the API.
 *
 * Always a relative /api/... on the same origin (the Vite proxy locally,
 * Vercel in production), so the session cookies are first party and
 * SameSite=Strict works. Every write is JSON, which is part of the CSRF
 * defence on the server.
 */

export class ApiError extends Error {
  constructor(message, { status, code, field, problems } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
    this.problems = problems;
  }
}

/**
 * The admin gateway path (ADMIN_PATH on the server), once the page has been
 * opened at it. Admin API calls carry it in a header; without it the server
 * answers 404. It is kept in memory only, never in storage.
 */
let adminGateway = null;

export function setAdminGateway(path) {
  adminGateway = path;
}

async function request(method, path, body) {
  const options = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
  if (adminGateway && path.startsWith("/admin")) options.headers["X-Admin-Gateway"] = adminGateway;
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch {
    throw new ApiError("Could not reach the server. Check your connection and try again.", { status: 0 });
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok === false) {
    throw new ApiError(payload?.message ?? `The server answered ${response.status}`, {
      status: response.status,
      code: payload?.error,
      field: payload?.field,
      problems: payload?.problems,
    });
  }
  return payload;
}

export const api = {
  get: (path) => request("GET", path),
  post: (path, body = {}) => request("POST", path, body),
  put: (path, body = {}) => request("PUT", path, body),
  del: (path) => request("DELETE", path),
};

/** Builds a query string, leaving out empty values. */
export function qs(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}
