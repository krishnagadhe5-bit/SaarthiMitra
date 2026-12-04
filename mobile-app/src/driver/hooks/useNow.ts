import { useEffect, useState } from 'react';

/** Current time in ms, refreshed every `intervalMs`, so time-based text (e.g. "driving for 2h 10m") stays up to date. */
export function useNow(intervalMs = 60000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
