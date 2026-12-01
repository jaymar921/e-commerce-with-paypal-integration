import { useEffect, useState } from "react";
import { api } from "../lib/api.js";
import { useSite } from "../lib/site.jsx";
import PayPalButtons from "../components/PayPalButtons.jsx";
import RichText from "../components/RichText.jsx";
import { Alert, Field, Money, formatDate } from "../components/ui.jsx";
import { decimalsOf, parseMajor, toDecimalString } from "../../shared/money.js";

/** The donation page. No account needed; PayPal handles the payment. */
export default function Donate() {
  const { settings, account } = useSite();
  const d = settings.donations;
  const currency = settings.store.currency;
  const [amount, setAmount] = useState(toDecimalString(d.presets[1] ?? d.presets[0] ?? d.minimum, currency));
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [showOnWall, setShowOnWall] = useState(true);
  const [status, setStatus] = useState({ error: null, ok: null });
  const [supporters, setSupporters] = useState([]);

  useEffect(() => {
    if (d.enabled && d.showSupporters) api.get("/donations/supporters").then((r) => setSupporters(r.supporters)).catch(() => {});
  }, [d.enabled, d.showSupporters, status.ok]);

  if (!d.enabled) {
    return <div className="wrap page center"><h1>Donations are closed</h1><p className="muted">Thanks for thinking of it all the same.</p></div>;
  }

  const minor = parseMajor(amount, currency);
  const valid = minor !== null && minor >= d.minimum && minor <= d.maximum;

  const createOrder = async () => {
    setStatus({ error: null, ok: null });
    try {
      const data = await api.post("/checkout/donations", { amount: minor, name, message, showOnWall });
      return data.orderId;
    } catch (error) {
      setStatus({ error, ok: null });
      throw error;
    }
  };

  const onApprove = async (orderId) => {
    try {
      const data = await api.post(`/checkout/donations/${encodeURIComponent(orderId)}/capture`);
      setStatus(data.status === "completed" ? { error: null, ok: "Thank you. That means a lot." } : { error: new Error("PayPal did not complete the payment. Nothing was charged."), ok: null });
    } catch (error) {
      setStatus({ error, ok: null });
    }
  };

  return (
    <div className="wrap page" style={{ maxWidth: 760 }}>
      <h1>{d.title}</h1>
      <RichText text={d.body} format={d.format} />
      <div className="card stack" style={{ marginTop: 20 }}>
        {status.ok ? (
          <Alert ok={status.ok} />
        ) : (
          <>
            <div className="row">
              {d.presets.map((p) => (
                <button type="button" key={p} className={`btn ${minor === p ? "" : "ghost"}`} onClick={() => setAmount(toDecimalString(p, currency))}>
                  <Money amount={p} currency={currency} />
                </button>
              ))}
            </div>
            <Field label={`Amount in ${currency}`} hint={`Between ${toDecimalString(d.minimum, currency)} and ${toDecimalString(d.maximum, currency)}.`}>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode={decimalsOf(currency) ? "decimal" : "numeric"} style={{ maxWidth: 200 }} />
            </Field>
            <div className="grid-2">
              <Field label="Name (optional)"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={account?.name ?? ""} /></Field>
              <Field label="A short message (optional)"><input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={280} /></Field>
            </div>
            {d.showSupporters && (
              <label className="check">
                <input type="checkbox" checked={showOnWall} onChange={(e) => setShowOnWall(e.target.checked)} />
                <span>Show my name and message on the supporters list below</span>
              </label>
            )}
            <Alert error={status.error} />
            {!settings.payments.enabled ? (
              <div className="alert">Payments are not switched on yet.</div>
            ) : valid ? (
              <PayPalButtons clientId={settings.payments.clientId} currency={currency} createOrder={createOrder} onApprove={onApprove} />
            ) : (
              <p className="muted small">Enter an amount in range to continue.</p>
            )}
          </>
        )}
      </div>
      {d.showSupporters && supporters.length > 0 && (
        <div style={{ marginTop: 32 }}>
          <h2>Supporters</h2>
          <div className="stack">
            {supporters.map((s, i) => (
              <div key={i} className="card" style={{ padding: 14 }}>
                <strong>{s.name}</strong> <span className="muted small">{formatDate(s.at)}</span>
                {s.message && <p style={{ margin: "4px 0 0" }}>{s.message}</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
