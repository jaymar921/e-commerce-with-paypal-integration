import { Suspense, lazy, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../lib/api.js";
import Layout from "./Layout.jsx";
import { Spinner } from "./ui.jsx";

// The admin area is its own chunk, so a shopper never downloads any of it.
const AdminApp = lazy(() => import("../pages/admin/AdminApp.jsx"));

/**
 * Every address the shop does not know lands here. The first path segment is
 * either the admin gateway (ADMIN_PATH on the server) or a page that does not
 * exist, and only the server knows which, so this asks it once per segment.
 * The answer is cached for the session, so moving between admin tabs does
 * not ask again.
 */

const answers = new Map();

function checkGateway(segment) {
  if (!answers.has(segment)) {
    answers.set(
      segment,
      api
        .post("/gateway", { path: segment })
        .then((d) => d.match === true)
        .catch(() => false),
    );
  }
  return answers.get(segment);
}

export default function Gateway() {
  const { pathname } = useLocation();
  const first = pathname.split("/")[1] ?? "";
  // A shape the server would refuse anyway is never sent, so typos and bots do not use up the rate limit.
  const plausible = /^[A-Za-z0-9_-]{3,64}$/.test(first);
  const segment = `/${first}`;
  const [state, setState] = useState({ segment: null, match: false });

  useEffect(() => {
    if (!plausible) return;
    let live = true;
    checkGateway(segment).then((match) => live && setState({ segment, match }));
    return () => {
      live = false;
    };
  }, [segment, plausible]);

  if (plausible && state.segment !== segment) return <div className="wrap page"><Spinner /></div>;
  if (plausible && state.match) {
    return (
      <Suspense fallback={<div className="wrap page"><Spinner /></div>}>
        <AdminApp base={segment} />
      </Suspense>
    );
  }
  return (
    <Layout>
      <div className="wrap page center">
        <h1>Nothing here</h1>
        <p className="muted">That page does not exist, or it moved.</p>
        <Link to="/" className="btn">Back to the start</Link>
      </div>
    </Layout>
  );
}
