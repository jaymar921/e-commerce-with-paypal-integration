import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api.js";
import { useSite } from "../lib/site.jsx";
import { Alert, Field } from "../components/ui.jsx";

/** Only a path on this site, so ?next= cannot be used to bounce someone to another domain after they sign in. */
function safeNext(value) {
  return typeof value === "string" && /^\/(?!\/)[\w\-/]*$/.test(value) ? value : "/account";
}

export function SignIn() {
  const { setAccount } = useSite();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const data = await api.post("/account/signin", { email: form.get("email"), password: form.get("password"), remember: form.get("remember") === "on" });
      setAccount(data.account);
      navigate(safeNext(params.get("next")), { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wrap page" style={{ maxWidth: 440 }}>
      <h1>Sign in</h1>
      <form className="card stack" onSubmit={submit}>
        <Alert error={error} />
        <Field label="Email"><input name="email" type="email" autoComplete="email" required maxLength={254} /></Field>
        <Field label="Password"><input name="password" type="password" autoComplete="current-password" required maxLength={200} /></Field>
        <label className="check"><input type="checkbox" name="remember" defaultChecked /> <span>Keep me signed in on this device</span></label>
        <button className="btn" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="muted small">New here? <Link to={`/signup${params.get("next") ? `?next=${encodeURIComponent(safeNext(params.get("next")))}` : ""}`}>Create an account</Link></p>
      </form>
    </div>
  );
}

export function SignUp() {
  const { setAccount } = useSite();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("confirm")) {
      setError(new Error("The two passwords are not the same."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const data = await api.post("/account/signup", { name: form.get("name"), email: form.get("email"), password: form.get("password") });
      setAccount(data.account);
      navigate(safeNext(params.get("next")), { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wrap page" style={{ maxWidth: 440 }}>
      <h1>Create an account</h1>
      <form className="card stack" onSubmit={submit}>
        <Alert error={error} />
        <Field label="Your name"><input name="name" autoComplete="name" required maxLength={80} /></Field>
        <Field label="Email"><input name="email" type="email" autoComplete="email" required maxLength={254} /></Field>
        <Field label="Password" hint="At least 10 characters. A short sentence works well.">
          <input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} />
        </Field>
        <Field label="Password again"><input name="confirm" type="password" autoComplete="new-password" required minLength={10} maxLength={200} /></Field>
        <button className="btn" disabled={busy}>{busy ? "Creating…" : "Create account"}</button>
        <p className="muted small">Already have one? <Link to="/signin">Sign in</Link></p>
      </form>
    </div>
  );
}
