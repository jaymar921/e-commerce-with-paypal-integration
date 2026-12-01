/**
 * Everything the server reads from its environment, in one place.
 *
 * On purpose that is almost nothing. The only value an operator has to set is
 * MONGODB_URI; ADMIN_PATH is optional. The PayPal and UploadThing keys are
 * entered on the admin page and stored encrypted in the database (see
 * lib/secretBox.js), so a fresh deploy needs one variable and a terminal to
 * create the first admin.
 *
 * NODE_ENV, PORT and VERCEL are set by the platform, not by you.
 */

// Locally, .env is loaded by Node itself; on Vercel the variables are already
// in process.env and there is no file to load.
try {
  process.loadEnvFile?.();
} catch {
  // No .env file, which is normal in production.
}

const uri = (process.env.MONGODB_URI ?? "").trim();

/**
 * The database name comes from the path of the connection string, the way
 * the MongoDB tools read it: mongodb+srv://user:pass@host/mystore?... uses
 * "mystore". Without one, "storefront".
 */
function databaseName(connection) {
  const match = connection.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/);
  const name = match ? decodeURIComponent(match[1]) : "";
  return /^[A-Za-z0-9_-]{1,63}$/.test(name) ? name : "storefront";
}

/**
 * Where the back office lives. "/admin" unless ADMIN_PATH says otherwise.
 * It cannot take a path the shop already uses, and an invalid value stops
 * the server from starting rather than quietly falling back, so a typo never
 * leaves the back office somewhere you did not expect.
 */
const RESERVED = new Set(["api", "assets", "shop", "p", "cart", "account", "signin", "signup", "donate", "refund-policy"]);

function adminPath(raw) {
  const value = (raw ?? "").trim();
  if (value === "") return "/admin";
  const withSlash = value.startsWith("/") ? value : `/${value}`;
  if (!/^\/[A-Za-z0-9_-]{3,64}$/.test(withSlash) || RESERVED.has(withSlash.slice(1).toLowerCase())) {
    throw new Error(
      `ADMIN_PATH must be one path segment of 3 to 64 letters, digits, dashes or underscores, and not one the shop uses (${[...RESERVED].join(", ")}). Got "${value}".`,
    );
  }
  return withSlash;
}

const isVercel = process.env.VERCEL === "1";
const isProduction = process.env.NODE_ENV === "production" || isVercel;

const env = Object.freeze({
  mongo: Object.freeze({
    uri,
    dbName: databaseName(uri),
    configured: uri !== "",
  }),
  adminPath: adminPath(process.env.ADMIN_PATH),
  isProduction,
  isVercel,
  port: Number.parseInt(process.env.PORT ?? "4000", 10) || 4000,
});

export default env;
