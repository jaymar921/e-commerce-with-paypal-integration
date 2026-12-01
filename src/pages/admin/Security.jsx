import { useEffect, useState } from "react";
import { api } from "../../lib/api.js";
import { Alert, Field, Spinner, formatDate } from "../../components/ui.jsx";
import { Panel, useAdmin } from "./shared.jsx";

/** The admin's password, the authenticator code, and the audit log. */
export default function Security({ onReplayTour }) {
  return (
    <Panel title="Security" intro="Your sign in, and a record of every change made in this back office.">
      <TwoFactor />
      <PasswordForm />
      <div className="card row between">
        <span>Want the walkthrough again?</span>
        <button type="button" className="btn ghost small" onClick={onReplayTour}>Replay the tour</button>
      </div>
      <AuditLog />
    </Panel>
  );
}

function TwoFactor() {
  const { admin } = useAdmin();
  const [enabled, setEnabled] = useState(admin.totpEnabled);
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState("");
  const [status, setStatus] = useState({ error: null, ok: null });

  const begin = async () => {
    try {
      setSetup(await api.post("/admin/totp/begin"));
      setStatus({});
    } catch (error) {
      setStatus({ error });
    }
  };
  const confirm = async (event) => {
    event.preventDefault();
    try {
      await api.post("/admin/totp/confirm", { code: code.replace(/\s/g, "") });
      setEnabled(true);
      setSetup(null);
      setCode("");
      setStatus({ ok: "Done. You will be asked for a code each time you sign in." });
    } catch (error) {
      setStatus({ error });
    }
  };
  const disable = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api.post("/admin/totp/disable", { password: form.get("password"), code: form.get("code") });
      setEnabled(false);
      setStatus({ ok: "The authenticator code is off." });
    } catch (error) {
      setStatus({ error });
    }
  };

  return (
    <div className="card stack">
      <h3>Authenticator code {enabled ? <span className="badge ok">On</span> : <span className="badge warn">Off</span>}</h3>
      <p className="muted small" style={{ margin: 0 }}>
        With this on, a stolen password is not enough to get in. Works with Google Authenticator, Aegis, 1Password, Authy and the rest.
        If you lose the phone, run <code>npm run admin -- reset-2fa {admin.username}</code> from the server.
      </p>
      {!enabled && !setup && <div><button type="button" className="btn" onClick={begin}>Set it up</button></div>}
      {setup && (
        <form className="stack" onSubmit={confirm}>
          <p style={{ margin: 0 }}>In your authenticator app, add an account by entering this key by hand (choose "time based"):</p>
          <code style={{ fontSize: "1.1rem", letterSpacing: "0.1em", wordBreak: "break-all" }}>{setup.secret.match(/.{1,4}/g).join(" ")}</code>
          <p className="muted small" style={{ margin: 0 }}>Or, on the phone itself, <a href={setup.uri}>open this link</a> in the app.</p>
          <Field label="Then type the six digit code it shows">
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} required style={{ maxWidth: 160 }} />
          </Field>
          <div><button className="btn">Turn it on</button></div>
        </form>
      )}
      {enabled && (
        <form className="row" onSubmit={disable}>
          <input name="password" type="password" placeholder="Password" autoComplete="current-password" required style={{ width: 200 }} />
          <input name="code" placeholder="Current code" inputMode="numeric" maxLength={7} required style={{ width: 140 }} />
          <button className="btn ghost small">Turn it off</button>
        </form>
      )}
      <Alert error={status.error} ok={status.ok} />
    </div>
  );
}

function PasswordForm() {
  const [status, setStatus] = useState({ error: null, ok: null });
  const submit = async (event) => {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    if (form.get("newPassword") !== form.get("confirm")) return setStatus({ error: new Error("The new passwords are not the same.") });
    try {
      await api.post("/admin/password", { currentPassword: form.get("currentPassword"), newPassword: form.get("newPassword") });
      element.reset();
      setStatus({ ok: "Changed. Every other browser signed in as you has been signed out." });
    } catch (error) {
      setStatus({ error });
    }
  };
  return (
    <form className="card stack" onSubmit={submit}>
      <h3>Password</h3>
      <div className="grid-3">
        <Field label="Current"><input name="currentPassword" type="password" autoComplete="current-password" required /></Field>
        <Field label="New" hint="14 characters or more."><input name="newPassword" type="password" autoComplete="new-password" minLength={14} required /></Field>
        <Field label="New, again"><input name="confirm" type="password" autoComplete="new-password" minLength={14} required /></Field>
      </div>
      <Alert error={status.error} ok={status.ok} />
      <div><button className="btn">Change password</button></div>
    </form>
  );
}

function AuditLog() {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState(null);
  const [more, setMore] = useState(true);

  const load = async (before) => {
    try {
      const data = await api.get(`/admin/audit${before ? `?before=${encodeURIComponent(before)}` : ""}`);
      setEntries((e) => (before ? [...(e ?? []), ...data.entries] : data.entries));
      setMore(data.entries.length === 100);
    } catch (err) {
      setError(err);
    }
  };
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="card stack">
      <h3>Audit log</h3>
      <p className="muted small" style={{ margin: 0 }}>Sign ins (and failed ones), settings saved, products changed, refunds and ledger entries. Kept for a year. Addresses are stored as a one way hash.</p>
      <Alert error={error} />
      {!entries ? <Spinner /> : (
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>On</th><th>Result</th></tr></thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e._id}>
                  <td>{formatDate(e.at, true)}</td>
                  <td>{e.actor}</td>
                  <td>{e.action}{e.details ? <div className="muted small">{JSON.stringify(e.details)}</div> : null}</td>
                  <td>{e.target ?? ""}</td>
                  <td>{e.outcome === "ok" ? <span className="badge ok">ok</span> : <span className="badge bad">{e.outcome}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {more && entries.length > 0 && <button type="button" className="btn ghost small" onClick={() => load(entries.at(-1).at)}>Older</button>}
        </div>
      )}
    </div>
  );
}
