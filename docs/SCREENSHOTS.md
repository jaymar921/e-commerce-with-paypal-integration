# Screenshots

What the template looks like once it has some products and a month of orders
in it. Every picture here was taken from `npm run dev:all` on a local machine,
running the code in this repo unchanged.

## How these were made

The shop in the pictures, "Driftwood Supply", is made up. Its data was put in
through the app's own services rather than typed into the database by hand:
the products and settings went through the same functions the back office
calls, and each order was settled through the same `settle()` that handles a
real PayPal capture. That way the stock, the invoice numbers and the ledger
entries are the ones the shop would have written itself.

Two things differ from a real install:

- PayPal was never contacted. The keys on the PayPal tab are placeholders, so
  the cart shows "PayPal could not be loaded" where the buttons would be. With
  real sandbox or live keys the PayPal buttons appear in that box.
- Product photos are simple drawings served from the site itself. A real shop
  uploads its photos to UploadThing from the Products tab.

The storefront is 1280 px wide, the back office 1440 px, and the phone
pictures 390 px.

## The storefront

### Homepage

The homepage is built from sections on the back office's Homepage tab. This
one has a hero, a featured grid, a grid of products on sale, category tiles,
a text block and a donation call.

![Homepage](screenshots/storefront-home.png)

When a sale or notice popup is switched on, a first time visitor gets it once
per change.

![Sale popup](screenshots/storefront-notice.png)

### Shop and product pages

Each nav section lists its products, with search and sorting.

![Shop section](screenshots/storefront-shop.png)

A physical product, with photos and a description written in Markdown.

![Physical product](screenshots/storefront-product.png)

Software shows the current version and its size, with tabs for the changelog
and older versions.

![Software product](screenshots/storefront-product-software.png)

### Cart and checkout

Prices, shipping and the total are worked out on the server. The delivery
address is filled in from the account.

![Cart](screenshots/storefront-cart.png)

### Donations

![Donation page](screenshots/storefront-donate.png)

### The shopper's account

Orders, with their payment status.

![Account orders](screenshots/account-orders.png)

An order page, with delivery and tracking, the printable sales invoice, and
the button for asking for a refund.

![Order and invoice](screenshots/account-invoice.png)

Software they have bought, with the changelog for each version.

![Downloads](screenshots/account-downloads.png)

### On a phone

<p>
  <img src="screenshots/mobile-home.png" alt="Homepage on a phone" width="300">
  <img src="screenshots/mobile-product.png" alt="Product on a phone" width="300">
</p>

## The back office

### Signing in

The sign in form only exists at `ADMIN_PATH`. Accounts come from
`npm run admin -- create`.

![Admin sign in](screenshots/admin-signin.png)

### Overview

Money taken, refunds, PayPal fees, a daily chart of sales and donations, best
sellers, what needs doing, and the setup checklist.

![Overview](screenshots/admin-overview.png)

### Orders, products and refunds

Orders can be searched by number, invoice, name or email, and filtered by
status or by what still has to ship.

![Orders](screenshots/admin-orders.png)

![Products](screenshots/admin-products.png)

A buyer's refund request waits here until it is approved (which refunds
through PayPal) or declined. The policy is set below it.

![Refunds](screenshots/admin-refunds.png)

### Storefront settings

![Homepage builder](screenshots/admin-homepage.png)

![Store and theme](screenshots/admin-theme.png)

![Navigation and maintenance](screenshots/admin-navigation.png)

![Sale or notice popup](screenshots/admin-notice.png)

![Donations](screenshots/admin-donations.png)

### Money

The PayPal keys. The secret is stored encrypted and never sent back to the
browser; the form only says which one is saved.

![PayPal](screenshots/admin-paypal.png)

Invoicing, and the books opened for a date range: the quarterly percentage
tax worksheet, the sales book, and the general ledger with its trial
balance. Each one downloads as CSV.

![Invoicing and books](screenshots/admin-books.png)

Manual entries for anything that is not a sale, such as capital and
expenses. Entries are voided, never edited.

![Ledger](screenshots/admin-ledger.png)

### System

![File storage](screenshots/admin-storage.png)

![Security](screenshots/admin-security.png)
