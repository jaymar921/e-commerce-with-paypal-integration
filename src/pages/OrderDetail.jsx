import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { ORDER_STATUS_LABELS } from "../../shared/constants.js";
import { toDecimalString, parseMajor } from "../../shared/money.js";
import { api } from "../lib/api.js";
import { useSite } from "../lib/site.jsx";
import Invoice from "../components/Invoice.jsx";
import { Alert, Field, Money, STATUS_TONE, Spinner, formatDate } from "../components/ui.jsx";

/** One of the shopper's orders: what was bought, where it is, the invoice, and asking for a refund. */
export default function OrderDetail() {
  const { account } = useSite();
  const { number } = useParams();
  const location = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = () => api.get(`/account/orders/${encodeURIComponent(number)}`).then(setData).catch(setError);
  useEffect(() => {
    if (account) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [number, account]);

  if (account === null) return <Navigate to={`/signin?next=/account/orders/${number}`} replace />;
  if (error) return <div className="wrap page"><Alert error={error} /></div>;
  if (!data) return <div className="wrap page"><Spinner /></div>;

  const { order, invoice, refund, requests } = data;
  const hasSoftware = order.items.some((i) => i.type === "software");

  return (
    <div className="wrap page stack">
      <p className="no-print"><Link to="/account/orders">← All orders</Link></p>
      {location.state?.justPaid && (
        <div className="alert ok">
          Thank you, that went through.{" "}
          {hasSoftware ? <>Your download is ready in <Link to="/account/downloads">Downloads</Link>.</> : "We will let you know here when it ships."}
        </div>
      )}
      <div className="row between">
        <h1 style={{ margin: 0 }}>Order {order.number}</h1>
        <span className={`badge ${STATUS_TONE[order.status] ?? ""}`}>{ORDER_STATUS_LABELS[order.status]}</span>
      </div>
      <p className="muted">Placed {formatDate(order.createdAt, true)}</p>

      <div className="card table-scroll no-print">
        <table className="table">
          <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Price</th></tr></thead>
          <tbody>
            {order.items.map((i, index) => (
              <tr key={index}>
                <td>{i.slug ? <Link to={`/p/${i.slug}`}>{i.name}</Link> : i.name}{i.version ? ` ${i.version}` : ""}</td>
                <td className="num">{i.quantity}</td>
                <td className="num"><Money amount={i.unitPrice * i.quantity} currency={order.currency} /></td>
              </tr>
            ))}
            {order.shipping > 0 && <tr><td>Shipping</td><td /><td className="num"><Money amount={order.shipping} currency={order.currency} /></td></tr>}
            <tr><th>Total</th><td /><th className="num"><Money amount={order.total} currency={order.currency} /></th></tr>
            {order.refundedTotal > 0 && <tr><td>Refunded</td><td /><td className="num">−<Money amount={order.refundedTotal} currency={order.currency} /></td></tr>}
          </tbody>
        </table>
      </div>

      {order.shippingAddress && (
        <div className="card no-print">
          <h3>Delivery</h3>
          <p style={{ margin: 0 }}>
            {order.shippingAddress.fullName}<br />
            {order.shippingAddress.line1}{order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ""}<br />
            {order.shippingAddress.city} {order.shippingAddress.region} {order.shippingAddress.postalCode}, {order.shippingAddress.country}
          </p>
          <p className="muted small">
            {order.fulfillment.status === "shipped" && `Shipped${order.fulfillment.carrier ? ` with ${order.fulfillment.carrier}` : ""}${order.fulfillment.tracking ? `, tracking ${order.fulfillment.tracking}` : ""}.`}
            {order.fulfillment.status === "delivered" && "Delivered."}
            {order.fulfillment.status === "unfulfilled" && "Being packed. You will see tracking here once it ships."}
          </p>
        </div>
      )}

      {invoice && (
        <div className="stack">
          <div className="row between no-print">
            <h2 style={{ margin: 0 }}>Invoice</h2>
            <button type="button" className="btn ghost small" onClick={() => window.print()}>Print or save as PDF</button>
          </div>
          <Invoice invoice={invoice} />
        </div>
      )}

      <RefundBox order={order} refund={refund} requests={requests} onDone={load} />
    </div>
  );
}

function RefundBox({ order, refund, requests, onDone }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(toDecimalString(refund.maxAmount, order.currency));
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState({ error: null, ok: null });

  if (order.kind !== "purchase") return null;

  const submit = async (event) => {
    event.preventDefault();
    const minor = parseMajor(amount, order.currency);
    if (minor === null || minor <= 0 || minor > refund.maxAmount) {
      return setStatus({ error: new Error(`Enter an amount up to ${toDecimalString(refund.maxAmount, order.currency)}.`), ok: null });
    }
    try {
      await api.post(`/account/orders/${order.number}/refund`, { amount: minor, reason });
      setStatus({ error: null, ok: "Request sent. You will see the answer here." });
      setOpen(false);
      onDone();
    } catch (error) {
      setStatus({ error, ok: null });
    }
  };

  const openRequest = requests.find((r) => r.status === "open");

  return (
    <div className="card stack no-print">
      <h3>Refunds</h3>
      {requests.map((r, i) => (
        <p key={i} className="small" style={{ margin: 0 }}>
          {formatDate(r.createdAt)}: asked for <Money amount={r.amount} currency={order.currency} />,{" "}
          <strong>{r.status === "open" ? "waiting for an answer" : r.status}</strong>{r.note ? `. "${r.note}"` : ""}
        </p>
      ))}
      <Alert ok={status.ok} />
      {openRequest ? null : refund.allowed ? (
        open ? (
          <form className="stack" onSubmit={submit}>
            <Field label="Amount" hint={`Up to ${toDecimalString(refund.maxAmount, order.currency)} ${order.currency} under the shop's policy.`}>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" style={{ maxWidth: 160 }} />
            </Field>
            <Field label="What happened?"><textarea value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={2000} required /></Field>
            <Alert error={status.error} />
            <div className="row">
              <button className="btn">Send request</button>
              <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        ) : (
          <div><button type="button" className="btn ghost" onClick={() => setOpen(true)}>Ask for a refund</button></div>
        )
      ) : (
        <p className="muted small" style={{ margin: 0 }}>{refund.reason} <Link to="/refund-policy">Refund policy</Link></p>
      )}
    </div>
  );
}
