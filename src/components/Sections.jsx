import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, qs } from "../lib/api.js";
import { useSite } from "../lib/site.jsx";
import RichText from "./RichText.jsx";
import { ProductCard } from "./ui.jsx";

/**
 * The homepage, drawn from the section list the admin builds on the
 * Homepage tab. Each section type has one renderer here; a type this file
 * does not know is skipped rather than breaking the page.
 */

function CtaLink({ href, label, className = "btn" }) {
  if (!href || !label) return null;
  return href.startsWith("/") ? (
    <Link to={href} className={className}>{label}</Link>
  ) : (
    <a href={href} className={className} target="_blank" rel="noopener noreferrer">{label}</a>
  );
}

function Hero({ props }) {
  return (
    <section className={`hero align-${props.align}`}>
      <div className="wrap inner">
        <div>
          {props.heading && <h1>{props.heading}</h1>}
          {props.subheading && <p style={{ whiteSpace: "pre-line" }}>{props.subheading}</p>}
          <div style={{ marginTop: 20 }}>
            <CtaLink href={props.ctaHref} label={props.ctaLabel} />
          </div>
        </div>
        {props.imageUrl && <img src={props.imageUrl} alt="" />}
      </div>
    </section>
  );
}

function Banner({ props }) {
  const style = {
    minHeight: props.height,
    backgroundImage: props.imageUrl ? `url("${encodeURI(props.imageUrl)}")` : undefined,
    backgroundColor: props.background || undefined,
  };
  const inner = (
    <div className="caption">
      {props.heading && <h2>{props.heading}</h2>}
      {props.text && <p style={{ margin: "6px 0 0" }}>{props.text}</p>}
    </div>
  );
  return (
    <section className="section">
      <div className="wrap">
        {props.href ? (
          props.href.startsWith("/") ? (
            <Link to={props.href} className="banner" style={style}>{inner}</Link>
          ) : (
            <a href={props.href} className="banner" style={style} target="_blank" rel="noopener noreferrer">{inner}</a>
          )
        ) : (
          <div className="banner" style={style}>{inner}</div>
        )}
      </div>
    </section>
  );
}

function Products({ props }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    let live = true;
    const query = { limit: props.limit, source: props.source === "category" ? undefined : props.source, category: props.source === "category" ? props.category : undefined };
    api
      .get(`/products${qs(query)}`)
      .then((data) => live && setItems(data.items))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, [props.limit, props.source, props.category]);
  if (items && items.length === 0) return null;
  return (
    <section className="section">
      <div className="wrap">
        <div className="row between" style={{ marginBottom: 16 }}>
          {props.heading && <h2 style={{ margin: 0 }}>{props.heading}</h2>}
          <Link to={props.source === "category" && props.category ? `/shop/${props.category}` : "/shop"}>See everything</Link>
        </div>
        <div className="product-grid" style={{ "--cols": props.columns }}>
          {(items ?? []).map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      </div>
    </section>
  );
}

function Categories({ props }) {
  const { settings } = useSite();
  const categories = settings.navigation.categories.filter((c) => c.visible);
  if (categories.length === 0) return null;
  return (
    <section className="section">
      <div className="wrap">
        {props.heading && <h2>{props.heading}</h2>}
        <div className="category-tiles">
          {categories.map((c) => <Link key={c.slug} to={`/shop/${c.slug}`}>{c.label} →</Link>)}
        </div>
      </div>
    </section>
  );
}

function TextBlock({ props }) {
  return (
    <section className="section">
      <div className="wrap" style={{ textAlign: props.align, maxWidth: 820 }}>
        {props.heading && <h2>{props.heading}</h2>}
        <RichText text={props.body} format={props.format} />
      </div>
    </section>
  );
}

function Donate({ props }) {
  const { settings } = useSite();
  if (!settings.donations.enabled) return null;
  return (
    <section className="section">
      <div className="wrap">
        <div className="card row between" style={{ background: "var(--c-primary-soft)" }}>
          <div>
            {props.heading && <h2 style={{ marginBottom: 4 }}>{props.heading}</h2>}
            {props.text && <p className="muted" style={{ margin: 0 }}>{props.text}</p>}
          </div>
          <Link to="/donate" className="btn">{props.ctaLabel || "Donate"}</Link>
        </div>
      </div>
    </section>
  );
}

const RENDERERS = { hero: Hero, banner: Banner, products: Products, categories: Categories, text: TextBlock, donate: Donate };

export default function Sections({ sections }) {
  return sections
    .filter((s) => s.visible)
    .map((section) => {
      const Renderer = RENDERERS[section.type];
      return Renderer ? <Renderer key={section.id} props={section.props} /> : null;
    });
}
