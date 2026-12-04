import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { repositories } from '../data';
import { decodePolyline } from '../routing/flexiblePolyline';
import { activeTruckRouting, truckRoutingMissingConfiguration } from '../routing/registry';
import { calculateAndStoreRoute, onRouteCalculated } from '../routing/routeService';
import { progressOnRoute, type RouteProgress } from '../routing/routeProgress';
import { RoutingError, TRUCK_ROUTE_UNAVAILABLE, type TruckRoute } from '../routing/types';
import { routingProfileOf } from '../utils/truckProfile';
import { useNow } from './useNow';
import type { GeoPoint, Truck } from '../types';
import type { Journey } from '../types/logs';

/**
 * Everything the journey screens need to know about the route, as one of these states.
 * A route only exists in READY, and only ever comes from the truck-routing provider.
 */
export type RouteState =
  | { kind: 'NO_JOURNEY' }
  | { kind: 'NO_COORDINATES' }
  | { kind: 'NEEDS_TRUCK_PROFILE'; missing: string[] }
  | { kind: 'TRUCK_ROUTING_UNAVAILABLE'; message: string; missingConfiguration: string }
  | { kind: 'LOADING' }
  | { kind: 'ERROR'; message: string }
  | { kind: 'READY'; route: TruckRoute };

export interface JourneyRoute {
  state: RouteState;
  truck: Truck | null;
  /** Route geometry (empty unless READY). */
  points: GeoPoint[];
  /** Remaining distance / ETA, only when there is a route AND a real GPS position. */
  progress: RouteProgress | null;
  /** A problem with the latest refresh while an older route is still shown. */
  warning: string | null;
  /** Calculate the route again (e.g. after "Retry"). */
  refresh: () => void;
}

const REROUTE_AFTER_OFF_ROUTE_M = 1000;
const MIN_SECONDS_BETWEEN_CALCULATIONS = 60;

/**
 * Loads (or calculates) the truck route of the active journey and tracks the truck's progress along it.
 * The route is calculated for the journey's start and destination with the truck's size and weight. If the
 * truck leaves the route by more than 1 km, a new route is calculated from the current position (at most once
 * a minute). Nothing is invented: without a provider, a truck profile or coordinates there is simply no route.
 */
export function useJourneyRoute(userId: string | null, journey: Journey | null, position: GeoPoint | null): JourneyRoute {
  const now = useNow(30000);
  const [truck, setTruck] = useState<Truck | null>(null);
  const [route, setRoute] = useState<{ journeyId: string; route: TruckRoute } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const lastCalculatedAt = useRef(0);

  const journeyId = journey?.id ?? null;
  const truckId = journey?.truckId ?? null;

  // The truck the journey was started with (its size and weight decide the route).
  useEffect(() => {
    let cancelled = false;
    api.trucks().then((list) => {
      if (!cancelled) setTruck(list.find((t) => t.id === truckId) ?? list.find((t) => t.isPrimary) ?? list[0] ?? null);
    }).catch(() => {
      if (!cancelled) setTruck(null);
    });
    return () => {
      cancelled = true;
    };
  }, [truckId]);

  const { profile, missing } = useMemo(() => routingProfileOf(truck), [truck]);
  const provider = activeTruckRouting();
  const destination = journey?.destinationPoint ?? null;
  const origin = journey?.originPoint ?? null;

  const calculate = useCallback(async (from: GeoPoint) => {
    if (!userId || !journeyId || !destination || !profile || busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      await calculateAndStoreRoute({ userId, journeyId, origin: from, destination, vehicle: profile });
      lastCalculatedAt.current = Date.now();
      setError(null);
    } catch (e) {
      setError(e instanceof RoutingError || e instanceof Error ? e.message : 'The route could not be calculated.');
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [userId, journeyId, destination, profile]);

  // Use the route stored with the journey; calculate one only when there is none yet.
  useEffect(() => {
    if (!userId || !journeyId || !destination || !origin || !profile || !provider) return undefined;
    let cancelled = false;
    (async () => {
      const cached = await repositories.route.get(userId, journeyId);
      if (cancelled) return;
      if (cached) setRoute({ journeyId, route: cached });
      else await calculate(origin);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, journeyId, destination, origin, profile, provider, calculate]);

  // Other screens may calculate the route; pick up the result.
  useEffect(() => onRouteCalculated((id, r) => setRoute((cur) => (id === journeyId || cur?.journeyId === id ? { journeyId: id, route: r } : cur))), [journeyId]);

  const current = route && route.journeyId === journeyId ? route.route : null;
  const points = useMemo(() => {
    if (!current) return [];
    try {
      return decodePolyline(current.encodedPolyline);
    } catch {
      return [];
    }
  }, [current]);

  const progress = useMemo(
    () => (current && position && points.length > 1 ? progressOnRoute(points, current.distanceM, current.durationS, position, now) : null),
    [current, position, points, now],
  );

  // Left the route by more than 1 km: calculate a new route from where the truck is now.
  const offRoute = progress?.offRouteM ?? 0;
  useEffect(() => {
    if (!position || offRoute < REROUTE_AFTER_OFF_ROUTE_M) return;
    if ((Date.now() - lastCalculatedAt.current) / 1000 < MIN_SECONDS_BETWEEN_CALCULATIONS) return;
    calculate(position);
  }, [offRoute, position, calculate]);

  const refresh = useCallback(() => {
    setError(null);
    const from = position ?? origin;
    if (from) calculate(from);
  }, [calculate, position, origin]);

  let state: RouteState;
  if (!journey) state = { kind: 'NO_JOURNEY' };
  else if (!origin || !destination) state = { kind: 'NO_COORDINATES' };
  else if (!profile) state = { kind: 'NEEDS_TRUCK_PROFILE', missing };
  else if (!provider) state = { kind: 'TRUCK_ROUTING_UNAVAILABLE', message: TRUCK_ROUTE_UNAVAILABLE, missingConfiguration: truckRoutingMissingConfiguration() };
  else if (current) state = { kind: 'READY', route: current };
  else if (error && !loading) state = { kind: 'ERROR', message: error };
  else state = { kind: 'LOADING' };

  return { state, truck, points, progress, warning: current ? error : null, refresh };
}
