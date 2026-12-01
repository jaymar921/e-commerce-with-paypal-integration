import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./styles.css";
import { SiteProvider, useSite } from "./lib/site.jsx";
import Layout from "./components/Layout.jsx";
import { Spinner } from "./components/ui.jsx";
import Home from "./pages/Home.jsx";
import Shop from "./pages/Shop.jsx";
import Product from "./pages/Product.jsx";
import Cart from "./pages/Cart.jsx";
import Donate from "./pages/Donate.jsx";
import { SignIn, SignUp } from "./pages/Auth.jsx";
import Account from "./pages/Account.jsx";
import OrderDetail from "./pages/OrderDetail.jsx";
import RefundPolicy from "./pages/RefundPolicy.jsx";
import Gateway from "./components/Gateway.jsx";

function App() {
  const { loading, error, settings } = useSite();

  if (loading) return <div className="wrap page"><Spinner /></div>;
  if (error || !settings) {
    return (
      <div className="wrap page center">
        <h1>The shop is not answering</h1>
        <p className="muted">{error?.message ?? "Try again in a moment."}</p>
      </div>
    );
  }

  return (
    <Routes>
      <Route element={<Layout gate="homepage" />}>
        <Route index element={<Home />} />
      </Route>
      <Route element={<Layout gate="shop" />}>
        <Route path="shop" element={<Shop />} />
        <Route path="shop/:category" element={<Shop />} />
        <Route path="p/:slug" element={<Product />} />
        <Route path="cart" element={<Cart />} />
      </Route>
      <Route element={<Layout />}>
        <Route path="donate" element={<Donate />} />
        <Route path="signin" element={<SignIn />} />
        <Route path="signup" element={<SignUp />} />
        <Route path="account" element={<Account />} />
        <Route path="account/orders/:number" element={<OrderDetail />} />
        <Route path="account/:tab" element={<Account />} />
        <Route path="refund-policy" element={<RefundPolicy />} />
      </Route>
      {/* Anything else: the admin gateway, if the server says so, or the not found page. */}
      <Route path="*" element={<Gateway />} />
    </Routes>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <SiteProvider>
        <App />
      </SiteProvider>
    </BrowserRouter>
  </StrictMode>,
);
