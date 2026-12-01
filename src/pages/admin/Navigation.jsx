import { Field } from "../../components/ui.jsx";
import { Panel, SaveBar, useSettingsForm } from "./shared.jsx";

/** The nav bar's sections and links, and the maintenance switches. */
export default function Navigation() {
  return (
    <Panel title="Navigation and maintenance" intro="The sections in the nav bar are how products are grouped. The switches below close parts of the site while you work on them.">
      <VisibilityForm />
      <NavForm />
    </Panel>
  );
}

function VisibilityForm() {
  const { draft, set, submit, status } = useSettingsForm("visibility");
  const toggle = (key, label, hint) => (
    <label className="check">
      <input type="checkbox" checked={draft[key]} onChange={(e) => set(key, e.target.checked)} />
      <span><strong>{label}</strong><br /><span className="muted small">{hint}</span></span>
    </label>
  );
  return (
    <form className="card stack" onSubmit={submit}>
      <h3>What visitors can see</h3>
      <p className="muted small" style={{ margin: 0 }}>Unticked parts show the maintenance message instead. You still see them while signed in here, with a strip at the top saying so.</p>
      {toggle("homepage", "Homepage open", "The front page.")}
      {toggle("shop", "Shop open", "Sections, product pages and the cart. Closing it also stops checkout.")}
      {toggle("checkout", "Checkout open", "Visitors can browse but not pay. Handy while you test PayPal.")}
      <div className="grid-2">
        <Field label="Maintenance heading"><input value={draft.maintenanceTitle} onChange={(e) => set("maintenanceTitle", e.target.value)} maxLength={80} required /></Field>
        <Field label="Maintenance message"><textarea value={draft.maintenanceMessage} onChange={(e) => set("maintenanceMessage", e.target.value)} maxLength={1000} rows={3} /></Field>
      </div>
      <SaveBar status={status} />
    </form>
  );
}

function NavForm() {
  const { draft, setDraft, set, submit, status } = useSettingsForm("navigation");
  const updateCategory = (index, changes) =>
    setDraft((d) => ({ ...d, categories: d.categories.map((c, i) => (i === index ? { ...c, ...changes } : c)) }));
  const move = (index, delta) =>
    setDraft((d) => {
      const list = [...d.categories];
      const target = index + delta;
      if (target < 0 || target >= list.length) return d;
      [list[index], list[target]] = [list[target], list[index]];
      return { ...d, categories: list };
    });

  return (
    <form className="card stack" onSubmit={submit}>
      <h3>Sections</h3>
      <p className="muted small" style={{ margin: 0 }}>
        A hidden section takes its products out of the shop too. Changing a section's web name moves it to a new address, and its products need moving with it.
      </p>
      {draft.categories.map((c, i) => (
        <div key={i} className="row">
          <input value={c.label} onChange={(e) => updateCategory(i, { label: e.target.value })} maxLength={40} placeholder="Label" style={{ width: 180 }} aria-label="Label" required />
          <input value={c.slug} onChange={(e) => updateCategory(i, { slug: e.target.value.toLowerCase() })} maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="web-name" style={{ width: 160 }} aria-label="Web name" required />
          <label className="check small"><input type="checkbox" checked={c.visible} onChange={(e) => updateCategory(i, { visible: e.target.checked })} /> Shown</label>
          <button type="button" className="btn ghost small" onClick={() => move(i, -1)} aria-label="Move up">↑</button>
          <button type="button" className="btn ghost small" onClick={() => move(i, 1)} aria-label="Move down">↓</button>
          <button type="button" className="btn ghost small" onClick={() => setDraft((d) => ({ ...d, categories: d.categories.filter((_, k) => k !== i) }))}>Remove</button>
        </div>
      ))}
      <div><button type="button" className="btn ghost small" onClick={() => setDraft((d) => ({ ...d, categories: [...d.categories, { label: "New section", slug: `section-${d.categories.length + 1}`, visible: true }] }))}>Add a section</button></div>

      <h3 style={{ marginTop: 16 }}>Extra links</h3>
      {draft.links.map((l, i) => (
        <div key={i} className="row">
          <input value={l.label} onChange={(e) => setDraft((d) => ({ ...d, links: d.links.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) }))} placeholder="Label" maxLength={40} style={{ width: 180 }} required />
          <input value={l.href} onChange={(e) => setDraft((d) => ({ ...d, links: d.links.map((x, k) => (k === i ? { ...x, href: e.target.value } : x)) }))} placeholder="/page or https://…" maxLength={500} style={{ flex: 1 }} required />
          <button type="button" className="btn ghost small" onClick={() => setDraft((d) => ({ ...d, links: d.links.filter((_, k) => k !== i) }))}>Remove</button>
        </div>
      ))}
      <div><button type="button" className="btn ghost small" onClick={() => setDraft((d) => ({ ...d, links: [...d.links, { label: "", href: "" }] }))} disabled={draft.links.length >= 8}>Add a link</button></div>
      <label className="check"><input type="checkbox" checked={draft.showDonate} onChange={(e) => set("showDonate", e.target.checked)} /> <span>Show a Donate link (when donations are switched on)</span></label>
      <SaveBar status={status} />
    </form>
  );
}
