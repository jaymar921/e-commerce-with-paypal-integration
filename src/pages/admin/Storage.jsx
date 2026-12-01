import { useState } from "react";
import { api } from "../../lib/api.js";
import { Alert, Field, formatBytes } from "../../components/ui.jsx";
import { Panel, SaveBar, useAdmin, useSettingsForm } from "./shared.jsx";

/** UploadThing: where photos, banners and software files are kept. */
export default function Storage() {
  const { settings } = useAdmin();
  const token = settings.uploadthing.token;
  const { draft, set, submit, status } = useSettingsForm("uploadthing", {
    toServer: (d) => ({ ...d, token: d.newToken ?? "", newToken: undefined }),
  });
  const [test, setTest] = useState({ error: null, ok: null });

  const runTest = async () => {
    try {
      const { usage } = await api.post("/admin/settings/uploadthing/test");
      setTest({ ok: `Connected. ${usage.filesUploaded ?? 0} files, ${formatBytes(usage.totalBytes) || "0 B"} used${usage.limitBytes ? ` of ${formatBytes(usage.limitBytes)}` : ""}.` });
    } catch (error) {
      setTest({ error });
    }
  };

  return (
    <Panel title="File storage" intro="Photos, banners and software downloads are uploaded straight from your browser to UploadThing. This site only keeps the file references.">
      <div className="card small">
        Make an app at uploadthing.com, open <em>API Keys</em>, and copy the <strong>token</strong> (the long V7 one, not the secret key) into the box below.
      </div>
      <form className="card stack" onSubmit={submit}>
        <Field
          label="UploadThing token"
          hint={
            token.saved
              ? token.readable
                ? `A token ending ${token.hint || "…"} is saved. Leave this empty to keep it.`
                : "A token is saved but cannot be read, which happens after the database password changes. Paste it again."
              : "Stored encrypted. It is never shown again after you save."
          }
        >
          <input type="password" value={draft.newToken ?? ""} onChange={(e) => set("newToken", e.target.value.trim())} autoComplete="new-password" spellCheck={false} placeholder={token.saved ? "••••••••" : ""} />
        </Field>
        <label className="check">
          <input type="checkbox" checked={draft.privateFiles} onChange={(e) => set("privateFiles", e.target.checked)} />
          <span>
            <strong>Private software files</strong> (paid UploadThing plans only)<br />
            <span className="muted small">New software uploads are stored private and every download gets a link that expires. Recommended for anything you sell. Photos stay public either way.</span>
          </span>
        </label>
        <Field label="Download link lifetime, seconds" hint="Only used with private files. 300 is five minutes.">
          <input type="number" min={30} max={604800} value={draft.signedUrlSeconds} onChange={(e) => set("signedUrlSeconds", Number(e.target.value))} disabled={!draft.privateFiles} style={{ maxWidth: 160 }} />
        </Field>
        <SaveBar status={status} />
      </form>
      <div className="card stack">
        <div><button type="button" className="btn ghost" onClick={runTest}>Test connection</button></div>
        <Alert error={test.error} ok={test.ok} />
      </div>
    </Panel>
  );
}
