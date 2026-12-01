import { useState } from "react";
import { api } from "../../lib/api.js";
import { Alert, Field } from "../../components/ui.jsx";
import { Panel, SaveBar, useAdmin, useSettingsForm } from "./shared.jsx";

/** PayPal: the REST app's credentials, the webhook, and the switch that opens checkout. */
export default function Payments() {
  const { settings } = useAdmin();
  const secret = settings.paypal.clientSecret;
  const { draft, set, submit, status } = useSettingsForm("paypal", {
    // The saved secret is never sent to the browser. An empty box means "keep it".
    toServer: (d) => ({ ...d, clientSecret: d.newSecret ?? "", newSecret: undefined }),
  });
  const [test, setTest] = useState({ error: null, ok: null, busy: false });
  const webhookUrl = `${window.location.origin}/api/checkout/webhook`;

  const runTest = async () => {
    setTest({ busy: true });
    try {
      const result = await api.post("/admin/settings/paypal/test");
      setTest({ ok: result.message });
    } catch (error) {
      setTest({ error });
    }
  };

  return (
    <Panel title="PayPal" intro="Payments run through a PayPal REST app that you own. Money goes straight to your PayPal account; this site never sees card details.">
      <div className="card stack small">
        <strong>Getting the keys</strong>
        <ol style={{ margin: 0, paddingLeft: 18 }}>
          <li>Sign in at developer.paypal.com with your PayPal business account and open <em>Apps and Credentials</em>.</li>
          <li>Pick <em>Sandbox</em> while you test, or <em>Live</em> when you are ready, and create an app (type: Merchant).</li>
          <li>Copy the Client ID and Secret into the boxes below and press <em>Test connection</em>.</li>
          <li>In the same app, add a webhook pointing at <code>{webhookUrl}</code> with these events: Payment capture completed, denied, pending, refunded and reversed. Paste the webhook's id below.</li>
          <li>Buy something with a sandbox buyer account. When it works, swap in the live keys.</li>
        </ol>
      </div>
      <form className="card stack" onSubmit={submit}>
        <div className="grid-2">
          <Field label="Environment" hint="Sandbox orders never go in the ledger and only unlock downloads while the shop is in sandbox.">
            <select value={draft.environment} onChange={(e) => set("environment", e.target.value)}>
              <option value="sandbox">Sandbox (testing)</option>
              <option value="live">Live (real money)</option>
            </select>
          </Field>
          <Field label="Client ID"><input value={draft.clientId} onChange={(e) => set("clientId", e.target.value.trim())} maxLength={128} autoComplete="off" spellCheck={false} /></Field>
        </div>
        <Field
          label="Secret"
          hint={
            secret.saved
              ? secret.readable
                ? `A secret ending ${secret.hint || "…"} is saved. Leave this empty to keep it.`
                : "A secret is saved but cannot be read. This happens after the database password changes. Paste it again."
              : "Stored encrypted. It is never shown again after you save."
          }
        >
          <input type="password" value={draft.newSecret ?? ""} onChange={(e) => set("newSecret", e.target.value.trim())} maxLength={256} autoComplete="new-password" spellCheck={false} placeholder={secret.saved ? "••••••••" : ""} />
        </Field>
        <Field label="Webhook ID" hint="Without it, refunds and chargebacks made inside PayPal are not picked up here.">
          <input value={draft.webhookId} onChange={(e) => set("webhookId", e.target.value.trim())} maxLength={64} autoComplete="off" spellCheck={false} />
        </Field>
        <label className="check">
          <input type="checkbox" checked={draft.enabled} onChange={(e) => set("enabled", e.target.checked)} />
          <span><strong>Take payments</strong><br /><span className="muted small">Shows the PayPal buttons at checkout and on the donation page.</span></span>
        </label>
        {draft.environment === "live" && settings.paypal.environment !== "live" && <div className="alert">Switching to live. Orders from here on are real money and go in the books.</div>}
        <SaveBar status={status} />
      </form>
      <div className="card stack">
        <div className="row">
          <button type="button" className="btn ghost" onClick={runTest} disabled={test.busy}>Test connection</button>
          <span className="muted small">Uses the saved keys. Save first if you just changed them.</span>
        </div>
        <Alert error={test.error} ok={test.ok} />
      </div>
    </Panel>
  );
}
