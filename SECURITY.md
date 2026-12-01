# Security

This repository is public and meant to be deployed by people who will not read
all of it, so the defaults are the strict ones. This page explains what the
app does about each item in the OWASP Top 10 (2021), what it leaves to you,
and how to report a problem.

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's *Report a vulnerability*
button on the repository's Security tab, which opens a private advisory.
Include what you found, how to reproduce it, and what it lets someone do.

## What you are responsible for

- **Set `ADMIN_PATH`** to something other than `/admin`.
- **Keep `MONGODB_URI` secret** and give its database user access to this one database only. It is the root of everything: the stored PayPal and UploadThing keys are encrypted with a key derived from it.
- **Turn on the authenticator code** for every admin account (Security tab).
- **Keep dependencies current.** Dependabot is configured; merge its pull requests. CI fails on a high severity advisory in a production dependency.
- **Use private files on UploadThing** if your plan allows it, so download links expire.
- **Run admin commands only on a trusted machine**, and do not leave the `.env` file on a shared one.

## OWASP Top 10

### A01 Broken access control

- Every protected route names its guard (`requireAdmin`, `requireAccount`) explicitly; the admin router applies `requireAdmin` before any route in it.
- An admin with a temporary password can reach only the password change route.
- A shopper only ever reads their own orders: every query filters on the session's account id, never on an id from the request.
- Downloads are checked against a paid, not fully refunded order on every request, and the file key comes from the product record, never from the request.
- Prices, totals and shipping are calculated on the server. The browser only sends product ids and quantities.
- The maintenance switches are enforced by the API (503), not just hidden in the page.

### A02 Cryptographic failures

- Passwords: scrypt (N=16384, r=8, p=1) with a per password salt; hashes are upgraded on sign in if the cost is raised.
- Session tokens: 256 random bits; the database stores only their SHA-256.
- PayPal secret, UploadThing token and TOTP secrets: AES-256-GCM, key derived with HKDF from `MONGODB_URI`. A database dump alone does not expose them.
- IP addresses are stored only as a keyed HMAC, for rate limits and the audit log.
- HSTS is sent on every page and API response.

### A03 Injection

- Every input is type checked before use (`lib/validate.js`): a field that must be text and arrives as `{"$ne": null}` is refused, so it can never become a query operator.
- As a backstop, any JSON body containing a key that starts with `$`, contains a `.`, or is `__proto__`/`constructor`/`prototype` is refused outright.
- The query string parser is the simple one, so `?a[b]=1` stays a string.
- Search text is regex escaped before it reaches MongoDB.
- No HTML is ever set from data. Markdown is rendered with raw HTML dropped; BBCode is parsed into React elements; links and images are limited to `https:`, `http:`, `mailto:` and same site paths. ESLint fails the build on `dangerouslySetInnerHTML`.
- CSV exports prefix cells that start with `= + - @` so they cannot run as spreadsheet formulas.

### A04 Insecure design

- Admin accounts exist only through `npm run admin`, which needs the database credentials. There is no admin sign up and no reset by email.
- The back office lives at `ADMIN_PATH`. Without that exact path, the page shows "Nothing here" and every `/api/admin/*` call answers 404, so the sign in form cannot be found by scanning. Checking whether a path is the gateway is rate limited. This is defence in depth; the passwords, second factor and lockouts are the actual lock.
- Settling a payment is one conditional update, so it cannot happen twice. The amount PayPal captured is compared to the order before it is accepted.
- Refunds take a short lock per order and are capped by the policy unless the admin explicitly overrides, which is logged.
- Ledger entries cannot be edited or deleted, only voided by a reversing entry.
- Invoice numbers come from an atomic counter that cannot be lowered.

### A05 Security misconfiguration

- Content Security Policy on every page (`security-headers.js`): scripts only from this site and PayPal, no inline script, no framing (`frame-ancestors 'none'`), `object-src 'none'`.
- The API sends `default-src 'none'`, `no-store`, `nosniff`, and no `X-Powered-By`.
- Errors return a generic message; driver errors and stack traces stay in the server log.
- `trust proxy` is exactly one hop, so a client cannot choose its own IP address with `X-Forwarded-For`.
- No source maps in the production build. The back office sets `noindex`, and its address is not listed in `robots.txt` or anywhere in the bundle.

### A06 Vulnerable and outdated components

- Dependabot for npm and GitHub Actions, weekly.
- CI runs `npm audit --omit=dev --audit-level=high`.
- `effect` and `@effect/platform` (pulled in by UploadThing) are pinned through `overrides` to versions with the published advisories fixed.

### A07 Identification and authentication failures

- Admin passwords at least 14 characters, shopper passwords at least 10, refusing obvious ones and ones containing the username or email.
- Five wrong attempts pause an account for fifteen minutes, on top of per address limits on every sign in route.
- A login for an unknown name costs the same time as a wrong password, so timing does not reveal who has an account.
- Optional TOTP for admins, with replay protection (a code cannot be used twice).
- Sessions: HttpOnly, Secure, SameSite=Strict cookies with the `__Host-` prefix over https. Admin sessions end after 30 idle minutes or 12 hours. A new token is issued on every sign in. Changing a password signs out every other session.

### A08 Software and data integrity failures

- PayPal webhooks are verified by PayPal's own signature check against the raw request body before anything is done with them.
- UploadThing callbacks are verified by the UploadThing SDK's signature check.
- CI uses `npm ci` against the committed lockfile.
- Cross-site request forgery: SameSite=Strict cookies, plus every write must come from this site (`Sec-Fetch-Site`, or `Origin` matching `Host`), plus writes must be JSON, which an HTML form on another site cannot send.

### A09 Security logging and monitoring failures

- The audit log records every admin sign in (including failures and lockouts), settings change (field names only, never values), product change, price change, refund, refund decision, ledger entry and void, with a hashed address and a timestamp. Kept for a year, readable on the Security tab.
- Rate limit hits answer 429 with `Retry-After`.

### A10 Server side request forgery

- The server only ever calls two kinds of host: PayPal's API (one of two fixed base URLs, chosen by the sandbox/live setting) and UploadThing through its SDK. No URL from input is ever fetched by the server. Image addresses the admin types are only rendered by the browser.

## Known limits

- **No email.** The deploy has no SMTP server, so there is no email verification for shoppers and no password reset by email. A shopper who forgets their password needs the admin's help; the email on an account is a contact detail, not proof of identity.
- **Sign up says when an email is taken.** It would be confusing not to. The sign up rate limit (five an hour per address) is what stops anyone using it to check addresses at scale.
- **Free UploadThing plan.** Software file URLs are public but unguessable. They are only handed to owners, but a buyer could share one. Private files fix this.
- **`style-src 'unsafe-inline'`.** Needed for the theme's CSS variables and for PayPal's SDK. Script is not affected.
