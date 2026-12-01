import { Link } from "react-router-dom";
import { formatMoney } from "../../shared/money.js";
import { useSite } from "../lib/site.jsx";

/** Small shared pieces. */

export function Money({ amount, currency }) {
  const site = useSite();
  return <>{formatMoney(amount, currency ?? site?.settings?.store.currency ?? "USD")}</>;
}

export function Price({ product }) {
  return (
    <span className="price">
      <Money amount={product.price} />
      {product.onSale && <s><Money amount={product.regularPrice} /></s>}
    </span>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Alert({ error, ok, children }) {
  if (!error && !ok && !children) return null;
  if (error) return <div className="alert error" role="alert">{error.message ?? String(error)}</div>;
  if (ok) return <div className="alert ok" role="status">{ok}</div>;
  return <div className="alert">{children}</div>;
}

export function Spinner({ label = "Loading…" }) {
  return <p className="muted" aria-live="polite">{label}</p>;
}

export function ProductCard({ product }) {
  const image = product.images?.[0];
  return (
    <Link to={`/p/${product.slug}`} className="product-card">
      <div className="thumb">
        {image ? <img src={image.url} alt={image.alt || product.name} loading="lazy" /> : <div className="placeholder-thumb" aria-hidden="true">{product.type === "software" ? "⬇" : "▢"}</div>}
        {product.onSale && <span className="badge sale">Sale</span>}
      </div>
      <div className="body">
        <span className="name">{product.name}</span>
        {product.summary && <span className="muted small">{product.summary}</span>}
        <span style={{ marginTop: "auto", paddingTop: 6 }}>
          <Price product={product} />
          {!product.inStock && <span className="badge" style={{ marginLeft: 8 }}>Sold out</span>}
        </span>
      </div>
    </Link>
  );
}

export function formatDate(value, withTime = false) {
  if (!value) return "";
  const date = new Date(value);
  return withTime ? date.toLocaleString() : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value < 10 && unit > 0 ? 1 : 0)} ${units[unit]}`;
}

export const STATUS_TONE = {
  completed: "ok",
  pending: "warn",
  created: "warn",
  partially_refunded: "warn",
  refunded: "bad",
  denied: "bad",
};
