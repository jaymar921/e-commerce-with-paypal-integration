import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api.js";
import { cart, useCart } from "../lib/cart.js";
import { useSite } from "../lib/site.jsx";
import PayPalButtons from "../components/PayPalButtons.jsx";
import AddressForm from "../components/AddressForm.jsx";
import { Alert, Money, Spinner } from "../components/ui.jsx";

/**
 * The cart and the checkout, on one page. The server prices the cart; this
 * page only ever shows what it said. Physical items need a delivery address,
 * filled in from the account if one is saved.
 */
export default function Cart() {
  const { settings, account } = useSite();
  const lines = useCart();
  const navigate = useNavigate();
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState(null);
  const [address, setAddress] = useState(null);
  const [saveAddress, setSaveAddress] = useState(true);
  const [busy, setBusy] = useState(false);
  // Kept apart from the quote, so the reason an item was taken out survives the re-quote that follows.
  const [notices, setNotices] = useState([]);

  const key = useMemo(() => JSON.stringify(lines), [lines]);

  useEffect(() => {
    if (lines.length === 0) return setQuote(null);
    let live = true;
    api
      .post("/cart/quote", { items: lines })
      .then((data) => {
        if (!live) return;
        setQuote(data.quote);
        setError(null);
        if (data.quote.problems.length) setNotices(data.quote.problems);
        // Drop anything the server said can no longer be bought, so the cart matches the quote.
        const sellable = new Set(data.quote.items.map((i) => i.productId));
        for (const line of lines) if (!sellable.has(line.productId)) cart.remove(line.productId);
      })
      .catch((err) => live && setError(err));
    return () => {
      live = false;
    };
    // `key` stands in for `lines`, so a new array with the same contents does not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (account && address === null) setAddress(account.address);
  }, [account, address]);

  if (lines.length === 0 && !quote) {
    return (
      <div className="wrap page center">
        <h1>Your cart is empty</h1>
        <p><Link to="/shop" className="btn">Have a look around</Link></p>
      </div>
    );
  }

  const paymentsOn = settings.payments.enabled && settings.visibility.checkout;
  const addressReady =
    !quote?.needsShipping || (address && address.fullName && address.line1 && address.city && address.postalCode && /^[A-Z]{2}$/.test(address.country));

  const createOrder = async () => {
    setError(null);
    setBusy(true);
    try {
      const data = await api.post("/checkout/orders", { items: lines, shippingAddress: quote.needsShipping ? address : undefined, saveAddress });
      return data.orderId;
    } catch (err) {
      setError(err);
      setBusy(false);
      throw err;
    }
  };

  const onApprove = async (orderId) => {
    try {
      const data = await api.post(`/checkout/orders/${encodeURIComponent(orderId)}/capture`);
      if (data.order.status === "completed" || data.order.status === "pending") {
        cart.clear();
        navigate(`/account/orders/${data.order.number}`, { state: { justPaid: true } });
      } else {
        setError(new Error("PayPal did not complete the payment. Nothing was charged. Try again or use another method."));
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wrap page">
      <h1>Cart</h1>
      <div className="product-layout">
        <div className="stack">
          {notices.map((p) => <div key={p.productId} className="alert">{p.message}</div>)}
          {!quote ? (
            <Spinner />
          ) : (
            <div className="card table-scroll">
              <table className="table">
                <thead>
                  <tr><th>Item</th><th className="num">Price</th><th className="num">Qty</th><th className="num">Total</th><th /></tr>
                </thead>
                <tbody>
                  {quote.items.map((item) => (
                    <tr key={item.productId}>
                      <td>
                        <Link to={`/p/${item.slug}`}>{item.name}</Link>
                        {item.version && <div className="muted small">Version {item.version}, download</div>}
                      </td>
                      <td className="num"><Money amount={item.unitPrice} currency={quote.currency} /></td>
                      <td className="num">
                        {item.type === "software" ? (
                          1
                        ) : (
                          <input type="number" min={1} max={99} value={item.quantity} style={{ width: 70 }} aria-label={`Quantity of ${item.name}`} onChange={(e) => cart.set(item.productId, Math.max(1, Number(e.target.value) || 1))} />
                        )}
                      </td>
                      <td className="num"><Money amount={item.unitPrice * item.quantity} currency={quote.currency} /></td>
                      <td><button type="button" className="btn link small" onClick={() => cart.remove(item.productId)}>Remove</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {quote?.needsShipping && account && (
            <div className="card stack">
              <h2>Deliver to</h2>
              <AddressForm value={address ?? account.address} onChange={setAddress} />
              <label className="check">
                <input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} />
                <span>Save this as my delivery address</span>
              </label>
            </div>
          )}
        </div>

        {quote && (
          <aside className="card stack" style={{ alignSelf: "start" }}>
            <div className="row between"><span>Subtotal</span><Money amount={quote.subtotal} currency={quote.currency} /></div>
            {quote.needsShipping && (
              <div className="row between"><span>Shipping</span>{quote.shipping ? <Money amount={quote.shipping} currency={quote.currency} /> : <span>Free</span>}</div>
            )}
            <div className="row between" style={{ fontSize: "1.2rem", fontWeight: 700 }}><span>Total</span><Money amount={quote.total} currency={quote.currency} /></div>
            <Alert error={error} />
            {!paymentsOn ? (
              <div className="alert">Checkout is not open at the moment. Your cart will be here when it is.</div>
            ) : !account ? (
              <>
                <p className="muted small">Sign in or make an account to pay. It is where your receipt{quote.items.some((i) => i.type === "software") ? " and download" : ""} will live.</p>
                <Link to="/signin?next=/cart" className="btn">Sign in to pay</Link>
                <Link to="/signup?next=/cart" className="btn ghost">Create an account</Link>
              </>
            ) : !addressReady ? (
              <p className="muted small">Fill in the delivery address to pay.</p>
            ) : quote.items.length === 0 ? null : (
              <PayPalButtons clientId={settings.payments.clientId} currency={quote.currency} createOrder={createOrder} onApprove={onApprove} onError={() => setBusy(false)} disabled={busy} />
            )}
            {settings.refunds.mode !== "none" && (
              <p className="muted small">See the <Link to="/refund-policy">refund policy</Link> before you buy.</p>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
