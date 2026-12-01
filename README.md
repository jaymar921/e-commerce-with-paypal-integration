# Storefront with PayPal

A shop you can deploy in an afternoon and then run entirely from its own admin
page. It sells physical goods (shipped to an address) and software (downloaded
from the buyer's account after payment), takes payment through PayPal, keeps
double entry books, and can issue numbered sales invoices for sellers
registered with the Philippine BIR.

The deploy needs one environment variable, the MongoDB connection string,
plus an optional `ADMIN_PATH` that moves the back office off `/admin`.
Everything else, including the PayPal and UploadThing keys, is entered on the
admin page and stored encrypted.

Built with React and Vite on the front, an Express API on Node, MongoDB for
storage, and made to run on Vercel.

## Screenshots

A made up shop running locally on this code, with a month of demo orders in
it. There are more, one for every back office tab, in
[docs/SCREENSHOTS.md](docs/SCREENSHOTS.md).

![The storefront homepage](docs/screenshots/storefront-home.png)

| Product page | Order and invoice |
|---|---|
| ![Software product page](docs/screenshots/storefront-product-software.png) | ![Order page with its sales invoice](docs/screenshots/account-invoice.png) |

| Back office overview | Books and trial balance |
|---|---|
| ![Admin overview](docs/screenshots/admin-overview.png) | ![Invoicing and books](docs/screenshots/admin-books.png) |

## What it does

**For shoppers**

- A homepage the shop owner builds from sections: heroes, banners, product grids, category tiles, text, a donation call
- Sections in the nav bar for each kind of product, plus search and sorting
- Product pages with photos, a description in Markdown or BBCode, and for software, the current version's changelog and older versions
- A cart, checkout through PayPal, and a delivery address filled in from the account
- An account with orders, printable invoices, downloads, refund requests and the saved address
- A walkthrough on the first visit, and a sale or notice popup when the shop has one

**For the shop owner, in the back office** (at `/admin`, or wherever `ADMIN_PATH` puts it)

- Sales overview: money taken, refunded, fees, best sellers, a daily chart and a setup checklist
- Products: physical with stock, or software with versioned files on UploadThing; prices, sale prices with an end date, currency
- Orders: shipping status and tracking, refunds through PayPal
- Refund policy: none, partial (up to a percentage) or full, with a time window
- Homepage builder, theme colours and fonts, nav sections, extra links
- Maintenance switches for the homepage, the shop and checkout
- Donations page with a supporters list
- E-invoicing on or off, BIR registration details, sales book, journal, general ledger, trial balance and a quarterly tax worksheet, with CSV export
- A ledger for everything else (expenses, capital), where entries are voided rather than edited
- Security: password, authenticator app codes, and an audit log
- A walkthrough the first time an admin signs in

Admin accounts are only ever created from a terminal with `npm run admin`.
There is no admin sign up page. Set `ADMIN_PATH` in `.env` to move the back
office to an address only you know; until someone opens that exact address,
the sign in form does not exist and the admin API answers 404.

## Quick start

```bash
git clone https://github.com/jaymar921/e-commerce-with-paypal-integration.git
cd e-commerce-with-paypal-integration
npm install
cp .env.example .env          # put your MongoDB connection string in it
npm run admin -- create       # prints a one time password
npm run dev:all               # shop on http://localhost:5173, API on 4000
```

Open http://localhost:5173/admin (or your `ADMIN_PATH`), sign in with what the
script printed, set a real password, and follow the tour.

## Documentation

| Guide | For |
|---|---|
| [docs/LOCAL-SETUP.md](docs/LOCAL-SETUP.md) | Running it on your own machine, step by step |
| [docs/DEPLOY-VERCEL.md](docs/DEPLOY-VERCEL.md) | Putting it on Vercel with MongoDB Atlas, PayPal and UploadThing |
| [docs/ADMIN-GUIDE.md](docs/ADMIN-GUIDE.md) | Using the back office once it is running |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the code is laid out and how a payment flows through it |
| [docs/SCREENSHOTS.md](docs/SCREENSHOTS.md) | What every page looks like, shopper side and back office |
| [SECURITY.md](SECURITY.md) | The security model, mapped to the OWASP Top 10, and how to report a problem |

## Commands

| Command | What it does |
|---|---|
| `npm run dev:all` | Front end and API together, with reload |
| `npm run dev` / `npm run dev:api` | One half only |
| `npm run admin -- <command>` | Create, reset, list, revoke or delete admin accounts |
| `npm test` | Unit tests and API tests against a throwaway in-memory MongoDB |
| `npm run lint` | ESLint |
| `npm run build` | Production build into `dist/`, and `vercel.json` refreshed from `security-headers.js` |
| `npm start` | The API as a plain Node server, for hosts other than Vercel |

## License

MIT. See [LICENSE](LICENSE).
