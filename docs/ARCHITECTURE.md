# How it fits together

## Layout

```
.
├── index.html, src/           the React app (Vite)
│   ├── main.jsx               routes; the admin area is lazy loaded
│   ├── lib/                   API client, site settings context, cart, theme
│   ├── components/            layout, homepage sections, rich text, PayPal buttons, tour
│   └── pages/                 shop pages, account pages, and admin/ (one file per tab)
│
├── server/src/                the API (Express 5)
│   ├── app.js                 middleware order and the error handler
│   ├── index.js               runs it as a Node server (local, or any host)
│   ├── config/                env.js (MONGODB_URI, ADMIN_PATH) and limits.js
│   ├── db/                    the cached Mongo client and every index
│   ├── lib/                   validation, sessions, cookies, passwords, TOTP,
│   │                          encryption, rate limiting, CSRF and other guards
│   ├── services/              the logic: catalog, checkout, paypal, refunds,
│   │                          ledger, invoicing, settings, uploads, stats, auth
│   └── routes/                thin HTTP handlers over the services
├── server/test/               unit tests and API tests (in-memory MongoDB)
│
├── shared/                    imported by both sides: money, constants, default settings
├── api/index.js               the Vercel function: the same Express app
├── scripts/admin.mjs          the only way to create an admin account
├── scripts/sync-headers.mjs   writes vercel.json from security-headers.js
└── security-headers.js        the CSP and other page headers, in one place
```

`server/src/app.js` exports an app and never calls `listen`, so the same
routing runs locally (`server/src/index.js`) and on Vercel (`api/index.js`).
In development Vite proxies `/api` to the local server, which mirrors Vercel,
so the browser always calls a relative `/api/...` and cookies stay first party.

## Settings

Everything the admin can change lives in the `settings` collection, one
document per key (`store`, `theme`, `homepage`, `navigation`, `visibility`,
`notice`, `donations`, `refunds`, `paypal`, `uploadthing`, `invoicing`).
Defaults are in `shared/defaults.js` and are merged under whatever is saved,
so a new field needs no migration. Each key has a sanitizer in
`services/settings.js` that rebuilds the object from known fields only.

`GET /api/site` gives the browser the public keys. The PayPal secret and the
UploadThing token are sealed with AES-256-GCM (`lib/secretBox.js`) and the
admin API only ever reports whether one is saved and readable.

## The admin gateway

The back office has no fixed route. Any address the shop does not know falls
through to `components/Gateway.jsx`, which asks `POST /api/gateway` whether
its first path segment is `ADMIN_PATH`. Only then is the admin chunk loaded,
mounted at that path. Every admin API call carries the path in an
`X-Admin-Gateway` header, and `lib/gateway.js` answers 404 to `/api/admin/*`
without it. The path is not in the bundle and is only returned by
`/api/site` to a signed in admin.

## Money

Every amount is an integer in the currency's minor unit (`shared/money.js`).
It becomes a decimal string only when sent to PayPal or printed. The store
has one currency; products carry none of their own.

## A purchase, start to finish

1. The cart in `localStorage` holds product ids and quantities only.
2. `POST /api/cart/quote` prices it from the database: sale prices, stock, shipping, anything no longer for sale.
3. The buyer presses the PayPal button. `POST /api/checkout/orders` prices the cart **again**, saves an order (`status: created`), and creates a PayPal order with the same amounts and an item breakdown. Only PayPal's order id goes back to the browser.
4. The buyer approves in PayPal's window. `POST /api/checkout/orders/:id/capture` captures it.
5. `settle()` checks that PayPal took exactly the amount and currency the order asked for, then moves the order from `created` to `completed` in one conditional update. Only the request that wins that update goes on to take stock, issue the invoice and post the ledger entry, so the capture route and a webhook arriving at the same time cannot do it twice.
6. Sandbox orders stop after the stock step: no invoice, no ledger.

Webhooks (`POST /api/checkout/webhook`) are verified by asking PayPal to check
the signature against the raw body, then handled the same way. Refunds and
chargebacks made inside PayPal arrive this way and are recorded against the
order, guarded on PayPal's refund id so nothing is counted twice.

## Software downloads

A software product has `versions`, each with an UploadThing file key. The key
never leaves the server. `POST /api/account/downloads/:productId` checks that
the account owns the product through a paid, not fully refunded order in the
current PayPal environment, then answers with a link: a signed one that
expires, when private files are on.

## Refunds

`services/refunds.js` works out what the policy allows for an order right now
(mode, window, partial percentage, whether software was downloaded). Buyer
requests are stored and wait for the admin. `executeRefund` takes a short
lock on the order, calls PayPal, then records the refund and posts the
reversing ledger entry.

## Books

`services/ledger.js` is double entry. Captured sales post: cash in PayPal (net
of fee), PayPal fees, sales, shipping income and output VAT (12% inside the
price, when VAT registered). Refunds post the reverse. Manual entries must
balance. Nothing is edited; a void posts the reverse and links the two.

`readBooks` builds the journal, general ledger, trial balance, sales book and
the quarterly tax worksheet for a date range.

Invoice numbers come from an atomic counter (`services/counters.js`); the
seller's details are copied onto each invoice when it is issued.

## Rate limits

Every `/api` request passes an in-memory limiter (cheap, per instance).
Anything that matters (sign in, sign up, checkout, downloads, the admin area)
also goes through a MongoDB backed limiter, one atomic upsert per request,
which holds across serverless instances. Numbers are in `config/limits.js`.
