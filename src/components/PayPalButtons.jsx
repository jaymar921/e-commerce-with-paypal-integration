import { useEffect, useRef, useState } from "react";

/**
 * PayPal's Smart Buttons.
 *
 * The SDK is loaded on demand from paypal.com (allowed by the CSP) with the
 * public client id the server shares in /api/site. The buttons call back into
 * our own API to create and capture the order, so the amount the buyer pays
 * is always the one the server worked out.
 */

const CLIENT_ID = /^[A-Za-z0-9_-]{10,128}$/;
let loading = null;

function loadSdk(clientId, currency) {
  if (!CLIENT_ID.test(clientId) || !/^[A-Z]{3}$/.test(currency)) return Promise.reject(new Error("PayPal is not set up"));
  const key = `${clientId}:${currency}`;
  if (loading?.key === key) return loading.promise;
  document.querySelectorAll("script[data-paypal-sdk]").forEach((node) => node.remove());
  delete window.paypal;
  const params = new URLSearchParams({ "client-id": clientId, currency, intent: "capture", components: "buttons" });
  const promise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://www.paypal.com/sdk/js?${params.toString()}`;
    script.async = true;
    script.dataset.paypalSdk = "1";
    script.onload = () => (window.paypal ? resolve(window.paypal) : reject(new Error("PayPal did not load")));
    script.onerror = () => reject(new Error("PayPal could not be loaded. A content blocker may be stopping it."));
    document.head.appendChild(script);
  });
  loading = { key, promise };
  promise.catch(() => {
    if (loading?.key === key) loading = null;
  });
  return promise;
}

/**
 * createOrder: () => Promise<paypalOrderId>
 * onApprove: (paypalOrderId) => Promise<void>
 */
export default function PayPalButtons({ clientId, currency, createOrder, onApprove, onError, disabled = false }) {
  const holder = useRef(null);
  const handlers = useRef({ createOrder, onApprove, onError });
  handlers.current = { createOrder, onApprove, onError };
  const [error, setError] = useState(null);

  useEffect(() => {
    let buttons = null;
    let cancelled = false;
    loadSdk(clientId, currency)
      .then((paypal) => {
        if (cancelled || !holder.current) return;
        buttons = paypal.Buttons({
          style: { layout: "vertical", shape: "rect", label: "pay" },
          createOrder: () => handlers.current.createOrder(),
          onApprove: (data) => handlers.current.onApprove(data.orderID),
          onError: (err) => handlers.current.onError?.(err),
        });
        holder.current.replaceChildren();
        return buttons.render(holder.current);
      })
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
      buttons?.close?.().catch?.(() => {});
    };
  }, [clientId, currency]);

  if (error) return <div className="alert error">{error}</div>;
  return <div ref={holder} style={disabled ? { pointerEvents: "none", opacity: 0.5 } : undefined} aria-busy={disabled} />;
}
