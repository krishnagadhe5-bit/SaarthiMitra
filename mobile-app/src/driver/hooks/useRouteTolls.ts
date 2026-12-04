import { useCallback, useEffect, useMemo, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { tollDataStatus } from '../config/services';
import { polylineLengthM } from '../routing/routeProgress';
import { activeTollProvider } from '../tolls/providers';
import { advanceProgress, matchTollsToRoute, tollLines, tollStatus, type Progress, type TollFetchState, type TollLine, type TollStatus } from '../tolls/routeTolls';
import { TOLLS_NEED_ROUTE, TollDataError } from '../tolls/types';
import { useNow } from './useNow';
import type { Journey } from '../types/logs';
import type { JourneyRoute } from './useJourneyRoute';
import type { LivePosition } from './useLivePosition';

export interface RouteTolls {
  status: TollStatus;
  /** Every toll on the route in driving order with passed / remaining (empty unless tolls are loaded and the position is live). */
  lines: TollLine[];
  retry: () => void;
}

/**
 * Toll results per route, kept for the app session so opening screens again does not call the service again.
 * A recalculated route has a new key, so its tolls are fetched (and matched) again.
 */
const cache = new Map<string, TollFetchState>();
const MIN_RETRY_MS = 30000;

/**
 * Upcoming-toll tracking for the active journey. Runs only while there is a journey AND a truck route; it uses
 * the GPS readings the caller already follows (no extra location subscription). When the journey ends, the
 * caller passes journey = null and everything here returns NO_JOURNEY.
 */
export function useRouteTolls(journey: Journey | null, route: JourneyRoute, gps: LivePosition): RouteTolls {
  const now = useNow(30000);
  const provider = activeTollProvider();
  const ready = route.state.kind === 'READY' ? route.state.route : null;
  const routeKey = journey && ready && provider ? `${journey.id}|${provider.id}|${ready.calculatedAt}|${ready.origin.lat},${ready.origin.lng}` : null;
  const [fetchState, setFetchState] = useState<{ key: string; state: TollFetchState; at: number } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState<Progress | null>(null);
  const { points } = route;

  // Load the tolls of this route (once per route).
  useEffect(() => {
    if (!routeKey || !ready || !provider) return undefined;
    const cached = cache.get(routeKey);
    if (cached) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- result already known for this route
      setFetchState({ key: routeKey, state: cached, at: Date.now() });
      return undefined;
    }
    let cancelled = false;
    setFetchState({ key: routeKey, state: { kind: 'LOADING' }, at: Date.now() });
    provider.tollsForRoute(ready).then((result) => {
      const matched = matchTollsToRoute(points, result.tolls);
      const state: TollFetchState = { kind: 'READY', source: result.source, tolls: matched.tolls, droppedOffRoute: matched.droppedOffRoute };
      cache.set(routeKey, state);
      if (!cancelled) setFetchState({ key: routeKey, state, at: Date.now() });
    }).catch((e: unknown) => {
      const message = e instanceof TollDataError || e instanceof Error ? e.message : 'Toll plazas could not be loaded.';
      if (!cancelled) setFetchState({ key: routeKey, state: { kind: 'ERROR', message }, at: Date.now() });
    });
    return () => {
      cancelled = true;
    };
    // `ready` and `points` change together with routeKey; `attempt` forces a retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, provider, attempt]);

  const currentFetch = fetchState && fetchState.key === routeKey ? fetchState : null;

  const retry = useCallback(() => {
    if (!routeKey) return;
    if (currentFetch && currentFetch.state.kind !== 'ERROR') return;
    if (currentFetch && Date.now() - currentFetch.at < MIN_RETRY_MS) return;
    setAttempt((n) => n + 1);
  }, [routeKey, currentFetch]);

  // Internet came back after a failed load: try again (rate-limited by `retry`).
  const failed = currentFetch?.state.kind === 'ERROR';
  useEffect(() => {
    if (!failed) return undefined;
    return NetInfo.addEventListener((s) => {
      if (s.isConnected && s.isInternetReachable !== false) retry();
    });
  }, [failed, retry]);

  // Follow the truck along the route with the GPS readings the screen already receives.
  const position = gps.position;
  useEffect(() => {
    if (!routeKey || !position || points.length < 2) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- derived from a new GPS reading
    setProgress((prev) => advanceProgress(prev, routeKey, points, position));
  }, [routeKey, position, points]);

  const lengthM = useMemo(() => polylineLengthM(points), [points]);
  const liveProgress = progress && progress.routeKey === routeKey ? progress : null;

  const status = tollStatus({
    hasJourney: !!journey,
    missingConfiguration: provider ? null : tollDataStatus().missing,
    routeProblem: ready ? null : route.state.kind === 'LOADING' ? 'Calculating truck route…' : TOLLS_NEED_ROUTE,
    routeLoading: route.state.kind === 'LOADING',
    fetch: currentFetch?.state ?? (routeKey ? { kind: 'LOADING' } : null),
    position: { status: gps.status, updatedAt: gps.updatedAt },
    progress: liveProgress,
    routeDistanceM: ready?.distanceM ?? 0,
    polylineLengthM: lengthM,
    nowMs: now,
  });

  const fetched = currentFetch?.state;
  const lines = fetched?.kind === 'READY' && liveProgress && ready && (status.kind === 'NEXT' || status.kind === 'NO_TOLL_AHEAD')
    ? tollLines(fetched.tolls, liveProgress, ready.distanceM, lengthM)
    : [];

  return { status, lines, retry };
}
