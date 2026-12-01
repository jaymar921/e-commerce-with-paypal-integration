import { useState } from "react";
import { formatMoney } from "../../../shared/money.js";
import { api, qs } from "../../lib/api.js";
import { Alert, Field, Spinner, formatDate } from "../../components/ui.jsx";
import { Panel, SaveBar, useAdmin, useSettingsForm } from "./shared.jsx";

/** E-invoicing on or off, the seller's BIR registration, and the books for a period. */
export default function Invoicing() {
  return (
    <Panel title="Invoicing and BIR" intro="Numbered sales invoices for every live sale, and the books a Philippine seller keeps. If you do not sell in the Philippines, leave invoicing off and use the Ledger tab for your accounts.">
      <ProfileForm />
      <Books />
    </Panel>
  );
}

function ProfileForm() {
  const { invoiceCounter } = useAdmin();
  const { draft, set, submit, status } = useSettingsForm("invoicing");
  const text = (key, label, extra = {}) => (
    <Field label={label} hint={extra.hint}>
      <input value={draft[key]} onChange={(e) => set(key, extra.upper ? e.target.value.toUpperCase() : e.target.value)} maxLength={extra.max ?? 120} placeholder={extra.placeholder} />
    </Field>
  );
  return (
    <form className="card stack" onSubmit={submit}>
      <label className="check">
        <input type="checkbox" checked={draft.enabled} onChange={(e) => set("enabled", e.target.checked)} />
        <span>
          <strong>Issue sales invoices</strong><br />
          <span className="muted small">Each live sale gets the next number in the series, and the buyer can view and print it from their order page. Donations and sandbox tests never use a number.</span>
        </span>
      </label>
      <div className="grid-2">
        {text("registeredName", "Registered name", { hint: "As it appears on your Certificate of Registration (Form 2303)." })}
        {text("tradeName", "Business or trade name")}
      </div>
      <div className="grid-3">
        {text("tin", "TIN", { max: 20, placeholder: "123-456-789" })}
        {text("branchCode", "Branch code", { max: 5, placeholder: "00000" })}
        <Field label="VAT status">
          <select value={draft.vatStatus} onChange={(e) => set("vatStatus", e.target.value)}>
            <option value="non-vat">Non-VAT registered (3% percentage tax)</option>
            <option value="vat">VAT registered (12%)</option>
          </select>
        </Field>
      </div>
      {text("address", "Registered address", { max: 240 })}
      <div className="grid-3">
        {text("invoicePrefix", "Invoice prefix", { max: 8, upper: true, placeholder: "SI" })}
        <Field label="Next serial, at least" hint={`The last number issued so far is ${invoiceCounter || "none"}. Raising this starts a new series; it can never go back.`}>
          <input type="number" min={1} max={99999999} value={draft.firstSerial} onChange={(e) => set("firstSerial", Number(e.target.value))} />
        </Field>
        {text("atpNumber", "Permit / ATP line", { hint: "For example your Authority to Print or CAS permit number, printed at the bottom." })}
      </div>
      <Field label="Footer"><textarea value={draft.footer} onChange={(e) => set("footer", e.target.value)} maxLength={400} rows={2} /></Field>
      <p className="muted small" style={{ margin: 0 }}>Invoices keep the details they were issued with. Changing anything here only affects invoices issued afterwards.</p>
      <SaveBar status={status} />
    </form>
  );
}

const today = () => new Date().toISOString().slice(0, 10);
const quarterStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1)).toISOString().slice(0, 10);
};

/** Turns rows into a CSV file and downloads it, all in the browser. */
function downloadCsv(name, rows) {
  const escape = (value) => {
    let text = value === null || value === undefined ? "" : String(value);
    // A cell starting with = + - @ is a formula to a spreadsheet. Prefixing it stops a buyer's name from running as one.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = rows.map((row) => row.map(escape).join(",")).join("\r\n");
  // The byte order mark tells Excel the file is UTF-8, so names with accents survive.
  const BOM = String.fromCharCode(0xfeff);
  const url = URL.createObjectURL(new Blob([BOM + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const major = (minor, currency) => formatMoney(minor, currency).replace(/[^\d.,-]/g, "");

function Books() {
  const { settings } = useAdmin();
  const currency = settings.store.currency;
  const [range, setRange] = useState({ from: quarterStart(), to: today() });
  const [books, setBooks] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const money = (m) => formatMoney(m, currency);

  const load = async (event) => {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setBooks((await api.get(`/admin/books${qs(range)}`)).books);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const stamp = `${range.from}_to_${range.to}`;

  return (
    <div className="card stack">
      <h3>Books</h3>
      <form className="row" onSubmit={load}>
        <Field label="From"><input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
        <Field label="To"><input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
        <button className="btn" disabled={busy} style={{ alignSelf: "flex-end" }}>{busy ? "Working…" : "Open the books"}</button>
      </form>
      <Alert error={error} />
      {busy && <Spinner />}
      {books && (
        <>
          <section className="stack">
            <div className="row between">
              <h4 style={{ margin: 0 }}>Quarterly tax worksheet (BIR Form {books.taxSummary.form})</h4>
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              {books.taxSummary.vatStatus === "vat"
                ? "Output VAT on net sales. Input VAT from your purchases is not tracked here; subtract it when you file."
                : `${books.taxSummary.rate}% percentage tax on net sales. Check the current rate before filing.`}{" "}
              A worksheet to help fill in the return, not the return itself.
            </p>
            <table className="table">
              <thead><tr><th>Quarter</th><th className="num">Sales</th><th className="num">Returns</th><th className="num">Net</th><th className="num">Tax due</th></tr></thead>
              <tbody>
                {books.taxSummary.quarters.length === 0 ? <tr><td colSpan={5} className="muted">No sales in this range.</td></tr> : books.taxSummary.quarters.map((q) => (
                  <tr key={q.period}><td>{q.period}</td><td className="num">{money(q.sales)}</td><td className="num">{money(q.returns)}</td><td className="num">{money(q.net)}</td><td className="num">{money(q.taxDue)}</td></tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="stack">
            <div className="row between">
              <h4 style={{ margin: 0 }}>Sales book ({books.salesBook.length} invoices)</h4>
              <button type="button" className="btn ghost small" onClick={() => downloadCsv(`sales-book_${stamp}.csv`, [
                ["Invoice", "Date", "Order", "Buyer", "Buyer TIN", "Gross", "VATable sales", "VAT", "Non-VAT sales", "Refunded", "PayPal transaction", "Currency"],
                ...books.salesBook.map((r) => [r.invoiceNumber, formatDate(r.issuedAt), r.orderNumber, r.buyerName, r.buyerTin, major(r.gross, currency), major(r.vatableSales, currency), major(r.vat, currency), major(r.exemptOrNonVat, currency), major(r.refunded, currency), r.captureId, r.currency]),
              ])}>Download CSV</button>
            </div>
            <div className="table-scroll">
              <table className="table">
                <thead><tr><th>Invoice</th><th>Date</th><th>Buyer</th><th className="num">Gross</th><th className="num">VAT</th><th className="num">Refunded</th></tr></thead>
                <tbody>
                  {books.salesBook.map((r) => (
                    <tr key={r.invoiceNumber}><td>{r.invoiceNumber}</td><td>{formatDate(r.issuedAt)}</td><td>{r.buyerName}</td><td className="num">{money(r.gross)}</td><td className="num">{money(r.vat)}</td><td className="num">{r.refunded ? money(r.refunded) : ""}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="stack">
            <div className="row between">
              <h4 style={{ margin: 0 }}>General journal ({books.journal.length} entries)</h4>
              <button type="button" className="btn ghost small" onClick={() => downloadCsv(`journal_${stamp}.csv`, [
                ["Date", "Memo", "Account", "Debit", "Credit", "Entry id"],
                ...books.journal.flatMap((e) => e.lines.map((l) => [formatDate(e.date), e.memo, l.account, l.debit ? major(l.debit, currency) : "", l.credit ? major(l.credit, currency) : "", e._id])),
              ])}>Download CSV</button>
            </div>
          </section>

          <section className="stack">
            <div className="row between">
              <h4 style={{ margin: 0 }}>General ledger and trial balance</h4>
              <button type="button" className="btn ghost small" onClick={() => downloadCsv(`general-ledger_${stamp}.csv`, [
                ["Account", "Opening", "Debits", "Credits", "Closing"],
                ...books.generalLedger.map((a) => [a.account, major(a.opening, currency), major(a.debit, currency), major(a.credit, currency), major(a.closing, currency)]),
              ])}>Download CSV</button>
            </div>
            <div className="table-scroll">
              <table className="table">
                <thead><tr><th>Account</th><th className="num">Opening</th><th className="num">Debits</th><th className="num">Credits</th><th className="num">Closing</th></tr></thead>
                <tbody>
                  {books.generalLedger.map((a) => (
                    <tr key={a.account}><td>{a.account}</td><td className="num">{money(a.opening)}</td><td className="num">{money(a.debit)}</td><td className="num">{money(a.credit)}</td><td className="num">{money(a.closing)}</td></tr>
                  ))}
                  <tr>
                    <th>Trial balance</th><td />
                    <th className="num">{money(books.trialBalance.reduce((s, r) => s + r.debit, 0))}</th>
                    <th className="num">{money(books.trialBalance.reduce((s, r) => s + r.credit, 0))}</th><td />
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
