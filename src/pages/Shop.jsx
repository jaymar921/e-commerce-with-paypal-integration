import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { api, qs } from "../lib/api.js";
import { useSite } from "../lib/site.jsx";
import { Alert, ProductCard, Spinner } from "../components/ui.jsx";

const PAGE_SIZE = 24;

/** Every product, or one section of them, with search and sorting. */
export default function Shop() {
  const { category } = useParams();
  const { settings } = useSite();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState({ loading: true, items: [], total: 0, error: null });
  const sort = params.get("sort") ?? "default";
  const q = params.get("q") ?? "";
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const section = settings.navigation.categories.find((c) => c.slug === category);

  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    api
      .get(`/products${qs({ category, sort, q, page, limit: PAGE_SIZE })}`)
      .then((data) => live && setState({ loading: false, items: data.items, total: data.total, error: null }))
      .catch((error) => live && setState({ loading: false, items: [], total: 0, error }));
    return () => {
      live = false;
    };
  }, [category, sort, q, page]);

  const update = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
    setParams(next, { replace: true });
  };

  const pages = Math.ceil(state.total / PAGE_SIZE);

  return (
    <div className="wrap page">
      <div className="row between" style={{ marginBottom: 20 }}>
        <h1 style={{ margin: 0 }}>{section?.label ?? "Shop"}</h1>
        <form
          className="row"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            update({ q: new FormData(e.currentTarget).get("q"), page: "" });
          }}
        >
          <input name="q" type="search" placeholder="Search" defaultValue={q} aria-label="Search products" style={{ width: 200 }} maxLength={80} />
          <select value={sort} onChange={(e) => update({ sort: e.target.value === "default" ? "" : e.target.value })} aria-label="Sort" style={{ width: 170 }}>
            <option value="default">Featured first</option>
            <option value="newest">Newest</option>
            <option value="price-asc">Price, low to high</option>
            <option value="price-desc">Price, high to low</option>
            <option value="name">Name</option>
          </select>
        </form>
      </div>
      <Alert error={state.error} />
      {state.loading ? (
        <Spinner />
      ) : state.items.length === 0 ? (
        <p className="muted">{q ? `Nothing matches "${q}".` : "Nothing here yet. Check back soon."}</p>
      ) : (
        <div className="product-grid">{state.items.map((p) => <ProductCard key={p.id} product={p} />)}</div>
      )}
      {pages > 1 && (
        <div className="row" style={{ justifyContent: "center", marginTop: 28 }}>
          <button type="button" className="btn ghost small" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>Previous</button>
          <span className="muted small">Page {page} of {pages}</span>
          <button type="button" className="btn ghost small" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>Next</button>
        </div>
      )}
    </div>
  );
}
