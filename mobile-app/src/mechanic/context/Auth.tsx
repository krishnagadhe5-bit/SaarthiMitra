import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import * as api from "../lib/api";
import type { MechanicView } from "../types";

interface AuthApi {
  me: MechanicView | null;
  loading: boolean;
  setMe: (m: MechanicView | null) => void;
  refresh: () => Promise<void>;
  login: (mobile: string) => Promise<MechanicView>;
  logout: () => Promise<void>;
}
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
  useEffect(() => { refresh().finally(() => setLoading(false)); }, [refresh]);
  const value = useMemo<AuthApi>(() => ({
    me, loading, setMe, refresh,
    login: async (mobile) => { const m = await api.login(mobile); setMe(m); return m; },
    logout: async () => { await api.logout(); setMe(null); },
  }), [me, loading, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
