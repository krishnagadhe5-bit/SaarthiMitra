/**
 * Client for the public Overpass API (OpenStreetMap data, no key, no account, no billing).
 * https://wiki.openstreetmap.org/wiki/Overpass_API
 *
 * The public servers are run by volunteers and are often busy, so:
 *  - several servers are tried in turn, starting with the one that last answered (EXPO_PUBLIC_OVERPASS_URL
 *    replaces the list, e.g. with your own Overpass instance later);
 *  - an answer only counts if it is JSON with an `elements` list: some servers reply "200 OK" with an HTML
 *    error page when their database is down, and that is treated as a failure;
 *  - each server gets a time limit, and one search gives up after a total time limit;
 *  - when every server is busy or rate-limits us, the app waits before asking again (exponential back-off,
 *    as the servers ask), instead of sending more requests;
 *  - identical queries running at the same time share one request.
 * Nothing here is unlimited: when no server can answer, the caller gets a clear error, never fake data.
 */
import { ApiError } from '../api/errors';
import { overpassEndpoints } from '../config/services';

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/** Time allowed to one server. The query itself asks the server to stop after 25 s. */
const PER_SERVER_MS = 30_000;
/** Time allowed to one search across all servers (busy servers usually refuse within a second). */
const TOTAL_MS = 70_000;
const BACKOFF_START_S = 15;
const BACKOFF_MAX_S = 120;

let preferred: string | null = null;
let backoffUntil = 0;
let backoffS = 0;
const inFlight = new Map<string, Promise<OsmElement[]>>();

type Outcome = 'busy' | 'down' | 'timeout' | 'network';

export const placesError = {
  unreachable: () => new ApiError('Could not reach the OpenStreetMap place search. Check your internet connection and try again.', 0, 'PLACES_UNREACHABLE', undefined, true),
  busy: (waitS: number) => new ApiError(
    `The free OpenStreetMap place search is busy right now. Please try again in about ${waitS} seconds.`, 429, 'PLACES_BUSY', { retryAfterSeconds: waitS },
  ),
  timeout: () => new ApiError('The OpenStreetMap place search took too long to answer. Try again, or choose a shorter distance.', 504, 'PLACES_TIMEOUT'),
  down: () => new ApiError('The OpenStreetMap place search is not available at the moment. Please try again in a few minutes.', 503, 'PLACES_UNAVAILABLE'),
};

/** Seconds left before the app may ask the servers again after they were busy (0 = may ask now). */
export const backoffRemainingS = (): number => Math.max(0, Math.ceil((backoffUntil - Date.now()) / 1000));

/** Tests only: forget which server answered last and any back-off. */
export function resetOverpassState(): void {
  preferred = null;
  backoffUntil = 0;
  backoffS = 0;
  inFlight.clear();
}

async function askServer(url: string, query: string, timeLeftMs: number): Promise<OsmElement[] | Outcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(PER_SERVER_MS, timeLeftMs));
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': 'SaarthiMitra-driver-app/1.0' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) return 'busy';
    if (!res.ok) return 'down';
    let json: { elements?: unknown; remark?: string };
    try {
      json = (await res.json()) as { elements?: unknown; remark?: string };
    } catch {
      return 'down'; // "200 OK" with an HTML error page
    }
    if (!Array.isArray(json.elements)) return 'down';
    // The server stopped the query (timeout or memory) and the list may be incomplete: try another server.
    if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) return /timed out/i.test(json.remark) ? 'timeout' : 'busy';
    return json.elements as OsmElement[];
  } catch {
    return controller.signal.aborted ? 'timeout' : 'network';
  } finally {
    clearTimeout(timer);
  }
}

async function run(query: string): Promise<OsmElement[]> {
  const wait = backoffRemainingS();
  if (wait > 0) throw placesError.busy(wait);
  const all = overpassEndpoints();
  const order = preferred && all.includes(preferred) ? [preferred, ...all.filter((u) => u !== preferred)] : all;
  const started = Date.now();
  const seen: Outcome[] = [];
  for (const url of order) {
    const left = TOTAL_MS - (Date.now() - started);
    if (left < 3000) break;
    const r = await askServer(url, query, left);
    if (Array.isArray(r)) {
      preferred = url;
      backoffS = 0;
      return r;
    }
    seen.push(r);
    if (__DEV__) console.warn(`[overpass] ${url}: ${r}`);
  }
  if (seen.length && seen.every((o) => o === 'network')) throw placesError.unreachable();
  if (seen.includes('busy')) {
    backoffS = Math.min(backoffS ? backoffS * 2 : BACKOFF_START_S, BACKOFF_MAX_S);
    backoffUntil = Date.now() + backoffS * 1000;
    throw placesError.busy(backoffS);
  }
  if (seen.includes('timeout') || !seen.length) throw placesError.timeout();
  throw placesError.down();
}

/** Runs an Overpass QL query. The same query already running is shared, not sent twice. */
export function overpassQuery(query: string): Promise<OsmElement[]> {
  const running = inFlight.get(query);
  if (running) return running;
  const p = run(query).finally(() => inFlight.delete(query));
  inFlight.set(query, p);
  return p;
}
