import { CURRENCIES } from "../../../shared/money.js";
import { THEME_PRESETS, applyTheme } from "../../lib/theme.js";
import { Field } from "../../components/ui.jsx";
import { ImageUpload, MoneyInput, Panel, SaveBar, useAdmin, useSettingsForm } from "./shared.jsx";

/** The store's name, currency and shipping, and the colours and type of the whole site. */
export default function Appearance() {
  return (
    <Panel title="Store and theme" intro="What the shop is called, what it charges in, and how it looks.">
      <StoreForm />
      <ThemeForm />
    </Panel>
  );
}

function StoreForm() {
  const { settings } = useAdmin();
  const { draft, set, submit, status } = useSettingsForm("store");
  const currencyChanged = draft.currency !== settings.store.currency;
  return (
    <form className="card stack" onSubmit={(e) => {
      if (currencyChanged && !window.confirm(`Change the currency to ${draft.currency}? Prices are not converted: a price of 10.00 stays 10.00, now in ${draft.currency}. Check every product afterwards.`)) {
        e.preventDefault();
        return;
      }
      submit(e);
    }}>
      <h3>Store</h3>
      <div className="grid-2">
        <Field label="Store name"><input value={draft.name} onChange={(e) => set("name", e.target.value)} maxLength={80} required /></Field>
        <Field label="Tagline"><input value={draft.tagline} onChange={(e) => set("tagline", e.target.value)} maxLength={200} /></Field>
      </div>
      <div className="grid-3">
        <Field label="Currency" hint="Every price in the shop is in this currency.">
          <select value={draft.currency} onChange={(e) => set("currency", e.target.value)}>
            {Object.entries(CURRENCIES).map(([code, c]) => <option key={code} value={code}>{code}, {c.label}</option>)}
          </select>
        </Field>
        <Field label="Flat shipping per order" hint="Added once when the cart has anything physical.">
          <MoneyInput value={draft.shippingFlat} currency={draft.currency} onChange={(v) => set("shippingFlat", v ?? 0)} />
        </Field>
        <Field label="Free shipping from" hint="Order subtotal. Empty or 0 turns it off.">
          <MoneyInput value={draft.freeShippingOver} currency={draft.currency} onChange={(v) => set("freeShippingOver", v ?? 0)} />
        </Field>
      </div>
      <Field label="Contact email" hint="Shown in the footer. Optional."><input type="email" value={draft.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} maxLength={254} /></Field>
      <Field label="Footer text"><textarea value={draft.footerNote} onChange={(e) => set("footerNote", e.target.value)} maxLength={500} rows={2} /></Field>
      <Field label="Logo"><ImageUpload value={draft.logoUrl} onChange={(v) => set("logoUrl", v)} /></Field>
      <SaveBar status={status} />
    </form>
  );
}

function ThemeForm() {
  const { settings } = useAdmin();
  const { draft, setDraft, submit, status } = useSettingsForm("theme");
  const preview = (next) => {
    setDraft(next);
    applyTheme(next);
  };
  const colour = (key, label) => (
    <Field label={label}>
      <input type="color" value={draft[key]} onChange={(e) => preview({ ...draft, [key]: e.target.value })} />
    </Field>
  );
  return (
    <form className="card stack" onSubmit={submit}>
      <h3>Theme</h3>
      <p className="muted small" style={{ margin: 0 }}>Changes show on this page as you make them. They are only kept once you save.</p>
      <div className="row">
        <span className="small">Start from:</span>
        {Object.entries(THEME_PRESETS).map(([name, preset]) => (
          <button type="button" key={name} className="btn ghost small" onClick={() => preview({ ...draft, ...preset })}>
            <span style={{ display: "inline-block", width: 12, height: 12, borderRadius: 3, background: preset.primary }} /> {name}
          </button>
        ))}
      </div>
      <div className="grid-3">
        {colour("primary", "Main colour")}
        {colour("accent", "Accent (sale badges)")}
        {colour("background", "Page background")}
        {colour("surface", "Cards and panels")}
        {colour("text", "Text")}
        {colour("muted", "Quiet text")}
      </div>
      <div className="grid-3">
        <Field label="Light or dark"><select value={draft.mode} onChange={(e) => preview({ ...draft, mode: e.target.value })}><option value="light">Light</option><option value="dark">Dark</option></select></Field>
        <Field label="Corner roundness"><input type="range" min={0} max={24} value={draft.radius} onChange={(e) => preview({ ...draft, radius: Number(e.target.value) })} /></Field>
        <Field label="Font">
          <select value={draft.font} onChange={(e) => preview({ ...draft, font: e.target.value })}>
            <option value="system">System sans</option>
            <option value="serif">Serif</option>
            <option value="rounded">Rounded</option>
            <option value="mono">Monospace</option>
          </select>
        </Field>
      </div>
      <div className="row">
        <SaveBar status={status} label="Save theme" />
        <button type="button" className="btn ghost" onClick={() => preview(structuredClone(settings.theme))}>Undo unsaved changes</button>
      </div>
    </form>
  );
}
