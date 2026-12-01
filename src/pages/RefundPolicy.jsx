import { REFUND_MODE_LABELS } from "../../shared/constants.js";
import { useSite } from "../lib/site.jsx";
import RichText from "../components/RichText.jsx";

export default function RefundPolicy() {
  const { settings } = useSite();
  const r = settings.refunds;
  return (
    <div className="wrap page" style={{ maxWidth: 760 }}>
      <h1>Refund policy</h1>
      <div className="card stack">
        <p style={{ margin: 0 }}><strong>{REFUND_MODE_LABELS[r.mode]}</strong></p>
        {r.mode !== "none" && (
          <ul style={{ margin: 0 }}>
            <li>Ask within {r.windowDays} day{r.windowDays === 1 ? "" : "s"} of buying, from the order page in your account.</li>
            {r.mode === "partial" && <li>Up to {r.partialPercent}% of what you paid can be refunded.</li>}
            {r.softwareOnlyIfNotDownloaded && <li>Software can only be refunded before it has been downloaded.</li>}
            <li>Refunds go back to the PayPal account or card you paid with.</li>
          </ul>
        )}
      </div>
      <div style={{ marginTop: 20 }}>
        <RichText text={r.policyText} format={r.format} />
      </div>
    </div>
  );
}
