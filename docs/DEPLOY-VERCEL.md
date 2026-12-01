# Deploying to Vercel

The whole app is one Vercel project. The React build is served as static
files, and every `/api/*` request goes to a single serverless function
(`api/index.js`) that runs the same Express app you use locally. `vercel.json`
is already set up for that, along with the security headers.

## Before you start

You need:

- A Vercel account, connected to the GitHub account that holds your copy of this repository
- A MongoDB Atlas cluster (the free M0 tier is enough to start)
- Your PayPal developer account and UploadThing account (see [LOCAL-SETUP.md](LOCAL-SETUP.md) if you have not made them yet)
- Node.js on your own machine, to create the first admin account

## 1. Make your copy of the repository

Press *Use this template* on GitHub (or fork it), so you have your own
repository to deploy from and to keep your changes in.

## 2. Prepare the database

In MongoDB Atlas:

1. **Create a database user** just for the shop, under *Database Access*, with the built in role *Read and write to any database*, or better, a custom role limited to one database (`readWrite` on `myshop`). Use a long generated password.
2. **Allow Vercel to connect**, under *Network Access*. Vercel functions do not have fixed IP addresses, so the usual setting is `0.0.0.0/0` (anywhere). The database user's password is what protects it, so keep it long. If you are on a Vercel plan with static IPs, or use Atlas's Vercel integration, you can narrow this.
3. **Copy the connection string** from *Connect* > *Drivers*, and add the database name:

   ```
   mongodb+srv://shopuser:LONG-PASSWORD@cluster0.abcde.mongodb.net/myshop?retryWrites=true&w=majority
   ```

Pick the Atlas region closest to the Vercel region you will use (Vercel's
default is Washington, D.C., `iad1`; Atlas `us-east-1` matches it). Each API
call talks to the database, so distance shows up as latency.

## 3. Create the Vercel project

1. In Vercel, *Add New* > *Project*, and import your repository.
2. Framework preset: **Vite**. The build command (`npm run build`) and output directory (`dist`) come from `vercel.json`, so leave them.
3. Under *Environment Variables*, add:

   | Name | Value | Environments |
   |---|---|---|
   | `MONGODB_URI` | the connection string from step 2 | Production (and Preview, if you want previews to work) |
   | `ADMIN_PATH` | optional; where the back office lives, for example `/manage-7f3k9q`. Defaults to `/admin` | Production and Preview |

   With a custom `ADMIN_PATH`, the back office and its API answer 404 everywhere else, so the bots that try `/admin` on every site find nothing. Keep the value to yourself, the way you would a bookmark you do not share. Changing it later only needs a redeploy.

   Use a **different database name** for Preview, such as `myshop-preview`, so a preview branch can never touch real orders.

4. Press *Deploy*.

When it finishes, open `https://<your-project>.vercel.app/api/health`. It
should say `{"ok":true,"database":true}`. If `database` is false, the
connection string or Atlas's network access is wrong; the function logs in
Vercel will say which.

## 4. Create the first admin

Admin accounts are made from a terminal that has the database credentials, never from the website. On your own machine:

```bash
git clone <your repository> && cd <it>
npm install
echo 'MONGODB_URI=<the same string you gave Vercel>' > .env
echo 'ADMIN_PATH=<the same path you gave Vercel, if you set one>' >> .env
npm run admin -- create
```

Then open `https://<your-project>.vercel.app/admin` (or your `ADMIN_PATH`), sign in with the printed
password, and set a real one.

Delete that `.env` afterwards if the machine is shared.

## 5. Connect UploadThing

In the back office, *File storage*: paste the UploadThing token, save, and
press *Test connection*.

If you are on a paid UploadThing plan, tick **Private software files**. Every
software download then goes through a link that expires after a few minutes,
rather than a permanent one.

UploadThing calls back to `https://<your domain>/api/uploadthing` after each
upload. That works out of the box on Vercel; you do not need to register it.

## 6. Connect PayPal, sandbox first

1. In developer.paypal.com, **Sandbox** mode, create an app (or reuse the one from local testing). Copy the client id and secret into the back office *PayPal* tab, environment *Sandbox*, and save. Press *Test connection*.
2. In the same PayPal app, under *Webhooks*, add:
   - URL: `https://<your domain>/api/checkout/webhook`
   - Events: *Payment capture completed*, *Payment capture denied*, *Payment capture pending*, *Payment capture refunded*, *Payment capture reversed*

   Copy the **Webhook ID** PayPal shows and paste it on the *PayPal* tab. Without it, every webhook is refused.
3. Tick *Take payments*, save, and buy something with a sandbox buyer account.
4. When it works, switch the PayPal developer dashboard to **Live**, create a live app, register the same webhook there, and paste the live client id, secret and webhook id. Set the environment to *Live* and save.

From that moment orders are real, get invoice numbers (if invoicing is on) and go in the ledger.

## 7. Your own domain

In Vercel, *Settings* > *Domains*, add your domain and follow the DNS
instructions. Then:

- Update the PayPal webhook URL to the new domain (live and sandbox apps both, if you keep using sandbox).
- Visit the site once on the new domain to check the session cookie sticks (it is set as `__Host-` prefixed and needs https, which Vercel provides).

## Updating

Push to your repository's main branch and Vercel redeploys. The database
indexes are created on the first request after a deploy, so there is no
migration step.

To pull in later changes from this template:

```bash
git remote add template https://github.com/jaymar921/e-commerce-with-paypal-integration.git
git pull template main
```

## Things worth knowing on Vercel

- **One region.** The function runs in one region. Put it near your database, not near your customers; the static pages are served from the edge anyway.
- **Timeouts.** `vercel.json` gives the API function 30 seconds, which covers a slow PayPal call. The Hobby plan allows up to 60.
- **File sizes.** Uploads go from the browser straight to UploadThing, so Vercel's 4.5 MB request limit does not apply to them. Software files can be up to 512 MB (change `SIZES.softwareFileMax` in `server/src/config/limits.js`).
- **Rate limits** are stored in MongoDB, so they hold across however many function instances Vercel starts.
- **Cold starts.** The first request after a quiet spell opens the database connection, which takes a second or so. Later requests reuse it.
- **Logs.** Vercel's *Logs* tab shows server errors. They never include passwords, tokens or keys; the audit log in the back office is where admin activity is recorded.
- **Rotating the database password.** Change it in Atlas, update `MONGODB_URI` in Vercel, redeploy, then paste the PayPal secret and UploadThing token again. They were encrypted with a key derived from the old string, and the back office will say they cannot be read until you do.

## Hosting somewhere other than Vercel

The API is a normal Express app. On any Node host:

```bash
npm run build      # the front end, into dist/
npm start          # the API on $PORT (default 4000)
```

Serve `dist/` as static files with every unknown path falling back to
`index.html`, proxy `/api` to the Node process on the same domain, and send
the headers listed in `security-headers.js`. The app trusts exactly one proxy
hop for the client address (`trust proxy` is 1), so put it behind exactly one.
