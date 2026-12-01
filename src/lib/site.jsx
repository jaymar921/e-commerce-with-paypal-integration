import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api.js";
import { applyTheme } from "./theme.js";

/**
 * The site's settings and the signed in shopper, loaded once and shared.
 * `refresh` reloads both, which the admin pages call after a save so the
 * preview behind them catches up.
 */

const SiteContext = createContext(null);

export function SiteProvider({ children }) {
  const [state, setState] = useState({ loading: true, error: null, settings: null, viewer: { isAdmin: false }, setup: null });
  // undefined while loading, null when nobody is signed in.
  const [account, setAccount] = useState(undefined);

  const loadSite = useCallback(async () => {
    try {
      const data = await api.get("/site");
      setState({ loading: false, error: null, settings: data.settings, viewer: data.viewer, setup: data.setup });
      applyTheme(data.settings.theme);
      document.title = data.settings.store.name;
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, []);

  const loadAccount = useCallback(async () => {
    try {
      const data = await api.get("/account/session");
      setAccount(data.account);
    } catch {
      setAccount(null);
    }
  }, []);

  useEffect(() => {
    loadSite();
    loadAccount();
  }, [loadSite, loadAccount]);

  const value = useMemo(
    () => ({ ...state, account, setAccount, refresh: loadSite, refreshAccount: loadAccount }),
    [state, account, loadSite, loadAccount],
  );

  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}

export function useSite() {
  return useContext(SiteContext);
}
