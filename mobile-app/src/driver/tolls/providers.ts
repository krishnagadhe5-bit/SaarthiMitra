import { tollDataStatus, tollProxyBaseUrl, tollSource } from '../config/services';
import type { ProviderToll, TruckRoute } from '../routing/types';
import { TollDataError, type TollDataProvider, type TollFetchResult } from './types';

/**
 * HERE: the tolls come back with the truck route itself (`return=tolls` on the same HERE request), so they
 * belong to exactly that route. Nothing extra is requested here.
 */
export const hereTollProvider: TollDataProvider = {
  id: 'here',
  name: 'HERE',
  isConfigured: () => tollSource() === 'here' && tollDataStatus().configured,
  missingConfiguration: () => tollDataStatus().missing,
  async tollsForRoute(route: TruckRoute): Promise<TollFetchResult> {
    if (route.providerId !== 'here' || route.tolls === undefined) {
      throw new TollDataError('NOT_REQUESTED', 'This route was calculated without toll data. Recalculate the route to load toll plazas.');
    }
    return { source: { id: 'here', name: 'HERE' }, tolls: route.tolls };
  },
};

interface ProxyToll { id?: unknown; name?: unknown; lat?: unknown; lng?: unknown }
interface ProxyAnswer { source?: unknown; tolls?: unknown }

/** Reads the toll service's answer. Entries without a name or a position are dropped, never filled in. */
export function parseProxyAnswer(body: unknown): TollFetchResult {
  const b = (body ?? {}) as ProxyAnswer;
  if (typeof b.source !== 'string' || !b.source.trim() || !Array.isArray(b.tolls)) {
    throw new TollDataError('BAD_RESPONSE', 'The toll-data service returned an unreadable answer.');
  }
  const tolls: ProviderToll[] = [];
  for (const raw of b.tolls as ProxyToll[]) {
    const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
    const lat = raw?.lat;
    const lng = raw?.lng;
    if (!name || typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const id = typeof raw.id === 'string' && raw.id ? raw.id : `${name}:${lat.toFixed(5)},${lng.toFixed(5)}`;
    tolls.push({ id: `proxy:${id}`, name, location: { lat, lng } });
  }
  return { source: { id: 'proxy', name: b.source.trim() }, tolls };
}

const TIMEOUT_MS = 15000;

/**
 * Your own toll-data service (see README "Upcoming toll plaza"). It receives the active route's geometry and
 * must answer with the toll plazas on THAT route. The app still checks every toll against the route line.
 */
export const proxyTollProvider: TollDataProvider = {
  id: 'proxy',
  name: 'Toll-data service',
  isConfigured: () => tollSource() === 'proxy' && tollDataStatus().configured,
  missingConfiguration: () => tollDataStatus().missing,
  async tollsForRoute(route: TruckRoute): Promise<TollFetchResult> {
    if (!proxyTollProvider.isConfigured()) throw new TollDataError('NOT_CONFIGURED', tollDataStatus().missing);
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
    let res: Response;
    try {
      res = await fetch(`${tollProxyBaseUrl()}/tolls/route`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          polyline: route.encodedPolyline,
          polylineFormat: 'here-flexible-polyline',
          distanceM: route.distanceM,
          origin: route.origin,
          destination: route.destination,
          routeProvider: route.providerId,
        }),
        signal: controller?.signal,
      });
    } catch {
      throw new TollDataError('NETWORK', 'Could not reach the toll-data service. Check your internet connection.');
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (res.status === 401 || res.status === 403) throw new TollDataError('REJECTED', 'The toll-data service rejected the request.');
    if (!res.ok) throw new TollDataError('REJECTED', 'The toll-data service could not provide tolls for this route.');
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new TollDataError('BAD_RESPONSE', 'The toll-data service returned an unreadable answer.');
    }
    return parseProxyAnswer(body);
  },
};

/**
 * The toll-data source chosen by EXPO_PUBLIC_TOLL_DATA_PROVIDER, or null. There is deliberately no fallback: if
 * the chosen source is not configured or fails, the app says "Toll information unavailable" instead of quietly
 * switching to a different, possibly less reliable, source.
 */
export function activeTollProvider(): TollDataProvider | null {
  const source = tollSource();
  const p = source === 'here' ? hereTollProvider : source === 'proxy' ? proxyTollProvider : null;
  return p && p.isConfigured() ? p : null;
}
