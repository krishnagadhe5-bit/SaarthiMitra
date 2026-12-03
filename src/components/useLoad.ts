import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";

/**
 * Loads data every time a screen gains focus (so tabs stay fresh), with
 * loading / error / refresh state and optional polling while focused.
 */
export function useLoad<T>(fn: () => Promise<T>, pollMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try { setData(await fn()); setError(null); setLoaded(true); } catch (e) { setError((e as Error).message); }
  }, [fn]);

  useFocusEffect(useCallback(() => {
    let live = true;
    load();
    const t = pollMs ? setInterval(() => { if (live) load(); }, pollMs) : undefined;
    return () => { live = false; if (t) clearInterval(t); };
  }, [load, pollMs]));

  const refresh = useCallback(async () => { setRefreshing(true); await load(); setRefreshing(false); }, [load]);
  return { data, error, loaded, refreshing, refresh, reload: load, setData };
}
