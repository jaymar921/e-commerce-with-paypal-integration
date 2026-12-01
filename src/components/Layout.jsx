import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useSite } from "../lib/site.jsx";
import { useCart } from "../lib/cart.js";
import { api } from "../lib/api.js";
import RichText from "./RichText.jsx";
import Tour from "./Tour.jsx";

const TOUR_KEY = "store.tour.done.v1";
const NOTICE_KEY = "store.notice.closed";

/** The steps a first time visitor is walked through. */
function shopperSteps(settings, account) {
  const steps = [
    {
      title: `Welcome to ${settings.store.name}`,
      body: "A quick look around before you start. It takes four clicks and you can skip it any time.",
    },
    { target: "nav-sections", title: "Sections", body: "Everything for sale is filed under one of these. Pick one to see what is in it." },
    { target: "nav-cart", title: "Your cart", body: "Things you add wait here. You can change quantities or take them out before paying." },
    {
      target: "nav-account",
      title: account ? "Your account" : "Sign in or sign up",
      body: "Your account keeps your delivery address, your orders and invoices, and the download links for any software you buy.",
    },
  ];
  if (settings.navigation.showDonate && settings.donations.enabled) {
    steps.push({ target: "nav-donate", title: "Donations", body: "If you want to support the shop without buying anything, this is the place." });
  }
  steps.push({ title: "That is it", body: "Payments go through PayPal, so your card details never touch this site. Enjoy." });
  return steps;
}

/** `children` stands in for the route outlet when the layout wraps a page directly (the not found page). */
export default function Layout({ gate, children }) {
  const site = useSite();
  const { settings, viewer, account } = site;
  const location = useLocation();
  const lines = useCart();
  const [menuOpen, setMenuOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);

  useEffect(() => setMenuOpen(false), [location.pathname]);

  // The walkthrough runs once, on a visitor's first page view.
  useEffect(() => {
    if (!settings) return;
    const done = localStorage.getItem(TOUR_KEY) === "1" || account?.tourDone;
    if (!done) {
      const timer = setTimeout(() => setTourOpen(true), 600);
      return () => clearTimeout(timer);
    }
  }, [settings, account?.tourDone]);

  // The admin's sale or notice popup, once per revision.
  const notice = settings?.notice;
  useEffect(() => {
    if (!notice?.enabled || tourOpen) return setNoticeOpen(false);
    if (notice.where === "home" && location.pathname !== "/") return setNoticeOpen(false);
    setNoticeOpen(localStorage.getItem(NOTICE_KEY) !== String(notice.revision));
  }, [notice, location.pathname, tourOpen]);

  if (!settings) return null;

  const finishTour = () => {
    setTourOpen(false);
    localStorage.setItem(TOUR_KEY, "1");
    if (account && !account.tourDone) api.put("/account/profile", { tourDone: true }).catch(() => {});
  };
  const closeNotice = () => {
    localStorage.setItem(NOTICE_KEY, String(notice.revision));
    setNoticeOpen(false);
  };

  const closed = gate && settings.visibility[gate] === false;
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const categories = settings.navigation.categories.filter((c) => c.visible);
  const showDonate = settings.navigation.showDonate && settings.donations.enabled;

  return (
    <>
      {viewer.isAdmin && (
        <div className="admin-strip no-print">
          <div className="wrap row between">
            <span>
              Signed in as admin.{closed ? " Visitors see the maintenance page here; you see the real one." : ""}
            </span>
            {viewer.adminPath && <Link to={viewer.adminPath}>Open the back office</Link>}
          </div>
        </div>
      )}
      <header className="site-header">
        <div className="wrap bar">
          <Link to="/" className="brand">
            {settings.store.logoUrl ? <img src={settings.store.logoUrl} alt="" /> : null}
            <span>{settings.store.name}</span>
          </Link>
          <nav className={`nav-links ${menuOpen ? "open" : ""}`} aria-label="Sections" data-tour="nav-sections">
            <NavLink to="/shop" end>All</NavLink>
            {categories.map((c) => (
              <NavLink key={c.slug} to={`/shop/${c.slug}`}>{c.label}</NavLink>
            ))}
            {settings.navigation.links.map((l) =>
              l.href.startsWith("/") ? (
                <NavLink key={l.href + l.label} to={l.href}>{l.label}</NavLink>
              ) : (
                <a key={l.href + l.label} href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a>
              ),
            )}
            {showDonate && <NavLink to="/donate" data-tour="nav-donate">Donate</NavLink>}
          </nav>
          <div className="nav-actions">
            <Link to="/cart" className="btn ghost small" data-tour="nav-cart" aria-label={`Cart, ${count} items`}>
              Cart {count > 0 && <span className="cart-count">{count}</span>}
            </Link>
            <Link to={account ? "/account" : "/signin"} className="btn small" data-tour="nav-account">
              {account ? "Account" : "Sign in"}
            </Link>
            <button type="button" className="btn ghost small menu-toggle" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
              Menu
            </button>
          </div>
        </div>
      </header>

      <main>{closed && !viewer.isAdmin ? <Maintenance settings={settings} /> : children ?? <Outlet />}</main>

      <footer className="site-footer">
        <div className="wrap row between">
          <div>
            <strong>{settings.store.name}</strong>
            {settings.store.footerNote && <div style={{ whiteSpace: "pre-line" }}>{settings.store.footerNote}</div>}
          </div>
          <div className="row">
            <Link to="/refund-policy">Refund policy</Link>
            {settings.store.contactEmail && <a href={`mailto:${settings.store.contactEmail}`}>Contact</a>}
            <button type="button" className="btn link" onClick={() => setTourOpen(true)}>Show me around</button>
          </div>
        </div>
      </footer>

      {noticeOpen && (
        <div className="modal-backdrop" onClick={closeNotice}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="notice-title" onClick={(e) => e.stopPropagation()}>
            {notice.title && <h2 id="notice-title">{notice.title}</h2>}
            <RichText text={notice.body} format={notice.format} />
            <div className="row" style={{ marginTop: 18, justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost" onClick={closeNotice}>Close</button>
              {notice.ctaLabel && notice.ctaHref && (
                notice.ctaHref.startsWith("/") ? (
                  <Link to={notice.ctaHref} className="btn" onClick={closeNotice}>{notice.ctaLabel}</Link>
                ) : (
                  <a href={notice.ctaHref} className="btn" target="_blank" rel="noopener noreferrer" onClick={closeNotice}>{notice.ctaLabel}</a>
                )
              )}
            </div>
          </div>
        </div>
      )}

      <Tour steps={shopperSteps(settings, account)} open={tourOpen} onDone={finishTour} />
    </>
  );
}

export function Maintenance({ settings }) {
  return (
    <div className="wrap page center" style={{ padding: "100px 20px" }}>
      <h1>{settings.visibility.maintenanceTitle}</h1>
      <p className="muted" style={{ whiteSpace: "pre-line", maxWidth: 520, margin: "0 auto" }}>{settings.visibility.maintenanceMessage}</p>
    </div>
  );
}
