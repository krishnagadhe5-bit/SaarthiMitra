import { useEffect, useState } from 'react';
import * as Location from 'expo-location';
import type { GeoPoint } from '../types';

export type PositionStatus = 'idle' | 'starting' | 'ok' | 'denied' | 'unavailable';

export interface LivePosition {
  status: PositionStatus;
  /** The latest reading from this phone's GPS, or null. Never estimated or filled in. */
  position: GeoPoint | null;
  accuracyM: number | null;
  /** When the latest reading was taken (epoch ms). */
  updatedAt: number | null;
}

/**
 * Follows the phone's GPS while `enabled` (the app must be open: there is no background tracking).
 * Does not ask for permission itself; if it has not been given the status is "denied" and the screen
 * explains how to allow it.
 */
export function useLivePosition(enabled: boolean, intervalMs = 10000): LivePosition {
  const [state, setState] = useState<LivePosition>({ status: 'idle', position: null, accuracyM: null, updatedAt: null });

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;
    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (cancelled) return;
        if (!perm.granted) {
          setState((s) => ({ ...s, status: 'denied' }));
          return;
        }
        setState((s) => ({ ...s, status: s.position ? s.status : 'starting' }));
        const sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: intervalMs, distanceInterval: 25 },
          (loc) => {
            if (cancelled) return;
            setState({ status: 'ok', position: { lat: loc.coords.latitude, lng: loc.coords.longitude }, accuracyM: loc.coords.accuracy ?? null, updatedAt: loc.timestamp });
          },
        );
        if (cancelled) sub.remove();
        else subscription = sub;
      } catch {
        if (!cancelled) setState((s) => ({ ...s, status: 'unavailable' }));
      }
    })();
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [enabled, intervalMs]);

  return enabled ? state : { status: 'idle', position: null, accuracyM: null, updatedAt: null };
}
