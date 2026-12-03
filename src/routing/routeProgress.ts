import type { GeoPoint } from '../types';

const EARTH_M = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function distanceM(a: GeoPoint, b: GeoPoint): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(h));
}

/** Length of a polyline in metres. */
export function polylineLengthM(points: GeoPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distanceM(points[i - 1], points[i]);
  return total;
}

export interface RouteProgress {
  /** Distance still to travel along the route, in metres (scaled to the provider's route distance). */
  remainingM: number;
  /** Driving time still needed, in seconds, in proportion to the provider's estimate for the whole route. */
  remainingS: number;
  /** Estimated arrival, epoch ms. */
  etaMs: number;
  /** How far the position is from the route line, in metres. */
  offRouteM: number;
  /** 0 at the start of the route, 1 at the destination. */
  fraction: number;
}

export interface RouteProjection {
  /** Distance along the route line from its start to the snapped point, in metres of the polyline. */
  alongM: number;
  /** Distance from the position to the route line, in metres. */
  offM: number;
  /** Total length of the polyline in metres. */
  lengthM: number;
}

/** Two snaps whose distance from the line differs by less than this are treated as equally close. */
const TIE_M = 30;

/**
 * Snaps a position onto a route line. Where the route passes the same place twice (a loop, or the two sides of
 * a flyover), several segments can be about equally close; then the one nearest to `hintAlongM` (the previous
 * snap) wins, so progress follows the direction of travel instead of jumping between the two passes.
 */
export function projectOnRoute(points: GeoPoint[], position: GeoPoint, hintAlongM?: number | null): RouteProjection {
  const candidates: { off: number; along: number }[] = [];
  let walked = 0;
  // Flat-earth projection per segment is accurate enough over a few km.
  const cosLat = Math.cos(rad(position.lat));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const segM = distanceM(a, b);
    const dx = rad(b.lng - a.lng) * cosLat * EARTH_M;
    const dy = rad(b.lat - a.lat) * EARTH_M;
    const px = rad(position.lng - a.lng) * cosLat * EARTH_M;
    const py = rad(position.lat - a.lat) * EARTH_M;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
    candidates.push({ off: Math.hypot(px - t * dx, py - t * dy), along: walked + t * segM });
    walked += segM;
  }
  if (!candidates.length) return { alongM: 0, offM: points.length ? distanceM(points[0], position) : Infinity, lengthM: 0 };
  const bestOff = Math.min(...candidates.map((c) => c.off));
  const close = candidates.filter((c) => c.off <= bestOff + TIE_M);
  let pick = close[0];
  if (hintAlongM != null && close.length > 1) {
    for (const c of close) if (Math.abs(c.along - hintAlongM) < Math.abs(pick.along - hintAlongM)) pick = c;
  } else {
    for (const c of close) if (c.off < pick.off) pick = c;
  }
  return { alongM: pick.along, offM: pick.off, lengthM: walked };
}

/**
 * Where a GPS position is on a route, and what is left. Uses only the route and the position: the remaining
 * distance and time are the provider's own totals, apportioned by how far along the route the truck is.
 * It does not know about traffic ahead, so it is an estimate and is labelled as one.
 */
export function progressOnRoute(points: GeoPoint[], routeDistanceM: number, routeDurationS: number, position: GeoPoint, nowMs: number): RouteProgress | null {
  if (points.length < 2 || routeDistanceM <= 0) return null;
  const lengthM = polylineLengthM(points);
  if (lengthM <= 0) return null;

  const { alongM: bestAlong, offM: bestOff } = projectOnRoute(points, position);
  const fraction = Math.max(0, Math.min(1, bestAlong / lengthM));
  const remainingFraction = 1 - fraction;
  const remainingS = routeDurationS * remainingFraction;
  return {
    remainingM: routeDistanceM * remainingFraction,
    remainingS,
    etaMs: nowMs + remainingS * 1000,
    offRouteM: bestOff,
    fraction,
  };
}

/** Up to `count` evenly spaced points along the route (excluding the ends), for passing a route's shape to other apps. */
export function sampleWaypoints(points: GeoPoint[], count: number): GeoPoint[] {
  if (points.length < 3 || count <= 0) return [];
  const out: GeoPoint[] = [];
  for (let i = 1; i <= count; i++) {
    const idx = Math.round((i * (points.length - 1)) / (count + 1));
    if (idx > 0 && idx < points.length - 1) out.push(points[idx]);
  }
  return out;
}

/** Smallest region containing all points, with a margin. */
export function regionFor(points: GeoPoint[], margin = 1.3): { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number } | null {
  if (!points.length) return null;
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * margin, 0.01),
    longitudeDelta: Math.max((maxLng - minLng) * margin, 0.01),
  };
}

/** Distance in km for display: "850 m" under 1 km, otherwise "12.4 km" / "180 km". */
export function formatRemaining(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  const km = m / 1000;
  return km < 100 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}
