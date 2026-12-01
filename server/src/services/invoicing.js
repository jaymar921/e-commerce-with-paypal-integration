import { ordersCollection } from "../db/collections.js";
import { ORDER_KINDS, VAT_STATUS } from "../../../shared/constants.js";
import { nextSerial } from "./counters.js";
import { splitVat } from "./ledger.js";
import { readAllSettings } from "./settings.js";

/**
 * E-invoicing: a numbered sales invoice for each captured order, while the
 * switch on the Invoicing tab is on.
 *
 * The number comes from one atomic counter, so the series has no gaps and
 * no repeats, which is what the BIR looks for in a sales book. The seller's
 * details are copied onto the invoice when it is issued. Changing the TIN or
 * the address later does not rewrite invoices that already went out.
 *
 * Donations do not get an invoice; they are not sales.
 */

const COUNTER_KEY = "invoice-serial";

export function formatInvoiceNumber(prefix, serial) {
  const padded = String(serial).padStart(8, "0");
  return prefix ? `${prefix}-${padded}` : padded;
}

/** Issues the invoice for an order if invoicing is on and it has none yet. Safe to call twice. */
export async function issueInvoice(order) {
  if (order.kind !== ORDER_KINDS.PURCHASE || order.invoice) return order.invoice ?? null;
  const { invoicing, store } = await readAllSettings();
  if (!invoicing.enabled) return null;

  const serial = await nextSerial(COUNTER_KEY, { floor: invoicing.firstSerial });
  const invoice = {
    serial,
    number: formatInvoiceNumber(invoicing.invoicePrefix, serial),
    issuedAt: order.capturedAt ?? new Date(),
    seller: {
      registeredName: invoicing.registeredName || store.name,
      tradeName: invoicing.tradeName || store.name,
      tin: invoicing.tin,
      branchCode: invoicing.branchCode,
      address: invoicing.address,
      vatStatus: invoicing.vatStatus,
      atpNumber: invoicing.atpNumber,
      footer: invoicing.footer,
    },
    buyerTin: "",
  };

  const orders = await ordersCollection();
  // Only set if still empty, so a webhook and the capture route racing cannot both number it.
  const result = await orders.updateOne({ _id: order._id, invoice: null }, { $set: { invoice } });
  if (result.modifiedCount === 0) {
    const fresh = await orders.findOne({ _id: order._id }, { projection: { invoice: 1 } });
    return fresh?.invoice ?? null;
  }
  return invoice;
}

/** Everything needed to print the invoice, worked out once here so the page only lays it out. */
export function invoiceView(order) {
  if (!order.invoice) return null;
  const { seller } = order.invoice;
  const vat = seller.vatStatus === VAT_STATUS.VAT;
  const split = splitVat(order.total, seller.vatStatus);
  return {
    number: order.invoice.number,
    issuedAt: order.invoice.issuedAt,
    seller,
    buyer: {
      name: order.shippingAddress?.fullName || order.buyer?.name || "",
      email: order.buyer?.email ?? "",
      address: order.shippingAddress ?? null,
      tin: order.invoice.buyerTin ?? "",
    },
    orderNumber: order.number,
    currency: order.currency,
    lines: order.items.map((item) => ({ name: item.name, quantity: item.quantity, unitPrice: item.unitPrice, amount: item.unitPrice * item.quantity })),
    shipping: order.shipping,
    total: order.total,
    vatableSales: vat ? split.net : 0,
    vatAmount: split.vat,
    nonVatSales: vat ? 0 : order.total,
    paymentReference: order.paypal?.captureId ?? "",
    refunds: (order.refunds ?? []).map((r) => ({ amount: r.amount, at: r.at })),
    // Non-VAT invoices have to say this on their face (RR 7-2024).
    notice: vat ? "" : "THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.",
  };
}
