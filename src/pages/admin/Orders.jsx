import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ORDER_STATUS_LABELS } from "../../../shared/constants.js";
import { formatMoney, parseMajor, toDecimalString } from "../../../shared/money.js";
import { api, qs } from "../../lib/api.js";
import Invoice from "../../components/Invoice.jsx";
import { Alert, Field, STATUS_TONE, Spinner, formatDate } from "../../components/ui.jsx";
import { Panel } from "./shared.jsx";

/** Every paid (or pending) order, with fulfilment and refunds. */
export default function Orders() {
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState({ status: "", kind: "", fulfillment: "", q: "" });
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const open = params.get("open");

  const load = () => {
    setData(null);
    api.get(`/admin/orders${qs({ ...filters, page })}`).then(setData).catch(setError);
  };
  useEffect(load, [filters, page]);

  return (
    <Panel title="Orders" intro="Pack what ships, mark it sent, and refund when you need to.">
      <form className="row" onSubmit={(e) => { e.preventDefault(); setPage(1); setFilters({ ...filters, q: new FormData(e.currentTarget).get("q") }); }}>
        <input name="q" placeholder="Order, invoice, name or email" defaultValue={filters.q} style={{ width: 240 }} maxLength={80} />
        <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} style={{ width: 170 }}>
          <option value="">Any status</option>
          {["completed", "pending", "partially_refunded", "refunded", "denied"].map((s) => <option key={s} value={s}>{ORDER_STATUS_LABELS[s]}</option>)}
        </select>
        <select value={filters.kind} onChange={(e) => setFilters({ ...filters, kind: e.target.value })} style={{ width: 150 }}>
          <option value="">Sales and donations</option>
          <option value="purchase">Sales</option>
          <option value="donation">Donations</option>
        </select>
        <label className="check"><input type="checkbox" checked={filters.fulfillment === "unfulfilled"} onChange={(e) => setFilters({ ...filters, fulfillment: e.target.checked ? "unfulfilled" : "" })} /> To ship</label>
        <button className="btn ghost small">Search</button>
      </form>
      <Alert error={error} />
      {!data ? <Spinner /> : data.items.length === 0 ? <p className="muted">No orders match.</p> : (
        <div className="card table-scroll">
          <table className="table">
            <thead><tr><th>Order</th><th>Date</th><th>Buyer</th><th>Items</th><th>Status</th><th>Shipping</th><th className="num">Total</th></tr></thead>
            <tbody>
              {data.items.map((o) => (
                <tr key={o.number}>
                  <td><button type="button" className="btn link" onClick={() => setParams({ open: o.number })}>{o.number}</button>{o.oversold && <div className="badge bad">Oversold</div>}</td>
                  <td>{formatDate(o.createdAt, true)}</td>
                  <td>{o.buyer?.name}<div className="muted small">{o.buyer?.email}</div></td>
                  <td>{o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</td>
                  <td><span className={`badge ${STATUS_TONE[o.status] ?? ""}`}>{ORDER_STATUS_LABELS[o.status]}</span></td>
                  <td>{o.fulfillment?.status === "not_required" ? "—" : o.fulfillment?.status}</td>
                  <td className="num">{formatMoney(o.total, o.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ justifyContent: "center", marginTop: 10 }}>
            <button type="button" className="btn ghost small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span className="small muted">{data.total} orders</span>
            <button type="button" className="btn ghost small" disabled={page * 50 >= data.total} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      )}
      {open && <OrderModal number={open} onClose={() => { setParams({}); load(); }} />}
    </Panel>
  );
}

function OrderModal({ number, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [ship, setShip] = useState(null);
  const [refund, setRefund] = useState({ amount: "", note: "", override: false });
  const [status, setStatus] = useState({ error: null, ok: null, busy: false });

  const load = () =>
    api.get(`/admin/orders/${encodeURIComponent(number)}`).then((d) => {
      setData(d);
      setShip({ status: d.order.fulfillment?.status ?? "unfulfilled", carrier: d.order.fulfillment?.carrier ?? "", tracking: d.order.fulfillment?.tracking ?? "" });
      setRefund((r) => ({ ...r, amount: toDecimalString(d.refund.allowed ? d.refund.maxAmount : d.refund.remaining, d.order.currency) }));
    }).catch(setError);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [number]);

  const saveShipping = async () => {
    setStatus({ busy: true });
    try {
      await api.put(`/admin/orders/${number}/fulfillment`, ship);
      setStatus({ ok: "Shipping saved. The buyer sees it on their order page." });
      load();
    } catch (err) {
      setStatus({ error: err });
    }
  };

  const doRefund = async () => {
    const minor = parseMajor(refund.amount, data.order.currency);
    if (!minor) return setStatus({ error: new Error("Enter an amount") });
    if (!window.confirm(`Refund ${refund.amount} ${data.order.currency} through PayPal? This cannot be undone.`)) return;
    setStatus({ busy: true });
    try {
      await api.post(`/admin/orders/${number}/refund`, { amount: minor, note: refund.note, override: refund.override });
      setStatus({ ok: "Refunded. It is in the ledger." });
      load();
    } catch (err) {
      setStatus({ error: err });
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal stack" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="row between"><h2 style={{ margin: 0 }}>Order {number}</h2><button type="button" className="btn ghost small" onClick={onClose}>Close</button></div>
        <Alert error={error} />
        {!data ? <Spinner /> : (
          <>
            <div className="grid-2">
              <div>
                <div><strong>{data.order.buyer?.name}</strong> {data.order.buyer?.email}</div>
                <div className="muted small">PayPal payer {data.order.paypal?.payerEmail ?? "—"}, capture {data.order.paypal?.captureId ?? "—"} ({data.order.paypal?.environment})</div>
                <div className="small">Fee {formatMoney(data.order.paypal?.fee ?? 0, data.order.currency)}, refunded {formatMoney(data.order.refundedTotal ?? 0, data.order.currency)}</div>
              </div>
              {data.order.shippingAddress && (
                <div className="small">
                  <strong>Ship to</strong><br />
                  {data.order.shippingAddress.fullName} {data.order.shippingAddress.phone}<br />
                  {data.order.shippingAddress.line1} {data.order.shippingAddress.line2}<br />
                  {data.order.shippingAddress.city} {data.order.shippingAddress.region} {data.order.shippingAddress.postalCode} {data.order.shippingAddress.country}
                </div>
              )}
            </div>
            {data.order.donation && <div className="alert">Donation from {data.order.donation.name || "someone who left no name"}{data.order.donation.message ? `: "${data.order.donation.message}"` : ""}</div>}
            <table className="table">
              <tbody>
                {data.order.items.map((i, k) => <tr key={k}><td>{i.quantity}× {i.name} {i.version ?? ""}</td><td className="num">{formatMoney(i.unitPrice * i.quantity, data.order.currency)}</td></tr>)}
                <tr><td>Shipping</td><td className="num">{formatMoney(data.order.shipping, data.order.currency)}</td></tr>
                <tr><th>Total</th><th className="num">{formatMoney(data.order.total, data.order.currency)}</th></tr>
              </tbody>
            </table>

            {ship && data.order.fulfillment?.status !== "not_required" && (
              <div className="card stack">
                <h3>Shipping</h3>
                <div className="grid-3">
                  <Field label="Status">
                    <select value={ship.status} onChange={(e) => setShip({ ...ship, status: e.target.value })}>
                      <option value="unfulfilled">Not sent yet</option>
                      <option value="shipped">Shipped</option>
                      <option value="delivered">Delivered</option>
                    </select>
                  </Field>
                  <Field label="Carrier"><input value={ship.carrier} onChange={(e) => setShip({ ...ship, carrier: e.target.value })} maxLength={60} /></Field>
                  <Field label="Tracking number"><input value={ship.tracking} onChange={(e) => setShip({ ...ship, tracking: e.target.value })} maxLength={80} /></Field>
                </div>
                <div><button type="button" className="btn small" onClick={saveShipping} disabled={status.busy}>Save shipping</button></div>
              </div>
            )}

            {data.order.paypal?.captureId && data.refund.remaining > 0 && (
              <div className="card stack">
                <h3>Refund</h3>
                <p className="muted small" style={{ margin: 0 }}>
                  {data.refund.allowed
                    ? `The policy allows up to ${formatMoney(data.refund.maxAmount, data.order.currency)} on this order.`
                    : `The policy does not allow a refund here: ${data.refund.reason}`}
                </p>
                <div className="grid-2">
                  <Field label={`Amount (${data.order.currency})`}><input value={refund.amount} onChange={(e) => setRefund({ ...refund, amount: e.target.value })} inputMode="decimal" /></Field>
                  <Field label="Note to the buyer"><input value={refund.note} onChange={(e) => setRefund({ ...refund, note: e.target.value })} maxLength={255} /></Field>
                </div>
                <label className="check">
                  <input type="checkbox" checked={refund.override} onChange={(e) => setRefund({ ...refund, override: e.target.checked })} />
                  <span>Go past the refund policy for this order (recorded in the audit log)</span>
                </label>
                <div><button type="button" className="btn danger small" onClick={doRefund} disabled={status.busy || (!data.refund.allowed && !refund.override)}>Refund through PayPal</button></div>
              </div>
            )}

            <Alert error={status.error} ok={status.ok} />
            {data.invoice && <details><summary>Invoice {data.invoice.number}</summary><Invoice invoice={data.invoice} /></details>}
          </>
        )}
      </div>
    </div>
  );
}
