# The back office

Everything about the shop is run from the back office. It lives at `/admin`
unless `ADMIN_PATH` in the environment moves it somewhere else; at any other
address it does not exist. This is a tour of each tab, in the order you will
probably need them.

## Signing in

There is no sign up page for admins. Accounts are made from a terminal that
has the database connection string:

```bash
npm run admin -- create [username]    # new account, prints a temporary password
npm run admin -- reset <username>     # a fresh temporary password
npm run admin -- reset-2fa <username> # turn off the authenticator code (lost phone)
npm run admin -- list                 # who exists, locked or not, 2FA on or off
npm run admin -- revoke <username>    # sign that account out of every browser
npm run admin -- delete <username>
```

The temporary password only opens the "set your password" screen. Five wrong
attempts pause an account for fifteen minutes. A session ends after thirty
minutes without activity, or twelve hours after sign in, whichever is first.

The first time you get in, a short tour walks through the tabs. You can replay
it from *Security*.

## Overview

Money in for the chosen period (taken, refunded, PayPal fees, what you kept),
a daily chart of sales and donations, best sellers, the latest orders, and
two counters: orders waiting to ship, and refund requests waiting for an
answer. Until the shop is fully set up, a checklist at the top links to each
thing still missing.

While PayPal is in sandbox the numbers are test orders, and the page says so.

## Products

*Add a product* and choose:

- **Physical item.** Has stock (leave it empty for unlimited). Stock goes down when an order is paid. The cart refuses more than is left.
- **Software / download.** After saving, a *Versions* box appears. Upload the file, give it a version number and a changelog, and press *Release*. The newest release becomes the current version, shown on the product page with its changelog. Buyers can download any version from their account.

Every product has:

- A **section** (from the *Navigation* tab), which is where it appears in the nav bar
- A **web address** (`/p/your-product`), made from the name until you change it
- A **price** and an optional **sale price** with an optional end date; the shop shows the old price struck through while the sale runs
- **Photos**, uploaded to UploadThing; the first is the cover, the arrows reorder them, and the text box under each is the description for screen readers
- A **description** in Markdown or BBCode, with a preview
- **On sale** (visible in the shop) and **Featured** (picked up by homepage product grids set to "Featured")

Deleting a product that has been bought hides it instead, so the old orders
still make sense.

## Orders

Every order that reached PayPal, newest first. Filter by status, by sales or
donations, or "to ship". Open one to:

- See the buyer, the delivery address, the PayPal transaction and the fee
- **Mark it shipped** with a carrier and tracking number, then delivered. The buyer sees it on their order page.
- **Refund** it through PayPal, in full or in part. The policy's limit is shown; going past it needs a tick, and the audit log records it.
- View the **invoice**, if one was issued

An order flagged *Oversold* was paid for while the last unit was sold to
someone else. Contact the buyer, and refund or restock.

## Refunds

Set the policy:

- **No refunds**: buyers cannot ask from their account.
- **Partial refunds only**: up to the percentage you set.
- **Full refunds**: up to everything that was paid.

Plus the window in days, and whether software can be refunded after it has
been downloaded. The text you write here appears on the public refund policy
page.

Requests from buyers appear at the top. *Approve and refund* sends the refund
to PayPal straight away; *Decline* asks for a reason the buyer will see.

## Homepage

The front page is a list of sections, shown top to bottom:

| Section | What it is |
|---|---|
| Hero | Big heading, text, a button and an optional picture |
| Banner | A wide image with a caption, optionally a link |
| Product grid | Featured, newest, on sale, or one section's products |
| Category tiles | One tile per visible section |
| Text block | Anything you want to say, in Markdown or BBCode |
| Donation call | A strip that links to the donation page (only shows while donations are on) |

Use the arrows to reorder, *Shown* to hide one for a while, and *Remove* to
delete it. The background can be a colour, a gradient or an image with a
darkening overlay.

## Store and theme

The store's name, tagline, logo, contact email and footer. **Currency**:
every price is in this one currency, and changing it does not convert
anything, so check your prices after. **Shipping**: one flat amount per order
that has anything physical in it, and an optional order total above which
shipping is free.

The theme is the colours, light or dark, corner roundness and font. Changes
show on the page as you make them and are only kept when you save. The
presets are starting points.

## Navigation and maintenance

**What visitors can see.** Untick the homepage, the shop or checkout to show
the maintenance message there instead. You still see the real pages while
signed in as admin, with a dark strip at the top as a reminder. Closing
checkout alone lets people browse but not pay, which is handy while you set
up PayPal.

**Sections** are the groups in the nav bar. Hiding a section also hides its
products. **Extra links** go in the nav bar after the sections (an About page
on another site, say). *Show a Donate link* adds Donate to the bar while
donations are on.

## Sale or notice popup

A popup visitors see once, on the homepage or on every page. Every save counts
as a new notice, so people who closed the last one see this one. Good for a
sale ("20% off everything until Sunday" with a button to `/shop`), a shipping
delay, or a new release.

## Donations

Turn the `/donate` page on, write what it says, set the smallest and largest
amounts and up to six quick amount buttons. Donors do not need an account.
If the supporters list is on, only donors who typed a name and ticked the box
appear on it.

Donations are booked as other income, not sales, and never get a sales invoice.

## PayPal

Client id, secret, webhook id and the sandbox or live switch, with the steps
to get each one written on the page. The secret is encrypted when saved and
never shown again; leave the box empty to keep it. *Test connection* checks
the saved keys with PayPal.

## Invoicing and BIR

**Issue sales invoices** turns e-invoicing on or off. While it is on, every
live sale gets the next number in your series (prefix plus eight digits, for
example `SI-00000042`), and the buyer can view and print the invoice from
their order page. The invoice carries your registered name, trade name, TIN
and branch code, address, VAT status, the 12% VAT breakdown or the non-VAT
notice, and your permit line.

The numbering never goes backwards and never skips: raising *Next serial*
starts a new series (for example when a new ATP is issued), and it cannot be
lowered into numbers already used. Changing your details only affects
invoices issued afterwards.

**Books.** Pick a date range and *Open the books* to get:

- **Quarterly tax worksheet**: sales, returns and net per quarter (Philippine time), with output VAT (Form 2550Q) or 3% percentage tax (Form 2551Q). A worksheet for filling in the return, not the return.
- **Sales book**: one line per invoice, with the PayPal transaction id
- **General journal**: every entry in the period
- **General ledger and trial balance**: opening balance, movements and closing balance per account

Each downloads as CSV for your bookkeeper or for the BIR's
computerised books requirements. Check the rates and forms with your
accountant; tax rules change.

## Ledger

Double entry books in the store currency. Sales, refunds, PayPal fees and
donations post themselves the moment they happen. Use *Add an entry* for
everything else: hosting, domain, supplies, stock bought in, money you put in
or took out. Debits and credits must match before it can be posted.

Entries cannot be edited or deleted. If one is wrong, *Void* it (which posts
the exact reverse and greys out the original) and add the right one.

## File storage

The UploadThing token, encrypted when saved. On a paid UploadThing plan, tick
*Private software files*, so downloads go through links that expire after the
number of seconds you set.

## Security

- **Authenticator code**: turn it on. Scan nothing; type the key into any authenticator app (or tap the link on the phone), then enter a code to confirm.
- **Password**: changing it signs out every other browser.
- **Audit log**: every sign in (and failed one), settings save, product change, refund and ledger entry, with who did it and when. Kept for a year. Secrets never appear in it.
