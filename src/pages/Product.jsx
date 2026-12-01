import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api.js";
import { cart } from "../lib/cart.js";
import RichText from "../components/RichText.jsx";
import { Alert, Price, Spinner, formatBytes, formatDate } from "../components/ui.jsx";

export default function Product() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, product: null, error: null });
  const [image, setImage] = useState(0);
  const [tab, setTab] = useState("description");
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    let live = true;
    setState({ loading: true, product: null, error: null });
    setImage(0);
    setTab("description");
    api
      .get(`/products/${encodeURIComponent(slug)}`)
      .then((data) => {
        if (!live) return;
        setState({ loading: false, product: data.product, error: null });
        document.title = data.product.name;
      })
      .catch((error) => live && setState({ loading: false, product: null, error }));
    return () => {
      live = false;
    };
  }, [slug]);

  if (state.loading) return <div className="wrap page"><Spinner /></div>;
  if (state.error) {
    return (
      <div className="wrap page">
        <Alert error={state.error} />
        <p><Link to="/shop">Back to the shop</Link></p>
      </div>
    );
  }

  const p = state.product;
  const software = p.type === "software";
  const canBuy = p.inStock && (!software || p.software?.currentVersion);

  const add = (go) => {
    cart.add(p.id, quantity, { single: software });
    if (go) return navigate("/cart");
    setAdded(true);
    setTimeout(() => setAdded(false), 2500);
  };

  return (
    <div className="wrap page">
      <div className="product-layout">
        <div className="gallery">
          <div className="main">
            {p.images.length ? <img src={p.images[image]?.url} alt={p.images[image]?.alt || p.name} /> : <div className="placeholder-thumb">{software ? "⬇" : "▢"}</div>}
          </div>
          {p.images.length > 1 && (
            <div className="thumbs">
              {p.images.map((img, i) => (
                <button type="button" key={img.url} className={i === image ? "active" : ""} onClick={() => setImage(i)} aria-label={`Photo ${i + 1}`}>
                  <img src={img.url} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="stack">
          <div className="row">
            <span className="badge">{software ? "Download" : "Ships to you"}</span>
            {p.onSale && <span className="badge sale">On sale{p.saleEndsAt ? ` until ${formatDate(p.saleEndsAt)}` : ""}</span>}
          </div>
          <h1>{p.name}</h1>
          {p.summary && <p className="muted" style={{ fontSize: "1.1rem" }}>{p.summary}</p>}
          <div style={{ fontSize: "1.6rem" }}><Price product={p} /></div>
          {software && p.software?.currentVersion && (
            <p className="muted small">
              Version {p.software.currentVersion}
              {p.software.releasedAt ? `, released ${formatDate(p.software.releasedAt)}` : ""}
              {p.software.fileSize ? `, ${formatBytes(p.software.fileSize)}` : ""}. The download unlocks in your account as soon as you pay.
            </p>
          )}
          {!software && p.stock !== null && p.stock > 0 && p.stock <= 5 && <p className="small">Only {p.stock} left.</p>}

          {canBuy ? (
            <div className="row">
              {!software && (
                <input type="number" min={1} max={Math.min(99, p.stock ?? 99)} value={quantity} onChange={(e) => setQuantity(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} aria-label="Quantity" style={{ width: 80 }} />
              )}
              <button type="button" className="btn" onClick={() => add(true)}>Buy now</button>
              <button type="button" className="btn ghost" onClick={() => add(false)}>Add to cart</button>
            </div>
          ) : (
            <div className="alert">{software ? "Not available to download yet." : "Sold out for now."}</div>
          )}
          {added && <div className="alert ok" role="status">Added. <Link to="/cart">Go to the cart</Link></div>}
        </div>
      </div>

      <div style={{ marginTop: 40 }}>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "description"} className={tab === "description" ? "active" : ""} onClick={() => setTab("description")}>Description</button>
          {software && p.software?.history?.length > 0 && (
            <button type="button" role="tab" aria-selected={tab === "changelog"} className={tab === "changelog" ? "active" : ""} onClick={() => setTab("changelog")}>
              What&apos;s new in {p.software.currentVersion}
            </button>
          )}
          {software && p.software?.history?.length > 1 && (
            <button type="button" role="tab" aria-selected={tab === "history"} className={tab === "history" ? "active" : ""} onClick={() => setTab("history")}>Older versions</button>
          )}
        </div>
        {tab === "description" && (p.description ? <RichText text={p.description} format={p.descriptionFormat} /> : <p className="muted">No description yet.</p>)}
        {tab === "changelog" && <RichText text={p.software.changelog} format={p.software.changelogFormat} />}
        {tab === "history" && (
          <div className="stack">
            {p.software.history.slice(1).map((v) => (
              <details key={v.version} className="card">
                <summary><strong>{v.version}</strong> <span className="muted small">{formatDate(v.releasedAt)}</span></summary>
                <RichText text={v.changelog} format={v.changelogFormat} />
              </details>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
