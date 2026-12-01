# Running it locally

This gets the shop running on your machine, with test payments through
PayPal's sandbox. Allow about twenty minutes the first time, most of it spent
creating the free accounts.

## What you need

- **Node.js 20.12 or newer.** Check with `node -v`. Version 22 is what CI uses.
- **A MongoDB database.** Either of these works:
  - A free MongoDB Atlas cluster (the same one you will use in production is fine, with a different database name), or
  - MongoDB Community Server installed locally.
- **A PayPal developer account** for sandbox test payments. Optional until you want to test checkout.
- **An UploadThing account** for photos and software files. Optional until you want to upload something.

## 1. Get the code and install

```bash
git clone https://github.com/jaymar921/e-commerce-with-paypal-integration.git my-shop
cd my-shop
npm install
```

## 2. Point it at a database

```bash
cp .env.example .env
```

Open `.env` and set `MONGODB_URI`. The part after the last `/` and before `?`
is the database name.

- **Atlas:** in your cluster, press *Connect*, then *Drivers*, and copy the string. Replace `<password>` with the database user's password (URL encode it if it has `@ : / ? #` in it) and add a database name:

  ```
  MONGODB_URI=mongodb+srv://shopuser:s3cret@cluster0.abcde.mongodb.net/myshop-dev?retryWrites=true&w=majority
  ```

  Under *Network Access*, allow your current IP address.

- **Local MongoDB:**

  ```
  MONGODB_URI=mongodb://127.0.0.1:27017/myshop-dev
  ```

That is the only line you have to set. The other one, `ADMIN_PATH`, is where
the back office lives. It defaults to `/admin`; change it to something only you
know, like `/manage-7f3k9q`, and the back office (and its API) simply does not
exist anywhere else:

```
ADMIN_PATH=/manage-7f3k9q
```

Restart `npm run dev:all` after changing it.

## 3. Create your admin account

```bash
npm run admin -- create
```

or pick the username:

```bash
npm run admin -- create maria
```

It prints a temporary password once. It lasts 24 hours and only lets you set a
real password, so do that next. Lost it? `npm run admin -- reset maria`.

## 4. Start it

```bash
npm run dev:all
```

- The shop: http://localhost:5173
- The back office: http://localhost:5173/admin, or your `ADMIN_PATH`
- The API answers on http://localhost:4000, but you never need to call it directly. Vite forwards `/api` to it, which is the same arrangement Vercel uses in production.

Sign in there, set your password (14 characters or more), and the tour
starts. The setup checklist on the Overview tab lists what is left.

## 5. Connect UploadThing (for photos and downloads)

1. Sign in at uploadthing.com and create an app.
2. Open *API Keys* and copy the **token** (the long one labelled V7).
3. In the back office, go to *File storage*, paste it, save, and press *Test connection*.

Uploads go from your browser straight to UploadThing. If the upload button
fails with a network error, check that a browser extension is not blocking
`*.ingest.uploadthing.com`.

## 6. Connect PayPal's sandbox (for test payments)

1. Sign in at developer.paypal.com and open *Apps and Credentials*. Make sure the toggle at the top says **Sandbox**.
2. Create an app (type *Merchant*). Copy its **Client ID** and **Secret**.
3. In the back office, go to *PayPal*, choose *Sandbox*, paste both, tick *Take payments* and save. Press *Test connection*.
4. Under *Testing tools* > *Sandbox accounts* PayPal has made you a personal (buyer) account. Use its email and password when the PayPal window opens at checkout.

**Webhooks locally.** PayPal cannot reach `localhost`, so the webhook is not
needed to test buying: the order is captured the moment the buyer comes back
from PayPal. The webhook only matters for refunds or chargebacks started from
inside PayPal, and you can set it up once the site is deployed. If you do want
it locally, run a tunnel (for example `cloudflared tunnel --url http://localhost:5173`)
and register `https://<tunnel host>/api/checkout/webhook`.

## 7. Try a purchase

1. Add a product under *Products*, tick *On sale*, and save.
2. In another browser (or a private window), open the shop, create a shopper account, add the product to the cart and pay with the sandbox buyer.
3. The order shows on the shopper's account and on the admin *Orders* tab.

Sandbox orders are kept apart: they never get an invoice number and never go
in the ledger, and they stop counting once you switch PayPal to live.

## Running the tests

```bash
npm test
```

The API tests start a throwaway MongoDB in memory, so they never touch your
database. The first run downloads the MongoDB binary (around 100 MB), and on
Windows the first start can take a while as the antivirus scans it.

## Troubleshooting

| What you see | What to do |
|---|---|
| "The shop is not answering" | The API is not running, or `MONGODB_URI` is wrong. Run `npm run dev:api` on its own and read the first lines. |
| `MongoServerSelectionError` | Atlas is refusing your IP. Add it under *Network Access*. |
| "That temporary password has expired" | `npm run admin -- reset <username>` |
| The back office says "Nothing here" | You are not at the `ADMIN_PATH` in `.env`. `npm run admin -- create` prints the right address. |
| Locked out after wrong passwords | Wait fifteen minutes, or reset the password from the terminal. |
| Lost the phone with the authenticator code | `npm run admin -- reset-2fa <username>` |
| PayPal buttons do not appear | Payments are off, the client id is missing, or an ad blocker is stopping `paypal.com`. |
| Saved PayPal secret shows as "cannot be read" | The connection string changed since it was saved, so the encryption key changed. Paste the secret again. |
