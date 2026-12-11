/**
 * Place-name lookup through OpenStreetMap Nominatim (free, no key).
 *
 * Usage policy (https://operations.osmfoundation.org/policies/nominatim/) is respected here:
 *  - the app is identified (User-Agent on native; browsers send their own Referer and forbid setting UA),
 *  - at most one request per second (requests are queued and spaced),
 *  - only runs when the driver presses Find/Search/Start (never as-you-type autocomplete),
 *  - results are cached so the same text is not asked twice.
 *
 * Kept free of expo/react-native imports so it can be tested in plain Node.
 */
export type PlaceSearchErrorCode = 'OFFLINE' | 'UNAVAILABLE' | 'RATE_LIMITED' | 'BAD_RESPONSE';

export class PlaceSearchError extends Error {
  code: PlaceSearchErrorCode;
  constructor(code: PlaceSearchErrorCode, message: string) {
    super(message);
    this.name = 'PlaceSearchError';
    this.code = code;
  }
}

export interface FoundPlace {
  lat: number;
  lng: number;
  displayName: string;
  city: string | null;
  state: string | null;
}

export interface PlaceSearchDeps {
  fetchImpl?: typeof fetch;
  /** Extra headers (e.g. a User-Agent on native). */
  headers?: Record<string, string>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
export const MIN_GAP_MS = 1100;
const TIMEOUT_MS = 12000;

const cache = new Map<string, FoundPlace | null>();
const inflight = new Map<string, Promise<FoundPlace | null>>();
let lastRequestAt = 0;
let queue: Promise<unknown> = Promise.resolve();

export function resetPlaceSearchState() {
  cache.clear();
  inflight.clear();
  lastRequestAt = 0;
  queue = Promise.resolve();
}

const normKey = (q: string) => q.trim().toLowerCase().replace(/\s+/g, ' ');

interface NominatimItem {
  lat?: string;
  lon?: string;
  display_name?: string;
  address?: Record<string, string>;
}

function parse(items: unknown): FoundPlace | null {
  if (!Array.isArray(items)) throw new PlaceSearchError('BAD_RESPONSE', 'Place search gave an unexpected answer. Please try again.');
  const it = items[0] as NominatimItem | undefined;
  if (!it) return null;
  const lat = Number(it.lat);
  const lng = Number(it.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const a = it.address ?? {};
  return {
    lat,
    lng,
    displayName: it.display_name ?? '',
    city: a.city || a.town || a.village || a.suburb || a.county || a.state_district || null,
    state: a.state || null,
  };
}

async function request(query: string, deps: PlaceSearchDeps): Promise<FoundPlace | null> {
  const doFetch = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  const wait = lastRequestAt + MIN_GAP_MS - now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = now();

  const url = `${NOMINATIM_URL}?format=jsonv2&limit=1&addressdetails=1&countrycodes=in&q=${encodeURIComponent(query)}`;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  let res: Response;
  try {
    res = await doFetch(url, { headers: { Accept: 'application/json', 'Accept-Language': 'en', ...(deps.headers ?? {}) }, signal: ctrl?.signal });
  } catch (e) {
    // fetch rejects for no internet, timeout, and a browser blocking the call (CORS / network policy).
    const aborted = e instanceof Error && e.name === 'AbortError';
    throw new PlaceSearchError(aborted ? 'UNAVAILABLE' : 'OFFLINE', aborted
      ? 'Place search is taking too long. Please try again in a moment.'
      : 'Could not reach the place search service. Check your internet connection and try again.');
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (res.status === 429 || res.status === 403) throw new PlaceSearchError('RATE_LIMITED', 'Place search is busy right now. Please wait a minute and try again.');
  if (!res.ok) throw new PlaceSearchError('UNAVAILABLE', 'Place search is not available right now. Please try again later.');
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new PlaceSearchError('BAD_RESPONSE', 'Place search gave an unexpected answer. Please try again.');
  }
  return parse(body);
}

/** Finds one place by name. Resolves null when nothing matches; throws PlaceSearchError when the lookup itself fails. */
export function searchPlace(query: string, deps: PlaceSearchDeps = {}): Promise<FoundPlace | null> {
  const key = normKey(query);
  if (key.length < 3) return Promise.resolve(null);
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
  const running = inflight.get(key);
  if (running) return running;

  // Serialise through one queue so concurrent searches are spaced by MIN_GAP_MS.
  const p = queue.then(() => request(key, deps)).then((r) => {
    cache.set(key, r); // failures are not cached, so a retry really retries
    return r;
  });
  queue = p.catch(() => undefined);
  inflight.set(key, p);
  const clear = () => { inflight.delete(key); };
  p.then(clear, clear);
  return p;
}

/** Message to show the driver for any error thrown by a place lookup. */
export function placeSearchMessage(e: unknown): string {
  if (e instanceof PlaceSearchError) return e.message;
  return 'Place search failed. Check your internet connection or use GPS instead.';
}
