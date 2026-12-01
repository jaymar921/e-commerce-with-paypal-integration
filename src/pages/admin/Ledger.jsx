import { useEffect, useState } from "react";
import { LEDGER_ACCOUNT_LIST } from "../../../shared/constants.js";
import { formatMoney } from "../../../shared/money.js";
import { api } from "../../lib/api.js";
import { Alert, Field, Spinner, formatDate } from "../../components/ui.jsx";
import { MoneyInput, Panel, useAdmin } from "./shared.jsx";

/**
 * The ledger: what the shop posted on its own (sales, refunds, donations)
 * and what you add by hand (expenses, capital, stock bought in). Nothing is
 * ever edited or deleted; a wrong entry is voided, which posts its reverse.
 */
export default function Ledger() {
  const { settings } = useAdmin();
  const currency = settings.store.currency;
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(false);

  const load = () => api.get("/admin/ledger").then((d) => setEntries(d.entries)).catch(setError);
  useEffect(() => {
    load();
  }, []);

  const voidOne = async (entry) => {
    const reason = window.prompt(`Void "${entry.memo}"? This posts the exact reverse. Why?`);
    if (!reason) return;
    try {
      await api.post(`/admin/ledger/${entry._id}/void`, { reason });
      load();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Panel title="Ledger" intro="Double entry, in the store currency. Sales, refunds, PayPal fees and donations are posted for you when they happen. Add everything else here.">
      {adding ? <EntryForm currency={currency} onDone={() => { setAdding(false); load(); }} /> : <div><button type="button" className="btn" onClick={() => setAdding(true)}>Add an entry</button></div>}
      <Alert error={error} />
      {!entries ? <Spinner /> : entries.length === 0 ? <p className="muted">Nothing in the books yet. Your first live sale will appear here on its own.</p> : (
        <div className="card table-scroll">
          <table className="table">
            <thead><tr><th>Date</th><th>Memo</th><th>Account</th><th className="num">Debit</th><th className="num">Credit</th><th /></tr></thead>
            <tbody>
              {entries.map((e) =>
                e.lines.map((l, i) => (
                  <tr key={`${e._id}-${i}`} style={{ opacity: e.voidedBy ? 0.5 : 1, borderTop: i === 0 ? "2px solid var(--c-border)" : undefined }}>
                    <td>{i === 0 && formatDate(e.date)}</td>
                    <td>{i === 0 && <>{e.memo}<div className="muted small">{e.source?.type}{e.createdBy ? `, by ${e.createdBy}` : ""}{e.voidedBy ? ", voided" : ""}</div></>}</td>
                    <td style={{ paddingLeft: l.credit ? 28 : 10 }}>{l.account}</td>
                    <td className="num">{l.debit ? formatMoney(l.debit, e.currency) : ""}</td>
                    <td className="num">{l.credit ? formatMoney(l.credit, e.currency) : ""}</td>
                    <td>{i === 0 && !e.voidedBy && e.source?.type !== "void" && <button type="button" className="btn link small" onClick={() => voidOne(e)}>Void</button>}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

const blankLine = (account) => ({ account, debit: 0, credit: 0 });

function EntryForm({ currency, onDone }) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [memo, setMemo] = useState("");
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState([blankLine("Hosting and domain expense"), blankLine("Cash on hand / bank")]);
  const [error, setError] = useState(null);

  const debit = lines.reduce((s, l) => s + (l.debit || 0), 0);
  const credit = lines.reduce((s, l) => s + (l.credit || 0), 0);
  const balanced = debit === credit && debit > 0;
  const setLine = (i, changes) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...changes } : l)));

  const submit = async (event) => {
    event.preventDefault();
    try {
      await api.post("/admin/ledger", { date, memo, reference, lines });
      onDone();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <h3>New entry</h3>
      <div className="grid-3">
        <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
        <Field label="What it was"><input value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={300} required placeholder="Domain renewal" /></Field>
        <Field label="Reference (optional)"><input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} placeholder="Receipt no." /></Field>
      </div>
      {lines.map((l, i) => (
        <div key={i} className="row">
          <select value={l.account} onChange={(e) => setLine(i, { account: e.target.value })} style={{ flex: 1, minWidth: 200 }}>
            {LEDGER_ACCOUNT_LIST.map((a) => <option key={a}>{a}</option>)}
          </select>
          <MoneyInput value={l.debit || null} currency={currency} placeholder="Debit" style={{ width: 120 }} onChange={(v) => setLine(i, { debit: v ?? 0, credit: v ? 0 : l.credit })} />
          <MoneyInput value={l.credit || null} currency={currency} placeholder="Credit" style={{ width: 120 }} onChange={(v) => setLine(i, { credit: v ?? 0, debit: v ? 0 : l.debit })} />
          {lines.length > 2 && <button type="button" className="btn ghost small" onClick={() => setLines(lines.filter((_, k) => k !== i))}>✕</button>}
        </div>
      ))}
      <div className="row between">
        <button type="button" className="btn ghost small" onClick={() => setLines([...lines, blankLine("Other expense")])} disabled={lines.length >= 20}>Add a line</button>
        <span className={balanced ? "badge ok" : "badge warn"}>Debits {formatMoney(debit, currency)} / credits {formatMoney(credit, currency)}</span>
      </div>
      <Alert error={error} />
      <div className="row">
        <button className="btn" disabled={!balanced}>Post entry</button>
        <button type="button" className="btn ghost" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
