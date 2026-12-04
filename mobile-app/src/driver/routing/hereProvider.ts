import { hereApiKey, hereRoutingBaseUrl, hereStatus } from '../config/services';
import { RoutingError, type ProviderToll, type RouteNotice, type RouteRequest, type TruckRoute, type TruckRoutingProvider } from './types';
import { decodePolyline, encodePolyline } from './flexiblePolyline';
import type { GeoPoint } from '../types';

/**
 * HERE Routing API v8 with transportMode=truck. HERE takes the truck's height, width, length, weight, axle
 * count and trailers into account and reports the restrictions it knows about. Coverage of Indian road
 * restrictions is not complete, so the app always tells the driver to check signs (see TRUCK_ROUTE_DISCLAIMER).
 *
 * Units sent to HERE: height / width / length in centimetres, weights in kilograms.
 */
interface HereNotice { title?: string; code?: string; severity?: string }
interface HereTollLocation { name?: string; location?: { lat?: number; lng?: number } }
interface HereToll { tollSystem?: string; tollCollectionLocations?: HereTollLocation[]; fares?: { id?: string; name?: string }[] }
interface HereSection { polyline?: string; summary?: { duration?: number; length?: number }; notices?: HereNotice[]; tolls?: HereToll[] }
interface HereResponse { routes?: { sections?: HereSection[]; notices?: HereNotice[] }[]; notices?: HereNotice[] }

const toNotice = (n: HereNotice): RouteNotice => ({
  code: n.code ?? 'unknown',
  title: n.title ?? n.code ?? 'Route notice',
  severity: n.severity === 'critical' ? 'critical' : 'info',
});

export function buildRouteUrl(req: RouteRequest, baseUrl: string = hereRoutingBaseUrl(), apiKey: string = hereApiKey()): string {
  const v = req.vehicle;
  const q: [string, string][] = [
    ['transportMode', 'truck'],
    ['origin', `${req.origin.lat},${req.origin.lng}`],
    ['destination', `${req.destination.lat},${req.destination.lng}`],
    ['return', req.includeTolls ? 'polyline,summary,tolls' : 'polyline,summary'],
    ['vehicle[height]', String(Math.round(v.heightM * 100))],
    ['vehicle[width]', String(Math.round(v.widthM * 100))],
    ['vehicle[length]', String(Math.round(v.lengthM * 100))],
    ['vehicle[grossWeight]', String(v.grossWeightKg)],
    ['vehicle[axleCount]', String(v.axleCount)],
    ['vehicle[trailerCount]', String(v.trailerCount)],
  ];
  if (v.weightPerAxleKg != null) q.push(['vehicle[weightPerAxle]', String(v.weightPerAxleKg)]);
  if (req.includeTolls) q.push(['currency', 'INR']);
  if (apiKey) q.push(['apiKey', apiKey]);
  return `${baseUrl}/routes?${q.map(([k, val]) => `${encodeURIComponent(k)}=${encodeURIComponent(val)}`).join('&')}`;
}

/**
 * Toll collection points HERE attached to a section. Only points with both a name and a position are kept:
 * a toll without a location cannot be placed on the route, and one without a name is never given an invented one.
 */
export function hereTollsOf(section: HereSection): ProviderToll[] {
  const out: ProviderToll[] = [];
  for (const t of section.tolls ?? []) {
    for (const c of t.tollCollectionLocations ?? []) {
      const lat = c.location?.lat;
      const lng = c.location?.lng;
      const name = (c.name ?? '').trim();
      if (!name || typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      out.push({ id: `here:${name}:${lat.toFixed(5)},${lng.toFixed(5)}`, name, location: { lat, lng } });
    }
  }
  return out;
}

/** Turns HERE's answer into a TruckRoute, or throws a RoutingError that explains what happened. */
export function parseHereResponse(json: HereResponse, req: RouteRequest, now: Date = new Date()): TruckRoute {
  const route = json.routes?.[0];
  const sections = route?.sections ?? [];
  if (!route || sections.length === 0) throw new RoutingError('NO_ROUTE', 'No truck route could be found between these places for your truck.');

  const points: GeoPoint[] = [];
  let distanceM = 0;
  let durationS = 0;
  const notices: RouteNotice[] = [];
  const tolls: ProviderToll[] = [];
  for (const s of sections) {
    if (!s.polyline || s.summary?.length == null || s.summary?.duration == null) throw new RoutingError('BAD_RESPONSE', 'The routing service returned an incomplete route.');
    const part = decodePolyline(s.polyline);
    if (points.length && part.length) part.shift(); // sections share their joining point
    points.push(...part);
    distanceM += s.summary.length;
    durationS += s.summary.duration;
    (s.notices ?? []).forEach((n) => notices.push(toNotice(n)));
    tolls.push(...hereTollsOf(s));
  }
  (route.notices ?? json.notices ?? []).forEach((n) => notices.push(toNotice(n)));
  if (points.length < 2 || distanceM <= 0) throw new RoutingError('BAD_RESPONSE', 'The routing service returned an empty route.');

  const unique = notices.filter((n, i) => notices.findIndex((m) => m.code === n.code && m.title === n.title) === i);
  return {
    providerId: 'here', providerName: 'HERE', encodedPolyline: encodePolyline(points), distanceM, durationS, notices: unique,
    origin: req.origin, destination: req.destination, calculatedAt: now.toISOString(),
    ...(req.includeTolls ? { tolls } : {}),
  };
}

export const hereProvider: TruckRoutingProvider = {
  id: 'here',
  name: 'HERE',
  isConfigured: () => hereStatus().configured,
  missingConfiguration: () => hereStatus().missing,
  async calculate(req) {
    if (!hereStatus().configured) throw new RoutingError('NOT_CONFIGURED', hereStatus().missing);
    let res: Response;
    try {
      res = await fetch(buildRouteUrl(req), { headers: { Accept: 'application/json' } });
    } catch {
      throw new RoutingError('NETWORK', 'Could not reach the truck routing service. Check your internet connection.');
    }
    if (res.status === 401 || res.status === 403) throw new RoutingError('REJECTED', 'The truck routing service rejected the request. Its key may be wrong, restricted or out of quota.');
    if (res.status === 429) throw new RoutingError('REJECTED', 'The truck routing service is over its usage limit. Try again later.');
    if (!res.ok) {
      let detail = '';
      try {
        const body = (await res.json()) as { title?: string; cause?: string };
        detail = body.cause || body.title || '';
      } catch {
        /* no readable body */
      }
      throw new RoutingError('REJECTED', `The truck routing service could not calculate this route${detail ? `: ${detail}` : ''}.`);
    }
    let json: HereResponse;
    try {
      json = (await res.json()) as HereResponse;
    } catch {
      throw new RoutingError('BAD_RESPONSE', 'The truck routing service returned an unreadable answer.');
    }
    return parseHereResponse(json, req);
  },
};
