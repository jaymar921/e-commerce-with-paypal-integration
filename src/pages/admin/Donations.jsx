import { Link } from "react-router-dom";
import { Field } from "../../components/ui.jsx";
import { FormatPicker, MoneyInput, Panel, SaveBar, useAdmin, useSettingsForm, adminHref } from "./shared.jsx";

/** The donation page at /donate, paid through the same PayPal app as the shop. */
export default function Donations() {
  const { settings } = useAdmin();
  const currency = settings.store.currency;
  const { draft, set, setDraft, submit, status } = useSettingsForm("donations");
  return (
    <Panel title="Donations" intro="A page where people can give without buying anything. Donations go in the ledger as other income, not sales, and do not get a sales invoice.">
      <form className="card stack" onSubmit={submit}>
        <label className="check"><input type="checkbox" checked={draft.enabled} onChange={(e) => set("enabled", e.target.checked)} /> <strong>Take donations</strong></label>
        <p className="muted small" style={{ margin: 0 }}>To link it from the nav bar, tick "Show a Donate link" on <Link to={adminHref("/navigation")}>Navigation</Link>. You can also add a Donation section to the homepage.</p>
        <Field label="Page title"><input value={draft.title} onChange={(e) => set("title", e.target.value)} maxLength={80} required /></Field>
        <div className="row between"><strong>Text</strong><FormatPicker value={draft.format} onChange={(v) => set("format", v)} /></div>
        <textarea value={draft.body} onChange={(e) => set("body", e.target.value)} maxLength={4000} rows={5} />
        <div className="grid-2">
          <Field label={`Smallest amount (${currency})`}><MoneyInput value={draft.minimum} currency={currency} onChange={(v) => set("minimum", v ?? 1)} /></Field>
          <Field label={`Largest amount (${currency})`}><MoneyInput value={draft.maximum} currency={currency} onChange={(v) => set("maximum", v ?? draft.minimum)} /></Field>
        </div>
        <Field label="Quick amounts" hint="Up to six buttons.">
          <div className="row">
            {draft.presets.map((p, i) => (
              <div key={i} className="row" style={{ gap: 4 }}>
                <MoneyInput value={p} currency={currency} style={{ width: 100 }} onChange={(v) => setDraft((d) => ({ ...d, presets: d.presets.map((x, k) => (k === i ? v ?? 0 : x)) }))} />
                <button type="button" className="btn ghost small" onClick={() => setDraft((d) => ({ ...d, presets: d.presets.filter((_, k) => k !== i) }))} aria-label="Remove">✕</button>
              </div>
            ))}
            {draft.presets.length < 6 && <button type="button" className="btn ghost small" onClick={() => setDraft((d) => ({ ...d, presets: [...d.presets, d.minimum] }))}>Add</button>}
          </div>
        </Field>
        <label className="check"><input type="checkbox" checked={draft.showSupporters} onChange={(e) => set("showSupporters", e.target.checked)} /> <span>Show a supporters list. Only donors who typed a name and ticked the box appear on it.</span></label>
        <SaveBar status={status} />
      </form>
    </Panel>
  );
}
