import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { REFUND_MODE_LABELS } from "../../../shared/constants.js";
import { formatMoney } from "../../../shared/money.js";
import { api } from "../../lib/api.js";
import { Alert, Field, Spinner, formatDate } from "../../components/ui.jsx";
import { FormatPicker, Panel, SaveBar, useSettingsForm, adminHref } from "./shared.jsx";

/** The refund policy, and the requests buyers have sent under it. */
export default function Refunds() {
  const { draft, set, submit, status } = useSettingsForm("refunds");
  return (
    <Panel title="Refunds" intro="Decide what you offer. Buyers ask from their order page and you approve or decline here; nothing is refunded on its own.">
      <Requests />
      <form className="card stack" onSubmit={submit}>
        <h3>Policy</h3>
        <div className="grid-3">
          <Field label="Refunds">
            <select value={draft.mode} onChange={(e) => set("mode", e.target.value)}>
              {Object.entries(REFUND_MODE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          <Field label="Window in days" hint="Counted from the day of payment.">
            <input type="number" min={0} max={365} value={draft.windowDays} onChange={(e) => set("windowDays", Number(e.target.value))} disabled={draft.mode === "none"} />
          </Field>
          <Field label="Most a partial refund can be, %">
            <input type="number" min={1} max={100} value={draft.partialPercent} onChange={(e) => set("partialPercent", Number(e.target.value))} disabled={draft.mode !== "partial"} />
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={draft.softwareOnlyIfNotDownloaded} onChange={(e) => set("softwareOnlyIfNotDownloaded", e.target.checked)} />
          <span>Software can only be refunded if it has not been downloaded yet</span>
        </label>
        <Field label="Policy text" hint="Shown on the public refund policy page, under the rules above.">
          <textarea value={draft.policyText} onChange={(e) => set("policyText", e.target.value)} maxLength={6000} rows={8} />
        </Field>
        <div className="row"><span className="small">Format</span><FormatPicker value={draft.format} onChange={(v) => set("format", v)} /><Link to="/refund-policy" target="_blank">Preview the page</Link></div>
        <SaveBar status={status} />
      </form>
    </Panel>
  );
}

function Requests() {
  const [filter, setFilter] = useState("open");
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);

  const load = () => api.get(adminHref(`/refund-requests?status=${filter}`)).then((d) => setRows(d.requests)).catch(setError);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setRows(null); load(); }, [filter]);

  const decide = async (request, approve) => {
    const note = window.prompt(approve ? "A note to the buyer (optional)" : "Why is it declined? The buyer sees this.", "");
    if (note === null) return;
    try {
      await api.post(adminHref(`/refund-requests/${request.id}`), { approve, note });
      load();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <div className="card stack">
      <div className="row between">
        <h3 style={{ margin: 0 }}>Requests</h3>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 140 }}>
          <option value="open">Waiting</option>
          <option value="approved">Approved</option>
          <option value="declined">Declined</option>
        </select>
      </div>
      <Alert error={error} />
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing here.</p> : rows.map((r) => (
        <div key={r.id} className="alert stack">
          <div className="row between">
            <strong><Link to={adminHref(`/orders?open=${r.orderNumber}`)}>{r.orderNumber}</Link>, {formatMoney(r.amount, r.currency)}</strong>
            <span className="muted small">{formatDate(r.createdAt, true)}</span>
          </div>
          <div style={{ whiteSpace: "pre-line" }}>{r.reason}</div>
          {r.status === "open" ? (
            <div className="row">
              <button type="button" className="btn small" onClick={() => decide(r, true)}>Approve and refund</button>
              <button type="button" className="btn ghost small" onClick={() => decide(r, false)}>Decline</button>
            </div>
          ) : (
            <div className="muted small">{r.status} by {r.decidedBy} {r.note ? `: "${r.note}"` : ""}</div>
          )}
        </div>
      ))}
    </div>
  );
}
