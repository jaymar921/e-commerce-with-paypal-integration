import RichText from "../../components/RichText.jsx";
import { Field } from "../../components/ui.jsx";
import { FormatPicker, Panel, SaveBar, useSettingsForm } from "./shared.jsx";

/** The popup for a sale or an announcement. Every save counts as a new notice, so visitors who closed the old one see it again. */
export default function Notice() {
  const { draft, set, submit, status } = useSettingsForm("notice");
  return (
    <Panel title="Sale or notice popup" intro="A popup visitors see once. Use it for a sale, a shipping delay, a new release. Saving shows it again to everyone, including people who closed the last one.">
      <form className="card stack" onSubmit={submit}>
        <label className="check"><input type="checkbox" checked={draft.enabled} onChange={(e) => set("enabled", e.target.checked)} /> <strong>Show the popup</strong></label>
        <div className="grid-2">
          <Field label="Title"><input value={draft.title} onChange={(e) => set("title", e.target.value)} maxLength={120} /></Field>
          <Field label="Where">
            <select value={draft.where} onChange={(e) => set("where", e.target.value)}>
              <option value="home">Homepage only</option>
              <option value="all">Every page</option>
            </select>
          </Field>
        </div>
        <div className="row between"><strong>Message</strong><FormatPicker value={draft.format} onChange={(v) => set("format", v)} /></div>
        <textarea value={draft.body} onChange={(e) => set("body", e.target.value)} maxLength={4000} rows={6} />
        <div className="grid-2">
          <Field label="Button text (optional)"><input value={draft.ctaLabel} onChange={(e) => set("ctaLabel", e.target.value)} maxLength={40} /></Field>
          <Field label="Button link" hint="/shop/software, or https://…"><input value={draft.ctaHref} onChange={(e) => set("ctaHref", e.target.value)} maxLength={500} /></Field>
        </div>
        {(draft.title || draft.body) && (
          <div className="alert">
            <div className="muted small">Preview</div>
            {draft.title && <h3>{draft.title}</h3>}
            <RichText text={draft.body} format={draft.format} />
          </div>
        )}
        <SaveBar status={status} />
      </form>
    </Panel>
  );
}
