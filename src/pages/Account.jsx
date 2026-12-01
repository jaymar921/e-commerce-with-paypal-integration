import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ORDER_STATUS_LABELS } from "../../shared/constants.js";
import { api } from "../lib/api.js";
import { useSite } from "../lib/site.jsx";
import AddressForm from "../components/AddressForm.jsx";
import RichText from "../components/RichText.jsx";
import { Alert, Field, Money, STATUS_TONE, Spinner, formatBytes, formatDate } from "../components/ui.jsx";

const TABS = [
  { id: "orders", label: "Orders" },
  { id: "downloads", label: "Downloads" },
  { id: "details", label: "Details and address" },
  { id: "security", label: "Password" },
];

/** The shopper's own area: orders and invoices, downloads, address, password. */
export default function Account() {
  const { account, setAccount } = useSite();
  const { tab = "orders" } = useParams();
  const navigate = useNavigate();

  if (account === null) return <Navigate to="/signin?next=/account" replace />;
  if (!account) return <div className="wrap page"><Spinner /></div>;

  const signOut = async () => {
    await api.post("/account/signout").catch(() => {});
    setAccount(null);
    navigate("/");
  };

  return (
    <div className="wrap page">
      <div className="row between" style={{ marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0 }}>Hi, {account.name}</h1>
          <span className="muted small">{account.email}</span>
        </div>
        <button type="button" className="btn ghost small" onClick={signOut}>Sign out</button>
      </div>
      <div className="side-layout">
        <nav className="side-nav" aria-label="Account">
          {TABS.map((t) => (
            <button type="button" key={t.id} className={t.id === tab ? "active" : ""} onClick={() => navigate(`/account/${t.id}`)}>{t.label}</button>
          ))}
        </nav>
        <section>
          {tab === "orders" && <Orders />}
          {tab === "downloads" && <Downloads />}
          {tab === "details" && <Details />}
          {tab === "security" && <Security />}
        </section>
      </div>
    </div>
  );
}

function Orders() {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api.get("/account/orders").then((d) => setOrders(d.orders)).catch(setError);
  }, []);
  if (error) return <Alert error={error} />;
  if (!orders) return <Spinner />;
  if (orders.length === 0) return <p className="muted">No orders yet. <Link to="/shop">Have a look around.</Link></p>;
  return (
    <div className="card table-scroll">
      <table className="table">
        <thead><tr><th>Order</th><th>Date</th><th>Items</th><th>Status</th><th className="num">Total</th></tr></thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.number}>
              <td><Link to={`/account/orders/${o.number}`}>{o.number}</Link></td>
              <td>{formatDate(o.createdAt)}</td>
              <td>{o.items.map((i) => i.name).join(", ")}</td>
              <td><span className={`badge ${STATUS_TONE[o.status] ?? ""}`}>{ORDER_STATUS_LABELS[o.status]}</span></td>
              <td className="num"><Money amount={o.total} currency={o.currency} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Downloads() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    api.get("/account/downloads").then((d) => setItems(d.downloads)).catch(setError);
  }, []);

  const download = async (productId, version) => {
    setBusy(`${productId}:${version}`);
    setError(null);
    try {
      const data = await api.post(`/account/downloads/${productId}`, { version });
      // The link is short lived and only for this click; it is not shown or stored.
      window.location.assign(data.url);
    } catch (err) {
      setError(err);
    } finally {
      setBusy("");
    }
  };

  if (!items) return error ? <Alert error={error} /> : <Spinner />;
  if (items.length === 0) return <p className="muted">Software you buy shows up here, ready to download.</p>;
  return (
    <div className="stack">
      <Alert error={error} />
      {items.map((item) => {
        const current = item.versions.find((v) => v.version === item.currentVersion) ?? item.versions[0];
        return (
          <div key={item.productId} className="card stack">
            <div className="row between">
              <div>
                <h3 style={{ margin: 0 }}><Link to={`/p/${item.slug}`}>{item.name}</Link></h3>
                {current && <span className="muted small">Version {current.version}, {formatDate(current.releasedAt)}{current.size ? `, ${formatBytes(current.size)}` : ""}</span>}
              </div>
              {current && (
                <button type="button" className="btn" disabled={busy !== ""} onClick={() => download(item.productId, current.version)}>
                  {busy === `${item.productId}:${current.version}` ? "Preparing…" : "Download"}
                </button>
              )}
            </div>
            {current && (
              <details>
                <summary>What changed in {current.version}</summary>
                <RichText text={current.changelog} format={current.changelogFormat} />
              </details>
            )}
            {item.versions.length > 1 && (
              <details>
                <summary>Older versions</summary>
                <ul>
                  {item.versions.filter((v) => v !== current).map((v) => (
                    <li key={v.version}>
                      {v.version} <span className="muted small">{formatDate(v.releasedAt)}</span>{" "}
                      <button type="button" className="btn link small" disabled={busy !== ""} onClick={() => download(item.productId, v.version)}>Download</button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Details() {
  const { account, setAccount } = useSite();
  const [name, setName] = useState(account.name);
  const [address, setAddress] = useState(account.address);
  const [status, setStatus] = useState({ error: null, ok: null });

  const save = async (event) => {
    event.preventDefault();
    try {
      const data = await api.put("/account/profile", { name, address });
      setAccount(data.account);
      setStatus({ error: null, ok: "Saved." });
    } catch (error) {
      setStatus({ error, ok: null });
    }
  };

  return (
    <form className="card stack" onSubmit={save}>
      <Field label="Your name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></Field>
      <h3 style={{ marginTop: 20 }}>Delivery address</h3>
      <p className="muted small" style={{ marginTop: 0 }}>Filled in for you at checkout when you buy something that ships.</p>
      <AddressForm value={address} onChange={setAddress} />
      <Alert error={status.error} ok={status.ok} />
      <div><button className="btn">Save</button></div>
    </form>
  );
}

function Security() {
  const [status, setStatus] = useState({ error: null, ok: null });
  const submit = async (event) => {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    if (form.get("newPassword") !== form.get("confirm")) return setStatus({ error: new Error("The new passwords are not the same."), ok: null });
    try {
      await api.post("/account/password", { currentPassword: form.get("currentPassword"), newPassword: form.get("newPassword") });
      element.reset();
      setStatus({ error: null, ok: "Password changed. Any other devices signed in to this account have been signed out." });
    } catch (error) {
      setStatus({ error, ok: null });
    }
  };
  return (
    <form className="card stack" onSubmit={submit} style={{ maxWidth: 460 }}>
      <Field label="Current password"><input name="currentPassword" type="password" autoComplete="current-password" required /></Field>
      <Field label="New password" hint="At least 10 characters."><input name="newPassword" type="password" autoComplete="new-password" minLength={10} required /></Field>
      <Field label="New password again"><input name="confirm" type="password" autoComplete="new-password" minLength={10} required /></Field>
      <Alert error={status.error} ok={status.ok} />
      <div><button className="btn">Change password</button></div>
    </form>
  );
}
