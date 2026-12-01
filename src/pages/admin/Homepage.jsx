import { Link } from "react-router-dom";
import { SECTION_LABELS, SECTION_TYPES } from "../../../shared/constants.js";
import { Field } from "../../components/ui.jsx";
import { FormatPicker, ImageUpload, Panel, SaveBar, useAdmin, useSettingsForm } from "./shared.jsx";

/** Builds the homepage from sections, and sets its background. */

const NEW_SECTION = {
  hero: { heading: "A new heading", subheading: "", ctaLabel: "", ctaHref: "", imageUrl: "", align: "left" },
  banner: { imageUrl: "", heading: "", text: "", href: "", height: 260, background: "" },
  products: { heading: "Products", source: "newest", category: "", limit: 8, columns: 4 },
  categories: { heading: "Shop by section" },
  text: { heading: "", body: "", format: "markdown", align: "left" },
  donate: { heading: "Like what we do?", text: "Chip in to keep it going.", ctaLabel: "Donate" },
};

export default function Homepage() {
  const { draft, setDraft, set, submit, status } = useSettingsForm("homepage");
  const sections = draft.sections;

  const update = (index, changes) =>
    setDraft((d) => ({ ...d, sections: d.sections.map((s, i) => (i === index ? { ...s, ...changes } : s)) }));
  const updateProps = (index, key, value) =>
    setDraft((d) => ({ ...d, sections: d.sections.map((s, i) => (i === index ? { ...s, props: { ...s.props, [key]: value } } : s)) }));
  const move = (index, delta) =>
    setDraft((d) => {
      const next = [...d.sections];
      const target = index + delta;
      if (target < 0 || target >= next.length) return d;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...d, sections: next };
    });
  const add = (type) =>
    setDraft((d) => ({
      ...d,
      sections: [...d.sections, { id: `${type}-${Date.now().toString(36)}`, type, visible: true, props: structuredClone(NEW_SECTION[type]) }],
    }));
  const remove = (index) => setDraft((d) => ({ ...d, sections: d.sections.filter((_, i) => i !== index) }));

  return (
    <Panel title="Homepage" intro="The front page is a stack of sections. Add them, put them in order, switch any of them off for a while.">
      <form className="stack" onSubmit={submit}>
        <div className="card stack">
          <h3>Background</h3>
          <div className="grid-3">
            <Field label="Kind">
              <select value={draft.background.type} onChange={(e) => set("background.type", e.target.value)}>
                <option value="color">Plain colour</option>
                <option value="gradient">Gradient</option>
                <option value="image">Image</option>
              </select>
            </Field>
            {draft.background.type !== "image" && (
              <Field label={draft.background.type === "gradient" ? "From" : "Colour"} hint="Empty uses the theme's background.">
                <input type="color" value={draft.background.value || "#f8fafc"} onChange={(e) => set("background.value", e.target.value)} />
              </Field>
            )}
            {draft.background.type === "gradient" && (
              <Field label="To"><input type="color" value={draft.background.value2 || "#ffffff"} onChange={(e) => set("background.value2", e.target.value)} /></Field>
            )}
            {draft.background.type === "image" && (
              <Field label="Darken the image, %" hint="Helps text stay readable.">
                <input type="number" min={0} max={90} value={draft.background.overlay} onChange={(e) => set("background.overlay", Number(e.target.value))} />
              </Field>
            )}
          </div>
          {draft.background.type === "image" && <ImageUpload value={draft.background.imageUrl} onChange={(v) => set("background.imageUrl", v)} />}
          {draft.background.value && draft.background.type !== "image" && (
            <div><button type="button" className="btn link small" onClick={() => { set("background.value", ""); set("background.value2", ""); }}>Use the theme background instead</button></div>
          )}
        </div>

        {sections.map((section, index) => (
          <div key={section.id} className="section-editor">
            <header>
              <strong className="grow">{SECTION_LABELS[section.type]}</strong>
              <label className="check small"><input type="checkbox" checked={section.visible} onChange={(e) => update(index, { visible: e.target.checked })} /> Shown</label>
              <button type="button" className="btn ghost small" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move up">↑</button>
              <button type="button" className="btn ghost small" onClick={() => move(index, 1)} disabled={index === sections.length - 1} aria-label="Move down">↓</button>
              <button type="button" className="btn ghost small" onClick={() => remove(index)}>Remove</button>
            </header>
            <div className="body stack">
              <SectionFields section={section} onChange={(key, value) => updateProps(index, key, value)} />
            </div>
          </div>
        ))}

        <div className="card row">
          <span className="small">Add a section:</span>
          {Object.values(SECTION_TYPES).map((type) => (
            <button type="button" key={type} className="btn ghost small" onClick={() => add(type)}>{SECTION_LABELS[type]}</button>
          ))}
        </div>
        <SaveBar status={status} label="Save homepage" />
        <p className="small"><Link to="/" target="_blank">Open the homepage in a new tab</Link> to see it after saving.</p>
      </form>
    </Panel>
  );
}

function SectionFields({ section, onChange }) {
  const { settings } = useAdmin();
  const p = section.props;
  const input = (key, label, extra = {}) => (
    <Field label={label} hint={extra.hint}>
      <input value={p[key] ?? ""} onChange={(e) => onChange(key, e.target.value)} maxLength={extra.max ?? 200} placeholder={extra.placeholder} />
    </Field>
  );
  const linkHint = "A page here like /shop, or a full https:// address.";

  switch (section.type) {
    case "hero":
      return (
        <>
          {input("heading", "Heading", { max: 120 })}
          <Field label="Text under it"><textarea value={p.subheading} onChange={(e) => onChange("subheading", e.target.value)} maxLength={400} rows={3} /></Field>
          <div className="grid-3">
            {input("ctaLabel", "Button text", { max: 40 })}
            {input("ctaHref", "Button link", { hint: linkHint, max: 500 })}
            <Field label="Layout"><select value={p.align} onChange={(e) => onChange("align", e.target.value)}><option value="left">Text left, image right</option><option value="center">Centred</option></select></Field>
          </div>
          <Field label="Image (optional)"><ImageUpload value={p.imageUrl} onChange={(v) => onChange("imageUrl", v)} /></Field>
        </>
      );
    case "banner":
      return (
        <>
          <Field label="Banner image"><ImageUpload value={p.imageUrl} onChange={(v) => onChange("imageUrl", v)} /></Field>
          <div className="grid-2">
            {input("heading", "Heading", { max: 120 })}
            {input("text", "Text", { max: 300 })}
          </div>
          <div className="grid-3">
            {input("href", "Links to", { hint: linkHint, max: 500 })}
            <Field label="Height in pixels"><input type="number" min={120} max={640} value={p.height} onChange={(e) => onChange("height", Number(e.target.value))} /></Field>
            <Field label="Colour when there is no image"><input type="color" value={p.background || "#2563eb"} onChange={(e) => onChange("background", e.target.value)} /></Field>
          </div>
        </>
      );
    case "products":
      return (
        <div className="grid-3">
          {input("heading", "Heading", { max: 120 })}
          <Field label="Show">
            <select value={p.source} onChange={(e) => onChange("source", e.target.value)}>
              <option value="featured">Featured products</option>
              <option value="newest">Newest</option>
              <option value="sale">On sale</option>
              <option value="category">One section</option>
            </select>
          </Field>
          {p.source === "category" && (
            <Field label="Section">
              <select value={p.category} onChange={(e) => onChange("category", e.target.value)}>
                <option value="">Pick one</option>
                {settings.navigation.categories.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
              </select>
            </Field>
          )}
          <Field label="How many"><input type="number" min={1} max={24} value={p.limit} onChange={(e) => onChange("limit", Number(e.target.value))} /></Field>
          <Field label="Columns"><input type="number" min={2} max={5} value={p.columns} onChange={(e) => onChange("columns", Number(e.target.value))} /></Field>
        </div>
      );
    case "categories":
      return input("heading", "Heading", { max: 120 });
    case "text":
      return (
        <>
          <div className="grid-3">
            {input("heading", "Heading", { max: 120 })}
            <Field label="Format"><FormatPicker value={p.format} onChange={(v) => onChange("format", v)} /></Field>
            <Field label="Align"><select value={p.align} onChange={(e) => onChange("align", e.target.value)}><option value="left">Left</option><option value="center">Centre</option></select></Field>
          </div>
          <Field label="Text"><textarea value={p.body} onChange={(e) => onChange("body", e.target.value)} maxLength={8000} rows={6} /></Field>
        </>
      );
    case "donate":
      return (
        <div className="grid-3">
          {input("heading", "Heading", { max: 120 })}
          {input("text", "Text", { max: 400 })}
          {input("ctaLabel", "Button text", { max: 40 })}
        </div>
      );
    default:
      return null;
  }
}
