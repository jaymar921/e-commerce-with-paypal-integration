import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { genUploader } from "uploadthing/client";
import { api } from "../../lib/api.js";
import { useSite } from "../../lib/site.jsx";
import { Alert } from "../../components/ui.jsx";
import { parseMajor, toDecimalString } from "../../../shared/money.js";

/**
 * Shared by every admin tab: the settings document, a save helper that
 * refreshes the public site behind it, and the uploader.
 */

const AdminContext = createContext(null);

/** Where the back office is mounted (ADMIN_PATH). Set once by AdminApp before anything renders. */
let adminBase = "/admin";

export function setAdminBase(base) {
  adminBase = base;
}

/** A link inside the back office: adminHref("/orders") is "<gateway>/orders". */
export function adminHref(sub = "") {
  return `${adminBase}${sub}`;
}

export function AdminDataProvider({ admin, children }) {
  const site = useSite();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    try {
      const result = await api.get("/admin/settings");
      setData(result);
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const save = useCallback(
    async (key, value) => {
      const result = await api.put(`/admin/settings/${key}`, value);
      setData((d) => ({ ...d, settings: result.settings }));
      site.refresh();
      return result.settings[key];
    },
    [site],
  );

  if (error) return <div className="wrap page"><Alert error={error} /></div>;
  if (!data) return null;
  return <AdminContext.Provider value={{ admin, ...data, save, reload }}>{children}</AdminContext.Provider>;
}

export function useAdmin() {
  return useContext(AdminContext);
}

/**
 * A form over one settings key: local draft, save, and the result line.
 * `toServer` lets a tab turn its draft into the shape the API wants.
 */
export function useSettingsForm(key, { toServer = (v) => v } = {}) {
  const { settings, save } = useAdmin();
  const [draft, setDraft] = useState(() => structuredClone(settings[key]));
  const [status, setStatus] = useState({ busy: false, error: null, ok: null });

  const set = (path, value) =>
    setDraft((current) => {
      const next = structuredClone(current);
      const parts = path.split(".");
      let cursor = next;
      for (const part of parts.slice(0, -1)) cursor = cursor[part];
      cursor[parts.at(-1)] = value;
      return next;
    });

  const submit = async (event, override) => {
    event?.preventDefault?.();
    setStatus({ busy: true, error: null, ok: null });
    try {
      const saved = await save(key, toServer(override ?? draft));
      setDraft(structuredClone(saved));
      setStatus({ busy: false, error: null, ok: "Saved." });
      return saved;
    } catch (error) {
      setStatus({ busy: false, error, ok: null });
      return null;
    }
  };

  return { draft, setDraft, set, submit, status };
}

export function SaveBar({ status, label = "Save" }) {
  return (
    <div className="stack">
      <Alert error={status.error} ok={status.ok} />
      <div>
        <button className="btn" disabled={status.busy}>{status.busy ? "Saving…" : label}</button>
      </div>
    </div>
  );
}

export function Panel({ title, intro, children, tour }) {
  return (
    <div className="stack" data-tour={tour}>
      <div>
        <h2 style={{ marginBottom: 4 }}>{title}</h2>
        {intro && <p className="muted" style={{ marginTop: 0 }}>{intro}</p>}
      </div>
      {children}
    </div>
  );
}

/** A price input that shows major units ("19.99") and hands back minor units (1999). */
export function MoneyInput({ value, onChange, currency, ...rest }) {
  const [text, setText] = useState(value === null || value === undefined ? "" : toDecimalString(value, currency));
  useEffect(() => {
    setText(value === null || value === undefined ? "" : toDecimalString(value, currency));
  }, [value, currency]);
  return (
    <input
      {...rest}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        if (e.target.value.trim() === "") return onChange(null);
        const minor = parseMajor(e.target.value, currency);
        if (minor !== null) onChange(minor);
      }}
    />
  );
}

let uploader = null;

/** Uploads straight from the browser to UploadThing, after /api/uploadthing has checked the admin session. */
export async function uploadFiles(route, files) {
  uploader ??= genUploader({ url: "/api/uploadthing" });
  const results = await uploader.uploadFiles(route, { files: [...files] });
  return results.map((r) => ({ key: r.key, url: r.ufsUrl ?? r.url, name: r.name, size: r.size }));
}

export function ImageUpload({ value, onChange, label = "Upload an image" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  return (
    <div className="stack">
      <div className="row">
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://… or upload" maxLength={1000} className="grow" style={{ flex: 1, minWidth: 200 }} />
        <label className="btn ghost small" style={{ cursor: "pointer" }}>
          {busy ? "Uploading…" : label}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            className="hidden"
            disabled={busy}
            onChange={async (e) => {
              if (!e.target.files?.length) return;
              setBusy(true);
              setError(null);
              try {
                const [file] = await uploadFiles("siteImage", e.target.files);
                onChange(file.url);
              } catch (err) {
                setError(err);
              } finally {
                setBusy(false);
                e.target.value = "";
              }
            }}
          />
        </label>
      </div>
      {value && <img src={value} alt="" style={{ maxHeight: 90, width: "auto", borderRadius: 6 }} />}
      <Alert error={error} />
    </div>
  );
}

export function FormatPicker({ value, onChange }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} style={{ width: 150 }} aria-label="Text format">
      <option value="markdown">Markdown</option>
      <option value="bbcode">BBCode</option>
    </select>
  );
}
