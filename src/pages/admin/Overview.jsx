import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ORDER_STATUS_LABELS } from "../../../shared/constants.js";
import { formatMoney } from "../../../shared/money.js";
import { api } from "../../lib/api.js";
import { Alert, STATUS_TONE, Spinner, formatDate } from "../../components/ui.jsx";
import { Panel, useAdmin, adminHref } from "./shared.jsx";

/** Sales at a glance, and the checklist of what the shop still needs. */
export default function Overview() {
  const { settings } = useAdmin();
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setData(null);
    api.get(adminHref(`/overview?days=${days}`)).then((d) => setData(d.overview)).catch(setError);
  }, [days]);

  const money = (minor) => formatMoney(minor, data?.currency ?? settings.store.currency);

  return (
    <Panel title="Overview" intro="Money in, orders to deal with, and what is left to set up.">
      <SetupChecklist productCount={data?.counts.products} />
      <div className="row between">
        <h3 style={{ margin: 0 }}>Sales</h3>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: 160 }} aria-label="Range">
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
          <option value={365}>Last 12 months</option>
        </select>
      </div>
      <Alert error={error} />
      {!data ? (
        <Spinner />
      ) : (
        <>
          {data.environment === "sandbox" && <div className="alert">PayPal is in sandbox, so these are test orders. They are kept apart from live ones and never go in the books.</div>}
          <div className="stat-tiles">
            <Tile label="Taken" value={money(data.totals.gross)} />
            <Tile label="Refunded" value={money(data.totals.refunds)} />
            <Tile label="PayPal fees" value={money(data.totals.fees)} />
            <Tile label="Kept" value={money(data.totals.net)} />
            <Tile label="Orders" value={data.totals.orders} />
            <Tile label="Donations" value={data.totals.donations} />
          </div>
          <div className="card chart">
            <BarChart series={data.series} format={money} />
          </div>
          <div className="grid-2">
            <div className="card">
              <h3>To do</h3>
              <p style={{ margin: 0 }}><Link to={adminHref("/orders")}>{data.queues.toShip} order{data.queues.toShip === 1 ? "" : "s"} to ship</Link></p>
              <p style={{ margin: 0 }}><Link to={adminHref("/refunds")}>{data.queues.openRefunds} refund request{data.queues.openRefunds === 1 ? "" : "s"} waiting</Link></p>
              <p className="muted small">{data.counts.products} products on sale, {data.counts.accounts} customer accounts.</p>
            </div>
            <div className="card">
              <h3>Best sellers</h3>
              {data.topProducts.length === 0 ? <p className="muted">Nothing sold in this range yet.</p> : (
                <table className="table">
                  <tbody>
                    {data.topProducts.map((p) => (
                      <tr key={p.productId ?? p.name}><td>{p.name}</td><td className="num">{p.units}×</td><td className="num">{money(p.revenue)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
          <div className="card table-scroll">
            <h3>Latest orders</h3>
            <table className="table">
              <tbody>
                {data.recent.map((o) => (
                  <tr key={o.number}>
                    <td><Link to={adminHref(`/orders?open=${o.number}`)}>{o.number}</Link></td>
                    <td>{o.kind === "donation" ? "Donation" : o.buyer}</td>
                    <td>{formatDate(o.createdAt, true)}</td>
                    <td><span className={`badge ${STATUS_TONE[o.status] ?? ""}`}>{ORDER_STATUS_LABELS[o.status]}</span></td>
                    <td className="num">{formatMoney(o.total, o.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}

function Tile({ label, value }) {
  return (
    <div className="card">
      <div className="muted small">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}

/** A plain SVG bar chart: sales stacked with donations, one bar a day. */
function BarChart({ series, format }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...series.map((d) => d.sales + d.donations));
  const width = 100 / Math.max(1, series.length);
  const point = hover !== null ? series[hover] : null;
  return (
    <div>
      <div className="row between small" style={{ minHeight: 24 }}>
        <span className="muted">{point ? point.day : `${series[0]?.day ?? ""} to ${series.at(-1)?.day ?? ""}`}</span>
        {point && <span>Sales {format(point.sales)}, donations {format(point.donations)}, {point.orders} orders</span>}
      </div>
      <svg viewBox="0 0 100 50" preserveAspectRatio="none" role="img" aria-label="Sales per day">
        {series.map((d, i) => {
          const salesH = (d.sales / max) * 48;
          const donationH = (d.donations / max) * 48;
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={i * width} y={0} width={width} height={50} fill="transparent" />
              <rect x={i * width + width * 0.15} y={50 - salesH} width={width * 0.7} height={salesH} fill="var(--c-primary)" opacity={hover === i ? 1 : 0.85} />
              <rect x={i * width + width * 0.15} y={50 - salesH - donationH} width={width * 0.7} height={donationH} fill="var(--c-accent)" />
            </g>
          );
        })}
      </svg>
      <div className="row small muted">
        <span><span style={{ display: "inline-block", width: 10, height: 10, background: "var(--c-primary)" }} /> Sales</span>
        <span><span style={{ display: "inline-block", width: 10, height: 10, background: "var(--c-accent)" }} /> Donations</span>
      </div>
    </div>
  );
}

function SetupChecklist({ productCount }) {
  const { settings, admin } = useAdmin();
  const items = [
    { done: admin.totpEnabled, label: "Turn on the authenticator code for your admin account", to: "security" },
    { done: settings.store.name !== "My Store", label: "Name the store and pick its currency", to: "appearance" },
    { done: settings.uploadthing.token.saved && settings.uploadthing.token.readable, label: "Connect UploadThing for photos and downloads", to: "storage" },
    { done: settings.paypal.clientSecret.saved && settings.paypal.clientSecret.readable && settings.paypal.clientId !== "", label: "Add your PayPal app's client id and secret", to: "payments" },
    { done: Boolean(settings.paypal.webhookId), label: "Register the PayPal webhook, so refunds made in PayPal show up here", to: "payments" },
    { done: (productCount ?? 0) > 0, label: "Add your first product", to: "products" },
    { done: settings.paypal.enabled, label: "Switch payments on", to: "payments" },
  ];
  const left = items.filter((i) => !i.done);
  if (left.length === 0) return null;
  return (
    <div className="card" data-tour="setup-checklist">
      <h3>Setup checklist <span className="muted small">{items.length - left.length} of {items.length} done</span></h3>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {items.map((item) => (
          <li key={item.label} style={{ opacity: item.done ? 0.55 : 1 }}>
            {item.done ? <s>{item.label}</s> : <Link to={adminHref(`/${item.to}`)}>{item.label}</Link>}
          </li>
        ))}
      </ul>
    </div>
  );
}
