import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api, setAdminGateway } from "../../lib/api.js";
import { useSite } from "../../lib/site.jsx";
import Tour from "../../components/Tour.jsx";
import { Alert, Field, Spinner } from "../../components/ui.jsx";
import { AdminDataProvider, adminHref, setAdminBase } from "./shared.jsx";
import Overview from "./Overview.jsx";
import Orders from "./Orders.jsx";
import Products from "./Products.jsx";
import Homepage from "./Homepage.jsx";
import Appearance from "./Appearance.jsx";
import Navigation from "./Navigation.jsx";
import Notice from "./Notice.jsx";
import Donations from "./Donations.jsx";
import Refunds from "./Refunds.jsx";
import Payments from "./Payments.jsx";
import Storage from "./Storage.jsx";
import Invoicing from "./Invoicing.jsx";
import Ledger from "./Ledger.jsx";
import Security from "./Security.jsx";

/**
 * The back office, mounted at the admin gateway (ADMIN_PATH, "/admin" unless
 * changed). main.jsx only renders this once the server has confirmed the
 * address is the gateway, and passes it in as `base`.
 *
 * Sign in, the forced password change, then the dashboard. There is no sign
 * up: accounts come from `npm run admin`.
 */

const TABS = [
  { group: "Shop" },
  { id: "overview", label: "Overview", Component: Overview },
  { id: "orders", label: "Orders", Component: Orders },
  { id: "products", label: "Products", Component: Products },
  { id: "refunds", label: "Refunds", Component: Refunds },
  { group: "Storefront" },
  { id: "homepage", label: "Homepage", Component: Homepage },
  { id: "appearance", label: "Store and theme", Component: Appearance },
  { id: "navigation", label: "Navigation and maintenance", Component: Navigation },
  { id: "notice", label: "Sale or notice popup", Component: Notice },
  { id: "donations", label: "Donations", Component: Donations },
  { group: "Money" },
  { id: "payments", label: "PayPal", Component: Payments },
  { id: "invoicing", label: "Invoicing and BIR", Component: Invoicing },
  { id: "ledger", label: "Ledger", Component: Ledger },
  { group: "System" },
  { id: "storage", label: "File storage", Component: Storage },
  { id: "security", label: "Security", Component: Security },
];

/** The first time walkthrough. Each step opens the tab it talks about. */
const ADMIN_TOUR = [
  { tab: "overview", title: "Welcome to the back office", body: "This is a two minute tour of where everything lives. You can replay it from the Security tab." },
  { tab: "overview", target: "setup-checklist", title: "Start here", body: "The setup checklist tracks what the shop still needs before it can take money. Each line links to the tab that fixes it." },
  { tab: "payments", target: "tab-payments", title: "PayPal", body: "Paste your PayPal app's client id and secret here. Start in sandbox, run a test order, then switch to live. The secret is stored encrypted and never shown again." },
  { tab: "storage", target: "tab-storage", title: "File storage", body: "Your UploadThing token goes here. It is needed for product photos, banners and software downloads." },
  { tab: "products", target: "tab-products", title: "Products", body: "Add physical items or software. Software gets versions, each with its own file and changelog. Prices are in the store currency." },
  { tab: "homepage", target: "tab-homepage", title: "Homepage", body: "Build the front page from sections: heroes, banners, product grids, text. Drag them into order with the arrows and set a background." },
  { tab: "navigation", target: "tab-navigation", title: "Sections and maintenance", body: "The nav bar's sections are set here, and so are the switches that close the homepage, shop or checkout while you work on them." },
  { tab: "refunds", target: "tab-refunds", title: "Refunds", body: "Choose no refunds, partial or full, and the window. Buyers ask from their account; you approve or decline here." },
  { tab: "invoicing", target: "tab-invoicing", title: "Invoicing and the BIR", body: "Switch on numbered sales invoices and fill in your registration. The books (sales book, journal, ledger and the quarterly tax worksheet) are on this tab too." },
  { tab: "security", target: "tab-security", title: "Lock it down", body: "Turn on the authenticator code for your account. The audit log of every change and sign in is here as well." },
];

export default function AdminApp({ base }) {
  // Set during render, before any child fetches or links, so every admin call and link uses the gateway.
  setAdminBase(base);
  setAdminGateway(base);
  const [admin, setAdmin] = useState(undefined);
  useEffect(() => {
    document.title = "Admin";
    // Keep the back office out of search results whatever path it lives at.
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  useEffect(() => {
    api.get("/admin/session").then((d) => setAdmin(d.admin)).catch(() => setAdmin(null));
  }, []);

  if (admin === undefined) return <div className="wrap page"><Spinner /></div>;
  if (!admin) return <Login onDone={setAdmin} />;
  if (admin.mustChangePassword) return <ChangePassword admin={admin} onDone={setAdmin} />;
  return (
    <AdminDataProvider admin={admin}>
      <Shell admin={admin} setAdmin={setAdmin} />
    </AdminDataProvider>
  );
}

function Login({ onDone }) {
  const { setup } = useSite();
  const [needCode, setNeedCode] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const data = await api.post("/admin/login", { username: form.get("username"), password: form.get("password"), code: form.get("code") || undefined });
      onDone(data.admin);
    } catch (err) {
      if (err.code === "code_required") setNeedCode(true);
      else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wrap page" style={{ maxWidth: 420 }}>
      <h1>Admin sign in</h1>
      {setup && !setup.hasAdmin && (
        <div className="alert" style={{ marginBottom: 14 }}>
          There is no admin account yet. On the machine that has the database connection, run
          <pre style={{ margin: "8px 0 0" }}>npm run admin -- create</pre>
          and sign in with what it prints.
        </div>
      )}
      <form className="card stack" onSubmit={submit} autoComplete="on">
        <Alert error={error} />
        <Field label="Username"><input name="username" autoComplete="username" required maxLength={32} /></Field>
        <Field label="Password"><input name="password" type="password" autoComplete="current-password" required maxLength={200} /></Field>
        {needCode && (
          <Field label="Authenticator code" hint="Six digits from your authenticator app.">
            <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus />
          </Field>
        )}
        <button className="btn" disabled={busy}>{busy ? "Checking…" : "Sign in"}</button>
      </form>
      <p className="muted small" style={{ marginTop: 14 }}><Link to="/">Back to the shop</Link></p>
    </div>
  );
}

function ChangePassword({ admin, onDone }) {
  const [error, setError] = useState(null);
  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("newPassword") !== form.get("confirm")) return setError(new Error("The new passwords are not the same."));
    try {
      const data = await api.post("/admin/password", { currentPassword: form.get("currentPassword"), newPassword: form.get("newPassword") });
      onDone(data.admin);
    } catch (err) {
      setError(err);
    }
  };
  return (
    <div className="wrap page" style={{ maxWidth: 460 }}>
      <h1>Set your password</h1>
      <p className="muted">You signed in as <strong>{admin.username}</strong> with a temporary password. Pick a real one to open the dashboard. At least 14 characters; a short sentence is easier to remember than a jumble.</p>
      <form className="card stack" onSubmit={submit}>
        <Alert error={error} />
        <Field label="Temporary password"><input name="currentPassword" type="password" autoComplete="current-password" required /></Field>
        <Field label="New password"><input name="newPassword" type="password" autoComplete="new-password" minLength={14} required /></Field>
        <Field label="New password again"><input name="confirm" type="password" autoComplete="new-password" minLength={14} required /></Field>
        <button className="btn">Save and continue</button>
      </form>
    </div>
  );
}

function Shell({ admin, setAdmin }) {
  const location = useLocation();
  const navigate = useNavigate();
  const tab = location.pathname.slice(adminHref().length).split("/")[1] || "overview";
  const site = useSite();
  const [tourOpen, setTourOpen] = useState(!admin.onboarded);
  const current = TABS.find((t) => t.id === tab) ?? TABS[1];
  const { Component } = current;

  const finishTour = () => {
    setTourOpen(false);
    if (!admin.onboarded) {
      api.post("/admin/onboarding", { done: true }).catch(() => {});
      setAdmin({ ...admin, onboarded: true });
    }
  };

  const signOut = async () => {
    await api.post("/admin/logout").catch(() => {});
    site.refresh();
    setAdmin(null);
  };

  return (
    <div className="wrap page">
      <div className="row between" style={{ marginBottom: 20 }}>
        <div className="row">
          <h1 style={{ margin: 0 }}>Back office</h1>
          <Link to="/" className="small">View the shop</Link>
        </div>
        <div className="row">
          <span className="muted small">{admin.username}</span>
          <button type="button" className="btn ghost small" onClick={signOut}>Sign out</button>
        </div>
      </div>
      <div className="side-layout">
        <nav className="side-nav" aria-label="Admin">
          {TABS.map((t) =>
            t.group ? (
              <div key={t.group} className="group">{t.group}</div>
            ) : (
              <button type="button" key={t.id} data-tour={`tab-${t.id}`} className={t.id === current.id ? "active" : ""} onClick={() => navigate(adminHref(`/${t.id}`))}>
                {t.label}
              </button>
            ),
          )}
        </nav>
        <section key={current.id}>
          <Component onReplayTour={() => setTourOpen(true)} />
        </section>
      </div>
      <Tour steps={ADMIN_TOUR} open={tourOpen} onDone={finishTour} onStep={(step) => step.tab && navigate(adminHref(`/${step.tab}`))} />
    </div>
  );
}
