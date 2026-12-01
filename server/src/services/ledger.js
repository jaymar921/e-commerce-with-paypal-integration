import { ledgerCollection, ordersCollection } from "../db/collections.js";
import {
  LEDGER_ACCOUNTS,
  LEDGER_ACCOUNT_LIST,
  ORDER_KINDS,
  PERCENTAGE_TAX_PERCENT,
  VAT_RATE_PERCENT,
  VAT_STATUS,
} from "../../../shared/constants.js";
import { ValidationError, array, day, integer, notFound, object, objectId, oneOf, text } from "../lib/validate.js";
import { readAllSettings } from "./settings.js";

/**
 * The ledger: double entry, in the store currency's minor unit.
 *
 * The checkout and the refund code post their own entries, so a sale is in
 * the books the moment PayPal captures it. The admin adds the rest by hand:
 * expenses, owner's capital, stock bought in.
 *
 * Entries are never edited or deleted. A mistake is fixed by voiding the
 * entry, which posts its exact reverse and links the two. That keeps the
 * trail an auditor (or the BIR) expects: every number that was ever in the
 * books is still there, with who put it there and when.
 */

/**
 * VAT inside a VAT inclusive amount. Philippine prices to consumers are
 * quoted VAT inclusive, so 112 is 100 of sales and 12 of VAT.
 */
export function splitVat(grossMinor, vatStatus) {
  if (vatStatus !== VAT_STATUS.VAT) return { net: grossMinor, vat: 0 };
  const net = Math.round((grossMinor * 100) / (100 + VAT_RATE_PERCENT));
  return { net, vat: grossMinor - net };
}

function assertBalanced(lines) {
  const debit = lines.reduce((sum, line) => sum + line.debit, 0);
  const credit = lines.reduce((sum, line) => sum + line.credit, 0);
  if (debit !== credit) throw new Error(`Unbalanced entry: ${debit} debit against ${credit} credit`);
  if (debit === 0) throw new Error("An entry has to move something");
}

async function post({ date, memo, lines, source, currency, by }) {
  const cleaned = lines.filter((line) => line.debit > 0 || line.credit > 0);
  assertBalanced(cleaned);
  const ledger = await ledgerCollection();
  const doc = { date, memo, lines: cleaned, source, currency, createdAt: new Date(), createdBy: by };
  const result = await ledger.insertOne(doc);
  return { ...doc, _id: result.insertedId };
}

/* ------------------------------------------------------------------ *
 * Entries the shop posts itself                                       *
 * ------------------------------------------------------------------ */

/** A captured order. Fee and net come from PayPal's breakdown when it gave one. */
export async function postCapturedOrder(order) {
  const { invoicing } = await readAllSettings();
  const vatStatus = order.invoice?.seller?.vatStatus ?? invoicing.vatStatus;
  const fee = order.paypal?.fee ?? 0;
  const cashLine = { account: LEDGER_ACCOUNTS.CASH_PAYPAL, debit: order.total - fee, credit: 0 };
  const feeLine = { account: LEDGER_ACCOUNTS.PAYPAL_FEES, debit: fee, credit: 0 };
  const source = { type: order.kind === ORDER_KINDS.DONATION ? "donation" : "sale", orderId: order._id, orderNumber: order.number };

  if (order.kind === ORDER_KINDS.DONATION) {
    return post({
      date: order.capturedAt,
      memo: `Donation ${order.number}`,
      lines: [cashLine, feeLine, { account: LEDGER_ACCOUNTS.DONATIONS, debit: 0, credit: order.total }],
      source,
      currency: order.currency,
      by: "checkout",
    });
  }

  const items = splitVat(order.subtotal, vatStatus);
  const shipping = splitVat(order.shipping, vatStatus);
  return post({
    date: order.capturedAt,
    memo: `Sale ${order.number}${order.invoice ? `, invoice ${order.invoice.number}` : ""}`,
    lines: [
      cashLine,
      feeLine,
      { account: LEDGER_ACCOUNTS.SALES, debit: 0, credit: items.net },
      { account: LEDGER_ACCOUNTS.SHIPPING_INCOME, debit: 0, credit: shipping.net },
      { account: LEDGER_ACCOUNTS.OUTPUT_VAT, debit: 0, credit: items.vat + shipping.vat },
    ],
    source,
    currency: order.currency,
    by: "checkout",
  });
}

/** A refund. `feeReturned` is the part of PayPal's fee PayPal gave back, when it did. */
export async function postRefund(order, { amount, feeReturned = 0, refundId, by, at = new Date() }) {
  const { invoicing } = await readAllSettings();
  const donation = order.kind === ORDER_KINDS.DONATION;
  const vatStatus = order.invoice?.seller?.vatStatus ?? invoicing.vatStatus;
  const { net, vat } = donation ? { net: amount, vat: 0 } : splitVat(amount, vatStatus);
  return post({
    date: at,
    memo: `Refund on ${order.number}${order.invoice ? `, invoice ${order.invoice.number}` : ""}`,
    lines: [
      { account: donation ? LEDGER_ACCOUNTS.DONATIONS : LEDGER_ACCOUNTS.SALES_RETURNS, debit: net, credit: 0 },
      { account: LEDGER_ACCOUNTS.OUTPUT_VAT, debit: vat, credit: 0 },
      { account: LEDGER_ACCOUNTS.CASH_PAYPAL, debit: 0, credit: amount - feeReturned },
      { account: LEDGER_ACCOUNTS.PAYPAL_FEES, debit: 0, credit: feeReturned },
    ],
    source: { type: "refund", orderId: order._id, orderNumber: order.number, refundId },
    currency: order.currency,
    by,
  });
}

/* ------------------------------------------------------------------ *
 * Entries the admin types                                             *
 * ------------------------------------------------------------------ */

export async function postManual(body, { by }) {
  const input = object(body);
  const { store } = await readAllSettings();
  const lines = array(input.lines, "lines", { max: 20 }).map((raw, index) => {
    const line = object(raw, `lines.${index}`);
    const debit = integer(line.debit, `lines.${index}.debit`, { min: 0, max: 1e13, fallback: 0 });
    const credit = integer(line.credit, `lines.${index}.credit`, { min: 0, max: 1e13, fallback: 0 });
    if (debit > 0 && credit > 0) throw new ValidationError("A line is either a debit or a credit", `lines.${index}`);
    return { account: oneOf(line.account, `lines.${index}.account`, LEDGER_ACCOUNT_LIST), debit, credit };
  });
  if (lines.length < 2) throw new ValidationError("An entry needs at least two lines", "lines");
  try {
    assertBalanced(lines.filter((l) => l.debit || l.credit));
  } catch (error) {
    throw new ValidationError(`Debits and credits have to match. ${error.message}`, "lines");
  }
  return post({
    date: day(input.date, "date"),
    memo: text(input.memo, "memo", { min: 1, max: 300 }),
    lines,
    source: { type: "manual", reference: text(input.reference, "reference", { max: 80 }) },
    currency: store.currency,
    by,
  });
}

export async function voidEntry(id, { by, reason }) {
  const ledger = await ledgerCollection();
  const entry = await ledger.findOne({ _id: objectId(id) });
  if (!entry) throw notFound("No such entry");
  if (entry.voidedBy || entry.source?.type === "void") throw new ValidationError("That entry is already voided, or is itself a void", "id", 409);
  const reverse = await post({
    date: new Date(),
    memo: `Void of "${entry.memo}"${reason ? `: ${reason}` : ""}`,
    lines: entry.lines.map((line) => ({ account: line.account, debit: line.credit, credit: line.debit })),
    source: { type: "void", voids: entry._id },
    currency: entry.currency,
    by,
  });
  await ledger.updateOne({ _id: entry._id }, { $set: { voidedBy: reverse._id, voidedAt: new Date() } });
  return reverse;
}

/* ------------------------------------------------------------------ *
 * The books                                                           *
 * ------------------------------------------------------------------ */

function rangeOf(query) {
  const from = day(query.from, "from");
  const to = day(query.to, "to");
  if (to < from) throw new ValidationError("The end date is before the start date", "to");
  if ((to - from) / 86_400_000 > 800) throw new ValidationError("Pick a range of two years or less", "to");
  return { from, until: new Date(to.getTime() + 86_400_000) };
}

/**
 * Journal, general ledger and trial balance for a range, plus the sales book
 * (one line per invoice) and the tax summary the quarterly return needs.
 */
export async function readBooks(query) {
  const { from, until } = rangeOf(query);
  const ledger = await ledgerCollection();
  const [entries, before] = await Promise.all([
    ledger.find({ date: { $gte: from, $lt: until } }).sort({ date: 1, _id: 1 }).toArray(),
    ledger
      .aggregate([
        { $match: { date: { $lt: from } } },
        { $unwind: "$lines" },
        { $group: { _id: "$lines.account", debit: { $sum: "$lines.debit" }, credit: { $sum: "$lines.credit" } } },
      ])
      .toArray(),
  ]);

  const accounts = new Map();
  const touch = (name) => {
    if (!accounts.has(name)) accounts.set(name, { account: name, opening: 0, debit: 0, credit: 0, lines: [] });
    return accounts.get(name);
  };
  for (const row of before) touch(row._id).opening = row.debit - row.credit;
  for (const entry of entries) {
    for (const line of entry.lines) {
      const account = touch(line.account);
      account.debit += line.debit;
      account.credit += line.credit;
      account.lines.push({ date: entry.date, memo: entry.memo, debit: line.debit, credit: line.credit, entryId: entry._id });
    }
  }
  const order = new Map(LEDGER_ACCOUNT_LIST.map((name, index) => [name, index]));
  const generalLedger = [...accounts.values()]
    .map((a) => ({ ...a, closing: a.opening + a.debit - a.credit }))
    .sort((a, b) => (order.get(a.account) ?? 99) - (order.get(b.account) ?? 99));

  const trialBalance = generalLedger.map((a) => ({
    account: a.account,
    debit: a.closing > 0 ? a.closing : 0,
    credit: a.closing < 0 ? -a.closing : 0,
  }));

  return {
    from,
    until,
    journal: entries,
    generalLedger,
    trialBalance,
    salesBook: await readSalesBook(from, until),
    taxSummary: await readTaxSummary(from, until),
  };
}

/** Every invoice issued in the range, in serial order. Refunds show against the invoice they came off. */
async function readSalesBook(from, until) {
  const orders = await ordersCollection();
  const rows = await orders
    .find({ "invoice.issuedAt": { $gte: from, $lt: until } })
    .sort({ "invoice.serial": 1 })
    .project({ number: 1, invoice: 1, buyer: 1, total: 1, subtotal: 1, shipping: 1, currency: 1, refunds: 1, kind: 1, "paypal.captureId": 1 })
    .toArray();
  return rows.map((order) => {
    const vatStatus = order.invoice.seller?.vatStatus;
    const split = splitVat(order.total, vatStatus);
    return {
      invoiceNumber: order.invoice.number,
      issuedAt: order.invoice.issuedAt,
      orderNumber: order.number,
      buyerName: order.buyer?.name ?? "",
      buyerTin: order.invoice.buyerTin ?? "",
      gross: order.total,
      vatableSales: vatStatus === VAT_STATUS.VAT ? split.net : 0,
      vat: split.vat,
      exemptOrNonVat: vatStatus === VAT_STATUS.VAT ? 0 : order.total,
      refunded: (order.refunds ?? []).reduce((sum, r) => sum + r.amount, 0),
      captureId: order.paypal?.captureId ?? "",
      currency: order.currency,
    };
  });
}

/**
 * Per quarter in the range: gross sales, returns, net, and either the output
 * VAT (form 2550Q) or the 3% percentage tax (form 2551Q) on the net. This is
 * a worksheet for filling in the return, not the return itself.
 */
async function readTaxSummary(from, until) {
  const { invoicing } = await readAllSettings();
  const ledger = await ledgerCollection();
  const rows = await ledger
    .aggregate([
      { $match: { date: { $gte: from, $lt: until } } },
      { $unwind: "$lines" },
      {
        $match: {
          "lines.account": { $in: [LEDGER_ACCOUNTS.SALES, LEDGER_ACCOUNTS.SHIPPING_INCOME, LEDGER_ACCOUNTS.SALES_RETURNS, LEDGER_ACCOUNTS.OUTPUT_VAT] },
        },
      },
      {
        $group: {
          // Quarters are Philippine quarters, so a sale at 1am on 1 April Manila time lands in Q2.
          _id: {
            year: { $year: { date: "$date", timezone: "Asia/Manila" } },
            quarter: { $ceil: { $divide: [{ $month: { date: "$date", timezone: "Asia/Manila" } }, 3] } },
            account: "$lines.account",
          },
          debit: { $sum: "$lines.debit" },
          credit: { $sum: "$lines.credit" },
        },
      },
    ])
    .toArray();

  const quarters = new Map();
  for (const row of rows) {
    const key = `${row._id.year}-Q${row._id.quarter}`;
    if (!quarters.has(key)) quarters.set(key, { period: key, sales: 0, returns: 0, outputVat: 0 });
    const q = quarters.get(key);
    if (row._id.account === LEDGER_ACCOUNTS.SALES || row._id.account === LEDGER_ACCOUNTS.SHIPPING_INCOME) q.sales += row.credit - row.debit;
    if (row._id.account === LEDGER_ACCOUNTS.SALES_RETURNS) q.returns += row.debit - row.credit;
    if (row._id.account === LEDGER_ACCOUNTS.OUTPUT_VAT) q.outputVat += row.credit - row.debit;
  }
  const vat = invoicing.vatStatus === VAT_STATUS.VAT;
  return {
    vatStatus: invoicing.vatStatus,
    form: vat ? "2550Q" : "2551Q",
    rate: vat ? VAT_RATE_PERCENT : PERCENTAGE_TAX_PERCENT,
    quarters: [...quarters.values()]
      .sort((a, b) => a.period.localeCompare(b.period))
      .map((q) => {
        const net = q.sales - q.returns;
        return { ...q, net, taxDue: vat ? q.outputVat : Math.round((net * PERCENTAGE_TAX_PERCENT) / 100) };
      }),
  };
}

export async function listEntries({ limit = 50, before } = {}) {
  const ledger = await ledgerCollection();
  const filter = before ? { _id: { $lt: objectId(before, "before") } } : {};
  return ledger.find(filter).sort({ _id: -1 }).limit(Math.min(limit, 200)).toArray();
}
