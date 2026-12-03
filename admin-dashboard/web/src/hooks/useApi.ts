import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api';

interface State<T> { data: T | undefined; error: ApiError | undefined; loading: boolean }

/**
 * Fetch `path` and refetch when it changes. Keeps the previous data while a new
 * page/filter loads so tables don't flash. Pass null to skip fetching.
 */
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<State<T>>({ data: undefined, error: undefined, loading: path !== null });
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (path === null) return;
    const ac = new AbortController();
    setState((s) => ({ ...s, loading: true, error: undefined }));
    api<T>(path, { signal: ac.signal })
      .then((data) => setState({ data, error: undefined, loading: false }))
      .catch((error) => {
        if ((error as Error).name === 'AbortError') return;
        setState((s) => ({ ...s, error: error as ApiError, loading: false }));
      });
    return () => ac.abort();
  }, [path, nonce]);

  return { ...state, reload };
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Run a mutation with loading + error state. */
export function useMutation<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useCallback(async (...args: A) => {
    setLoading(true);
    setError(null);
    try {
      return await fnRef.current(...args);
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setLoading(false);
    }
  }, []);
  return { run, loading, error, setError };
}
