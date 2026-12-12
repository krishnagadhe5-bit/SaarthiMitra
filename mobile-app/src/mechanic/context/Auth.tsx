import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as api from "../lib/api";
import { HttpError } from "../lib/errors";
import { registerForPush, unregisterFromPush } from "../lib/push";
import type { MechanicView } from "../types";

interface AuthApi {
  me: MechanicView | null;
  loading: boolean;
  setMe: (m: MechanicView | null) => void;
  refresh: () => Promise<void>;
  login: (mobile: string) => Promise<MechanicView>;
  logout: () => Promise<void>;
}
/** The last profile the server sent, so a brief loss of network does not sign the mechanic out. */
const ME_KEY = "sm_mechanic_me_cache";
const Ctx = createContext<AuthApi | null>(null);
export function useAuth(): AuthApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside provider");
  return v;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MechanicView | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => { setMe(await api.getMe()); }, []);
  useEffect(() => {
    let live = true;
    api.getMe().then(
      (m) => { if (live) setMe(m); if (!m) AsyncStorage.removeItem(ME_KEY).catch(() => undefined); },
      async (e) => {
        // Only "cannot reach the server" keeps the mechanic signed in (the token is still there: getMe throws only after it found one).
        if (!(e instanceof HttpError) || e.status !== 0) return;
        try { const raw = await AsyncStorage.getItem(ME_KEY); if (raw && live) setMe(JSON.parse(raw) as MechanicView); } catch { /* no usable cache: stays signed out */ }
      },
    ).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  // Keep this phone registered for the signed-in mechanic's notifications. Android's permission dialog is
  // shown only to approved mechanics (they are the ones who receive requests); others register silently
  // if notifications are already allowed. Problems are not shown here: Settings explains them when asked.
  useEffect(() => { if (me) AsyncStorage.setItem(ME_KEY, JSON.stringify(me)).catch(() => undefined); }, [me]);
  const id = me?.id, wantsPush = me?.settings.notifyPush, approved = me?.status === "approved";
  useEffect(() => {
    if (id && wantsPush) registerForPush(approved).catch(() => undefined);
  }, [id, wantsPush, approved]);
  const value = useMemo<AuthApi>(() => ({
    me, loading, setMe, refresh,
    login: async (mobile) => { const m = await api.login(mobile); setMe(m); return m; },
    // The phone is unregistered first: that call needs the session that logout ends.
    logout: async () => { await unregisterFromPush(); await api.logout(); await AsyncStorage.removeItem(ME_KEY).catch(() => undefined); setMe(null); },
  }), [me, loading, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
