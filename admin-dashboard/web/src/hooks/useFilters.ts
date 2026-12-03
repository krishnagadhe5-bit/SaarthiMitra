import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDebounced } from './useApi';

/** Filters stored in the URL so views are shareable and survive back/forward. */
export function useFilters<K extends string>(keys: readonly K[]) {
  const [sp, setSp] = useSearchParams();
  const values = Object.fromEntries(keys.map((k) => [k, sp.get(k) ?? ''])) as Record<K, string>;
  const page = Math.max(1, Number(sp.get('page')) || 1);

  const set = (patch: Partial<Record<K | 'page', string>>) => {
    setSp((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(patch) as [string, string | undefined][]) {
        if (v) next.set(k, v); else next.delete(k);
      }
      if (!('page' in patch)) next.delete('page'); // any filter change returns to page 1
      return next;
    }, { replace: true });
  };
  const clear = () => setSp(new URLSearchParams(), { replace: true });
  const active = keys.some((k) => values[k]);
  return { values, page, set, clear, active };
}

/** Local text state for a search box that writes the debounced value into the URL. */
export function useSearchBox(urlValue: string, onCommit: (v: string) => void) {
  const [text, setText] = useState(urlValue);
  const debounced = useDebounced(text, 300);
  useEffect(() => { if (debounced.trim() !== urlValue) onCommit(debounced.trim()); }, [debounced]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (urlValue !== text.trim()) setText(urlValue); }, [urlValue]); // eslint-disable-line react-hooks/exhaustive-deps
  return [text, setText] as const;
}
