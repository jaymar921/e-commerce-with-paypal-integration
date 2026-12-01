import { formatMoney } from "../../shared/money.js";
import { formatDate } from "./ui.jsx";

/**
 * A printable sales invoice. The layout follows what the BIR asks to be on
 * the face of one: the seller's registered name, trade name, TIN with branch
 * code and address, the serial number, the date, the buyer, each item, and
 * the VAT breakdown (or the non-VAT notice).
 */
export default function Invoice({ invoice }) {
  const money = (minor) => formatMoney(minor, invoice.currency);
  const { seller, buyer } = invoice;
  return (
    <div className="invoice">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 20, flexWrap: "wrap" }}>
        <div>
          <strong style={{ fontSize: "1.2rem" }}>{seller.registeredName}</strong>
          {seller.tradeName && seller.tradeName !== seller.registeredName && <div>{seller.tradeName}</div>}
          {seller.address && <div>{seller.address}</div>}
          {seller.tin && <div>{seller.vatStatus === "vat" ? "VAT Reg." : "Non-VAT Reg."} TIN: {seller.tin}{seller.branchCode ? `-${seller.branchCode}` : ""}</div>}
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>SALES INVOICE</div>
          <div>No. {invoice.number}</div>
          <div>Date: {formatDate(invoice.issuedAt)}</div>
          <div>Order: {invoice.orderNumber}</div>
        </div>
      </div>

      <div style={{ margin: "18px 0" }}>
        <div><strong>Sold to:</strong> {buyer.name || "Walk-in customer"}</div>
        {buyer.address && (
          <div>
            {[buyer.address.line1, buyer.address.line2, buyer.address.city, buyer.address.region, buyer.address.postalCode, buyer.address.country].filter(Boolean).join(", ")}
          </div>
        )}
        {buyer.tin && <div>TIN: {buyer.tin}</div>}
      </div>

      <table>
        <thead>
          <tr><th>Description</th><th style={{ textAlign: "right" }}>Qty</th><th style={{ textAlign: "right" }}>Unit price</th><th style={{ textAlign: "right" }}>Amount</th></tr>
        </thead>
        <tbody>
          {invoice.lines.map((line, i) => (
            <tr key={i}>
              <td>{line.name}</td>
              <td style={{ textAlign: "right" }}>{line.quantity}</td>
              <td style={{ textAlign: "right" }}>{money(line.unitPrice)}</td>
              <td style={{ textAlign: "right" }}>{money(line.amount)}</td>
            </tr>
          ))}
          {invoice.shipping > 0 && (
            <tr><td>Shipping</td><td /><td /><td style={{ textAlign: "right" }}>{money(invoice.shipping)}</td></tr>
          )}
        </tbody>
      </table>

      <table style={{ marginTop: 12, marginLeft: "auto", width: "auto", minWidth: 280 }}>
        <tbody>
          {seller.vatStatus === "vat" ? (
            <>
              <tr><td>VATable sales</td><td style={{ textAlign: "right" }}>{money(invoice.vatableSales)}</td></tr>
              <tr><td>VAT (12%)</td><td style={{ textAlign: "right" }}>{money(invoice.vatAmount)}</td></tr>
            </>
          ) : (
            <tr><td>Sales (non-VAT)</td><td style={{ textAlign: "right" }}>{money(invoice.nonVatSales)}</td></tr>
          )}
          <tr><th>Total amount due</th><th style={{ textAlign: "right" }}>{money(invoice.total)}</th></tr>
          {invoice.refunds.map((r, i) => (
            <tr key={i}><td>Refunded {formatDate(r.at)}</td><td style={{ textAlign: "right" }}>−{money(r.amount)}</td></tr>
          ))}
        </tbody>
      </table>

      <div style={{ marginTop: 18, fontSize: "0.85rem" }}>
        <div>Paid through PayPal{invoice.paymentReference ? `, transaction ${invoice.paymentReference}` : ""}.</div>
        {seller.atpNumber && <div>{seller.atpNumber}</div>}
        {seller.footer && <div style={{ whiteSpace: "pre-line" }}>{seller.footer}</div>}
        {invoice.notice && <div style={{ fontWeight: 700, marginTop: 8 }}>{invoice.notice}</div>}
      </div>
    </div>
  );
}
