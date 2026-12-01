import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { formatMoney } from "../../../shared/money.js";
import { api } from "../../lib/api.js";
import RichText from "../../components/RichText.jsx";
import { Alert, Field, Spinner, formatBytes, formatDate } from "../../components/ui.jsx";
import { FormatPicker, MoneyInput, Panel, uploadFiles, useAdmin, adminHref } from "./shared.jsx";

/** The catalogue: list, editor, photos, and software versions. */
export default function Products() {
  const [products, setProducts] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = () => api.get("/admin/products").then((d) => setProducts(d.products)).catch(setError);
  useEffect(() => {
    load();
  }, []);

  if (editing) {
    return <ProductEditor product={editing === "new" ? null : editing} onClose={() => { setEditing(null); load(); }} />;
  }

  return (
    <Panel title="Products" intro="Physical items ship to the buyer. Software is downloaded from the buyer's account once they have paid.">
      <div><button type="button" className="btn" onClick={() => setEditing("new")}>Add a product</button></div>
      <Alert error={error} />
      {!products ? <Spinner /> : products.length === 0 ? <p className="muted">No products yet.</p> : (
        <div className="card table-scroll">
          <table className="table">
            <thead><tr><th>Name</th><th>Type</th><th>Section</th><th className="num">Price</th><th>Stock / version</th><th>Status</th></tr></thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td><button type="button" className="btn link" onClick={() => setEditing(p)}>{p.name}</button><div className="muted small">/p/{p.slug}</div></td>
                  <td>{p.type}</td>
                  <td>{p.category}</td>
                  <td className="num"><ProductPrice product={p} /></td>
                  <td>{p.type === "software" ? p.currentVersion ?? <span className="badge warn">No file yet</span> : p.stock ?? "Unlimited"}</td>
                  <td>{p.active ? <span className="badge ok">On sale</span> : <span className="badge">Hidden</span>} {p.featured && <span className="badge">Featured</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function ProductPrice({ product }) {
  const { settings } = useAdmin();
  const c = settings.store.currency;
  return product.salePrice !== null && product.salePrice !== undefined ? (
    <>{formatMoney(product.salePrice, c)} <s className="muted">{formatMoney(product.price, c)}</s></>
  ) : (
    formatMoney(product.price, c)
  );
}

/** A stored UTC date as the local "YYYY-MM-DDTHH:mm" a datetime-local input wants. */
function toLocalInput(value) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const slugify = (text) => text.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

function ProductEditor({ product, onClose }) {
  const { settings } = useAdmin();
  const currency = settings.store.currency;
  const categories = settings.navigation.categories;
  const [draft, setDraft] = useState(() =>
    product
      ? { ...product, saleEndsAt: toLocalInput(product.saleEndsAt) }
      : {
          type: "physical",
          name: "",
          slug: "",
          category: categories[0]?.slug ?? "",
          summary: "",
          description: "",
          descriptionFormat: "markdown",
          images: [],
          price: 0,
          salePrice: null,
          saleEndsAt: "",
          stock: null,
          active: false,
          featured: false,
          sortOrder: 0,
        },
  );
  const [slugTouched, setSlugTouched] = useState(Boolean(product));
  const [status, setStatus] = useState({ busy: false, error: null, ok: null });
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState(false);
  const [saved, setSaved] = useState(product);

  const set = (key, value) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async (event) => {
    event.preventDefault();
    setStatus({ busy: true });
    const body = {
      ...draft,
      saleEndsAt: draft.salePrice !== null && draft.saleEndsAt ? new Date(draft.saleEndsAt).toISOString() : null,
      stock: draft.type === "physical" && draft.stock !== null && draft.stock !== "" ? Number(draft.stock) : null,
    };
    for (const key of ["id", "versions", "currentVersion", "createdAt", "updatedAt", "createdBy", "updatedBy"]) delete body[key];
    try {
      const data = saved ? await api.put(adminHref(`/products/${saved.id}`), body) : await api.post("/admin/products", body);
      setSaved(data.product);
      setDraft((d) => ({ ...d, ...data.product, saleEndsAt: d.saleEndsAt }));
      setStatus({ ok: saved ? "Saved." : "Created. Add versions below if this is software." });
    } catch (error) {
      setStatus({ error });
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete ${saved.name}? If anyone has bought it, it is hidden instead so their orders still make sense.`)) return;
    try {
      const data = await api.del(adminHref(`/products/${saved.id}`));
      if (data.hidden) window.alert("It has orders against it, so it was hidden rather than deleted.");
      onClose();
    } catch (error) {
      setStatus({ error });
    }
  };

  const addImages = async (files) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const uploaded = await uploadFiles("productImage", files);
      setDraft((d) => ({ ...d, images: [...d.images, ...uploaded.map((u) => ({ url: u.url, key: u.key, alt: "" }))].slice(0, 12) }));
    } catch (error) {
      setStatus({ error });
    } finally {
      setUploading(false);
    }
  };

  const moveImage = (index, delta) =>
    setDraft((d) => {
      const images = [...d.images];
      const [item] = images.splice(index, 1);
      images.splice(Math.max(0, Math.min(images.length, index + delta)), 0, item);
      return { ...d, images };
    });

  return (
    <Panel title={saved ? `Edit ${saved.name}` : "New product"}>
      <div className="row"><button type="button" className="btn ghost small" onClick={onClose}>← Back to the list</button>{saved?.active && <Link to={`/p/${saved.slug}`} target="_blank">View in the shop</Link>}</div>
      <form className="card stack" onSubmit={save}>
        <div className="grid-3">
          <Field label="Type" hint={product ? "Fixed once created." : "Software is delivered as a download."}>
            <select value={draft.type} onChange={(e) => set("type", e.target.value)} disabled={Boolean(saved)}>
              <option value="physical">Physical item</option>
              <option value="software">Software / download</option>
            </select>
          </Field>
          <Field label="Section" hint={<>Sections are set on <Link to={adminHref("/navigation")}>Navigation</Link>.</>}>
            <select value={draft.category} onChange={(e) => set("category", e.target.value)} required>
              {categories.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Sort order" hint="Lower comes first.">
            <input type="number" value={draft.sortOrder} onChange={(e) => set("sortOrder", Number(e.target.value))} />
          </Field>
        </div>
        <div className="grid-2">
          <Field label="Name">
            <input value={draft.name} maxLength={120} required onChange={(e) => { set("name", e.target.value); if (!slugTouched) set("slug", slugify(e.target.value)); }} />
          </Field>
          <Field label="Web address" hint={`/p/${draft.slug || "…"}`}>
            <input value={draft.slug} maxLength={80} required pattern="[a-z0-9]+(-[a-z0-9]+)*" onChange={(e) => { setSlugTouched(true); set("slug", e.target.value); }} />
          </Field>
        </div>
        <Field label="One line summary" hint="Shown under the name on product cards."><input value={draft.summary} maxLength={300} onChange={(e) => set("summary", e.target.value)} /></Field>

        <div className="grid-3">
          <Field label={`Price (${currency})`}><MoneyInput value={draft.price} currency={currency} onChange={(v) => set("price", v ?? 0)} required /></Field>
          <Field label="Sale price" hint="Leave empty for no sale."><MoneyInput value={draft.salePrice} currency={currency} onChange={(v) => set("salePrice", v)} /></Field>
          <Field label="Sale ends" hint="Optional. Your local time."><input type="datetime-local" value={draft.saleEndsAt ?? ""} onChange={(e) => set("saleEndsAt", e.target.value)} disabled={draft.salePrice === null} /></Field>
        </div>
        {draft.type === "physical" && (
          <Field label="Stock" hint="Leave empty if you never run out.">
            <input type="number" min={0} value={draft.stock ?? ""} onChange={(e) => set("stock", e.target.value === "" ? null : Number(e.target.value))} style={{ maxWidth: 160 }} />
          </Field>
        )}

        <div>
          <div className="row between">
            <strong>Photos</strong>
            <label className="btn ghost small" style={{ cursor: "pointer" }}>
              {uploading ? "Uploading…" : "Upload photos"}
              <input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif,image/avif" className="hidden" disabled={uploading} onChange={(e) => { addImages(e.target.files); e.target.value = ""; }} />
            </label>
          </div>
          {draft.images.length === 0 ? <p className="muted small">No photos. The first one is the cover.</p> : (
            <div className="image-list" style={{ marginTop: 10 }}>
              {draft.images.map((img, i) => (
                <figure key={img.url}>
                  <img src={img.url} alt="" />
                  <input value={img.alt} placeholder="Describe it" maxLength={200} style={{ marginTop: 4, padding: 4, fontSize: "0.8rem" }}
                    onChange={(e) => setDraft((d) => ({ ...d, images: d.images.map((x, k) => (k === i ? { ...x, alt: e.target.value } : x)) }))} />
                  <div className="row" style={{ gap: 4, marginTop: 4 }}>
                    <button type="button" className="btn ghost small" onClick={() => moveImage(i, -1)} aria-label="Move left">←</button>
                    <button type="button" className="btn ghost small" onClick={() => moveImage(i, 1)} aria-label="Move right">→</button>
                    <button type="button" className="btn ghost small" onClick={() => setDraft((d) => ({ ...d, images: d.images.filter((_, k) => k !== i) }))}>✕</button>
                  </div>
                </figure>
              ))}
            </div>
          )}
        </div>

        <div className="stack">
          <div className="row between">
            <strong>Description</strong>
            <div className="row"><FormatPicker value={draft.descriptionFormat} onChange={(v) => set("descriptionFormat", v)} /><button type="button" className="btn ghost small" onClick={() => setPreview(!preview)}>{preview ? "Edit" : "Preview"}</button></div>
          </div>
          {preview ? <div className="alert"><RichText text={draft.description} format={draft.descriptionFormat} /></div> : (
            <textarea value={draft.description} maxLength={50000} rows={12} onChange={(e) => set("description", e.target.value)} placeholder={draft.descriptionFormat === "bbcode" ? "[b]Bold[/b], [url=https://…]links[/url], [list][*]items[/list]" : "**Bold**, [links](https://…), - lists, ## headings"} />
          )}
        </div>

        <div className="row">
          <label className="check"><input type="checkbox" checked={draft.active} onChange={(e) => set("active", e.target.checked)} /> <span>On sale (visible in the shop)</span></label>
          <label className="check"><input type="checkbox" checked={draft.featured} onChange={(e) => set("featured", e.target.checked)} /> <span>Featured on the homepage</span></label>
        </div>
        <Alert error={status.error} ok={status.ok} />
        <div className="row between">
          <button className="btn" disabled={status.busy || uploading}>{saved ? "Save changes" : "Create product"}</button>
          {saved && <button type="button" className="btn ghost small" onClick={remove}>Delete</button>}
        </div>
      </form>

      {saved && saved.type === "software" && <Versions product={saved} onChange={setSaved} />}
    </Panel>
  );
}

function Versions({ product, onChange }) {
  const { settings } = useAdmin();
  const [draft, setDraft] = useState({ version: "", changelog: "", changelogFormat: "markdown", file: null });
  const [status, setStatus] = useState({ busy: false, error: null, ok: null });
  const [progress, setProgress] = useState("");

  const upload = async (files) => {
    if (!files?.length) return;
    setProgress("Uploading…");
    try {
      const [file] = await uploadFiles("softwareFile", files);
      setDraft((d) => ({ ...d, file: { key: file.key, name: file.name, size: file.size } }));
      setProgress("");
    } catch (error) {
      setProgress("");
      setStatus({ error });
    }
  };

  const publish = async (event) => {
    event.preventDefault();
    if (!draft.file) return setStatus({ error: new Error("Upload the file for this version first.") });
    setStatus({ busy: true });
    try {
      const data = await api.post(adminHref(`/products/${product.id}/versions`), draft);
      onChange(data.product);
      setDraft({ version: "", changelog: "", changelogFormat: draft.changelogFormat, file: null });
      setStatus({ ok: "Released. Owners can download it now." });
    } catch (error) {
      setStatus({ error });
    }
  };

  const makeCurrent = async (version) => {
    const data = await api.put(adminHref(`/products/${product.id}/versions/${encodeURIComponent(version)}`), { current: true });
    onChange(data.product);
  };

  const removeVersion = async (version) => {
    if (!window.confirm(`Remove version ${version} and delete its file? Buyers can no longer download it.`)) return;
    const data = await api.del(adminHref(`/products/${product.id}/versions/${encodeURIComponent(version)}`));
    onChange(data.product);
  };

  return (
    <div className="card stack">
      <h3>Versions</h3>
      <p className="muted small" style={{ margin: 0 }}>
        The current version is the one shown on the product page, with its changelog. Buyers can download any version listed here.
        {!settings.uploadthing.privateFiles && " Files are public but unguessable on UploadThing's free plan; switch on private files on the Storage tab if your plan allows it."}
      </p>
      {(product.versions ?? []).length > 0 && (
        <table className="table">
          <tbody>
            {product.versions.map((v) => (
              <tr key={v.version}>
                <td><strong>{v.version}</strong> {v.version === product.currentVersion && <span className="badge ok">Current</span>}<div className="muted small">{formatDate(v.releasedAt)}</div></td>
                <td>{v.file?.name} <span className="muted small">{formatBytes(v.file?.size)}</span></td>
                <td className="num">
                  {v.version !== product.currentVersion && <button type="button" className="btn link small" onClick={() => makeCurrent(v.version)}>Make current</button>}{" "}
                  <button type="button" className="btn link small" onClick={() => removeVersion(v.version)}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form className="stack" onSubmit={publish}>
        <h4 style={{ margin: 0 }}>Release a new version</h4>
        <div className="grid-2">
          <Field label="Version number"><input value={draft.version} onChange={(e) => setDraft({ ...draft, version: e.target.value })} placeholder="1.0.0" maxLength={32} required /></Field>
          <Field label="File">
            <label className="btn ghost" style={{ cursor: "pointer" }}>
              {progress || (draft.file ? `${draft.file.name} (${formatBytes(draft.file.size)})` : "Choose and upload")}
              <input type="file" className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
            </label>
          </Field>
        </div>
        <div className="row between"><strong>Changelog</strong><FormatPicker value={draft.changelogFormat} onChange={(v) => setDraft({ ...draft, changelogFormat: v })} /></div>
        <textarea value={draft.changelog} onChange={(e) => setDraft({ ...draft, changelog: e.target.value })} rows={8} maxLength={30000} required placeholder="What changed in this version" />
        <Alert error={status.error} ok={status.ok} />
        <div><button className="btn" disabled={status.busy || Boolean(progress)}>Release</button></div>
      </form>
    </div>
  );
}
