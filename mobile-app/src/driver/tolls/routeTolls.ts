import type { GeoPoint } from '../types';
import type { ProviderToll } from '../routing/types';
import { projectOnRoute } from '../routing/routeProgress';
import type { RouteToll, TollSourceInfo } from './types';

/**
 * Pure logic for placing toll plazas on the route and finding the next one. No network, no React.
 *
 * Accuracy rules (product requirement):
 *  - A toll counts only if its reported position lies ON the route line (within MAX_TOLL_OFFSET_M). A toll on a
 *    parallel highway or an alternative route is dropped even if it is near the truck.
 *  - Order and "passed" are decided by progress ALONG the route, never by straight-line nearness.
 *  - A toll is passed only once the truck's route progress is PASS_MARGIN_M beyond it.
 */
export const MAX_TOLL_OFFSET_M = 200;
/** The same plaza reported twice (two fares, two directions) within this stretch of route is shown once. */
export const DUPLICATE_WITHIN_M = 1500;
export const PASS_MARGIN_M = 100;
/** Further than this from the route line, the truck's progress is not trusted (it has left the route). */
export const OFF_ROUTE_M = 500;
/** Only positions this close to the line move the "furthest progress" mark (protects against GPS jumps). */
export const CONFIDENT_ON_ROUTE_M = 150;
/** A GPS fix older than this is not used for live distances. */
export const STALE_POSITION_MS = 2 * 60 * 1000;

const normalise = (name: string): string => name.toLowerCase().replace(/toll\s*plaza|toll|plaza|naka/g, '').replace(/[^a-z0-9ऀ-ॿ]+/g, '');

export interface MatchResult {
  tolls: RouteToll[];
  /** Tolls the source returned that do not lie on this route line (not shown). */
  droppedOffRoute: number;
  droppedDuplicates: number;
}

/** Places reported tolls on the route line, drops those not on it and duplicates, and sorts them in driving order. */
export function matchTollsToRoute(points: GeoPoint[], reported: ProviderToll[], maxOffsetM = MAX_TOLL_OFFSET_M): MatchResult {
  if (points.length < 2) return { tolls: [], droppedOffRoute: reported.length, droppedDuplicates: 0 };
  const placed: RouteToll[] = [];
  let droppedOffRoute = 0;
  for (const t of reported) {
    const p = projectOnRoute(points, t.location);
    if (p.offM > maxOffsetM) {
      droppedOffRoute++;
      continue;
    }
    placed.push({ id: t.id, name: t.name, location: t.location, alongM: p.alongM, offsetM: p.offM });
  }
  placed.sort((a, b) => a.alongM - b.alongM);
  const out: RouteToll[] = [];
  let droppedDuplicates = 0;
  for (const t of placed) {
    const dup = out.find((o) => o.id === t.id || (normalise(o.name) === normalise(t.name) && Math.abs(o.alongM - t.alongM) <= DUPLICATE_WITHIN_M));
    if (dup) {
      droppedDuplicates++;
      if (t.offsetM < dup.offsetM) Object.assign(dup, t); // keep the report that sits closest to the road
      continue;
    }
    out.push({ ...t });
  }
  return { tolls: out, droppedOffRoute, droppedDuplicates };
}

/** The truck's tracked progress along the current route. */
export interface Progress {
  /** Key of the route this progress belongs to; progress is reset when the route changes. */
  routeKey: string;
  alongM: number;
  offM: number;
  /** Furthest confident progress so far: tolls before it stay passed even if GPS jumps back a little. */
  maxAlongM: number;
}

/** Advances the tracked progress with a new GPS fix (pure; returns a new object). */
export function advanceProgress(prev: Progress | null, routeKey: string, points: GeoPoint[], position: GeoPoint): Progress {
  const same = prev && prev.routeKey === routeKey ? prev : null;
  const p = projectOnRoute(points, position, same?.alongM ?? null);
  const confident = p.offM <= CONFIDENT_ON_ROUTE_M;
  return { routeKey, alongM: p.alongM, offM: p.offM, maxAlongM: confident ? Math.max(same?.maxAlongM ?? 0, p.alongM) : same?.maxAlongM ?? 0 };
}

export interface TollLine {
  toll: RouteToll;
  passed: boolean;
  /** Distance still to drive to this toll along the route, metres (null for passed tolls). */
  remainingM: number | null;
}

/** Every toll on the route with passed / remaining distance for the given progress. */
export function tollLines(tolls: RouteToll[], progress: Progress, routeDistanceM: number, polylineLengthM: number): TollLine[] {
  const scale = polylineLengthM > 0 && routeDistanceM > 0 ? routeDistanceM / polylineLengthM : 1;
  const reached = Math.max(progress.alongM, progress.maxAlongM);
  return tolls.map((toll) => {
    const passed = reached >= toll.alongM + PASS_MARGIN_M;
    return { toll, passed, remainingM: passed ? null : Math.max(0, toll.alongM - progress.alongM) * scale };
  });
}

export type TollFetchState =
  | { kind: 'LOADING' }
  | { kind: 'ERROR'; message: string }
  | { kind: 'READY'; source: TollSourceInfo; tolls: RouteToll[]; droppedOffRoute: number };

export interface TollStatusInput {
  hasJourney: boolean;
  /** null = configured; otherwise what is missing. */
  missingConfiguration: string | null;
  /** null when a truck route is ready; otherwise why there is no route. */
  routeProblem: string | null;
  routeLoading: boolean;
  fetch: TollFetchState | null;
  position: { status: 'idle' | 'starting' | 'ok' | 'denied' | 'unavailable'; updatedAt: number | null };
  progress: Progress | null;
  routeDistanceM: number;
  polylineLengthM: number;
  nowMs: number;
}

export type TollStatus =
  | { kind: 'NO_JOURNEY' }
  | { kind: 'LOADING' }
  | { kind: 'UNAVAILABLE'; reason: string }
  /** `lastKnownNext` is the next toll by the last good reading: its name may be shown, never a distance. */
  | { kind: 'WAITING_FOR_LOCATION'; reason: string; source: TollSourceInfo; total: number; lastKnownNext: RouteToll | null }
  | { kind: 'OFF_ROUTE'; source: TollSourceInfo; total: number }
  | { kind: 'NO_TOLL_AHEAD'; source: TollSourceInfo; total: number }
  | { kind: 'NEXT'; toll: RouteToll; remainingM: number; following: RouteToll | null; aheadCount: number; source: TollSourceInfo; total: number; positionAt: number };

/** Decides what the Upcoming Toll Plaza card shows. Every non-NEXT state shows no toll name or distance. */
export function tollStatus(i: TollStatusInput): TollStatus {
  if (!i.hasJourney) return { kind: 'NO_JOURNEY' };
  if (i.missingConfiguration) return { kind: 'UNAVAILABLE', reason: i.missingConfiguration };
  if (i.routeProblem) return i.routeLoading ? { kind: 'LOADING' } : { kind: 'UNAVAILABLE', reason: i.routeProblem };
  if (!i.fetch || i.fetch.kind === 'LOADING') return { kind: 'LOADING' };
  if (i.fetch.kind === 'ERROR') return { kind: 'UNAVAILABLE', reason: i.fetch.message };
  const { source, tolls } = i.fetch;
  const total = tolls.length;
  if (i.position.status === 'denied') return { kind: 'WAITING_FOR_LOCATION', reason: 'Location permission is off. Allow location for this app to track the next toll.', source, total, lastKnownNext: null };
  const fresh = i.position.status === 'ok' && i.position.updatedAt != null && i.nowMs - i.position.updatedAt <= STALE_POSITION_MS;
  if (!fresh || !i.progress) {
    const lastKnownNext = i.progress && i.progress.offM <= OFF_ROUTE_M ? tollLines(tolls, i.progress, i.routeDistanceM, i.polylineLengthM).find((l) => !l.passed)?.toll ?? null : null;
    return { kind: 'WAITING_FOR_LOCATION', reason: i.position.status === 'unavailable' ? 'GPS is not available right now.' : 'No recent GPS reading.', source, total, lastKnownNext };
  }
  if (i.progress.offM > OFF_ROUTE_M) return { kind: 'OFF_ROUTE', source, total };
  const ahead = tollLines(tolls, i.progress, i.routeDistanceM, i.polylineLengthM).filter((l) => !l.passed);
  if (!ahead.length) return { kind: 'NO_TOLL_AHEAD', source, total };
  return { kind: 'NEXT', toll: ahead[0].toll, remainingM: ahead[0].remainingM ?? 0, following: ahead[1]?.toll ?? null, aheadCount: ahead.length, source, total, positionAt: i.position.updatedAt ?? i.nowMs };
}
