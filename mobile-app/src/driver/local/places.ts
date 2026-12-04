/**
 * Real nearby places from OpenStreetMap, via the public Overpass API (no key needed).
 *
 * Honest limits of this data source:
 *  - Coverage depends on what OpenStreetMap contributors have mapped; many places have no phone number.
 *  - Nothing here says whether a place is open, available, has stock, or what it charges. Those fields are
 *    left empty (never invented). Ratings do not exist in OpenStreetMap.
 *  - Places are NOT verified by SaarthiMitra.
 *
 * Privacy: the search area (the driver's coordinates) is sent to the Overpass service to run the query.
 */
import { ApiError } from '../api/errors';
import type { FoodPlace, GeoPoint, Provider } from '../types';
import { haversineKm, round1 } from './geo';

export type PlaceKind = 'MECHANIC' | 'TYRE_SHOP' | 'FOOD';

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

const SELECTORS: Record<PlaceKind, string[]> = {
  MECHANIC: ['["shop"="car_repair"]', '["shop"="truck_repair"]', '["craft"="car_repair"]'],
  TYRE_SHOP: ['["shop"="tyres"]'],
  FOOD: ['["amenity"~"^(restaurant|fast_food|food_court)$"]'],
};

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const cache = new Map<string, { at: number; items: (Provider | FoodPlace)[] }>();
const TTL_MS = 10 * 60 * 1000;

const NETWORK_ERROR = () => new ApiError(
  'Could not reach the place-search service (OpenStreetMap). Check your internet connection and try again.', 0, 'PLACES_UNREACHABLE', undefined, true,
);

async function runQuery(query: string): Promise<OsmElement[]> {
  let lastError: unknown = null;
  for (const url of ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status}`);
        continue;
      }
      const json = (await res.json()) as { elements?: OsmElement[] };
      return json.elements ?? [];
    } catch (e) {
      lastError = e;
    } finally {
      clearTimeout(timer);
    }
  }
  if (__DEV__) console.warn('[places] OpenStreetMap query failed:', lastError instanceof Error ? lastError.message : lastError);
  throw NETWORK_ERROR();
}

const phoneOf = (t: Record<string, string>) => t.phone || t['contact:phone'] || t.mobile || t['contact:mobile'] || null;
const firstPhone = (p: string | null) => (p ? p.split(';')[0].trim() : null);

function addressOf(t: Record<string, string>): string | null {
  if (t['addr:full']) return t['addr:full'];
  const parts = [t['addr:housenumber'], t['addr:street'], t['addr:suburb'] || t['addr:neighbourhood'], t['addr:city'] || t['addr:town'] || t['addr:village'], t['addr:postcode']].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

function cuisinesOf(t: Record<string, string>): string[] {
  const raw = (t.cuisine || '').toLowerCase();
  if (!raw) return [];
  const out = new Set<string>();
  if (/maharashtr|misal|vada_pav/.test(raw)) out.add('MAHARASHTRIAN');
  if (/south_indian|udupi|dosa|idli|tamil|kerala|andhra/.test(raw)) out.add('SOUTH_INDIAN');
  if (/punjabi/.test(raw)) out.add('PUNJABI');
  if (/north_indian|mughlai/.test(raw)) out.add('NORTH_INDIAN');
  if (!out.size) out.add('OTHER');
  return [...out];
}

function kindOf(t: Record<string, string>): PlaceKind | null {
  if (t.shop === 'tyres') return 'TYRE_SHOP';
  if (t.shop === 'car_repair' || t.shop === 'truck_repair' || t.craft === 'car_repair') return 'MECHANIC';
  if (t.amenity === 'restaurant' || t.amenity === 'fast_food' || t.amenity === 'food_court') return 'FOOD';
  return null;
}

function coordOf(e: OsmElement): GeoPoint | null {
  if (typeof e.lat === 'number' && typeof e.lon === 'number') return { lat: e.lat, lng: e.lon };
  if (e.center) return { lat: e.center.lat, lng: e.center.lon };
  return null;
}

function toProvider(e: OsmElement, kind: 'MECHANIC' | 'TYRE_SHOP', from: GeoPoint): Provider | null {
  const t = e.tags ?? {};
  const location = coordOf(e);
  if (!location) return null;
  return {
    id: `osm-${e.type[0]}${e.id}`,
    type: kind,
    name: t.name || t['name:en'] || (kind === 'MECHANIC' ? 'Workshop (name not mapped)' : 'Tyre shop (name not mapped)'),
    phone: firstPhone(phoneOf(t)),
    address: addressOf(t),
    skills: [],
    specialization: null,
    experienceYears: null,
    serviceArea: null,
    brands: t.brand ? [t.brand] : [],
    tyreSizes: [],
    verificationStatus: 'UNVERIFIED',
    isAvailable: null,
    ratingAvg: null,
    ratingCount: 0,
    isSample: false,
    source: 'OSM',
    website: t.website || t['contact:website'] || null,
    openingHours: t.opening_hours || null,
    location,
    distanceKm: round1(haversineKm(from, location)),
  };
}

function toFood(e: OsmElement, from: GeoPoint): FoodPlace | null {
  const t = e.tags ?? {};
  const location = coordOf(e);
  if (!location) return null;
  const name = t.name || t['name:en'];
  if (!name) return null; // an unnamed food place is not useful to a driver
  const kind = /dhaba/i.test(name) ? 'DHABA' : t.amenity === 'fast_food' ? 'FOOD_STALL' : 'RESTAURANT';
  const info = [t.cuisine ? `Cuisine (OpenStreetMap): ${t.cuisine.replace(/[;_]/g, ', ')}` : null, t.description || null].filter(Boolean).join('. ');
  return {
    id: `osm-${e.type[0]}${e.id}`,
    name,
    kind,
    cuisines: cuisinesOf(t),
    foodInfo: info || null,
    phone: firstPhone(phoneOf(t)),
    address: addressOf(t),
    location,
    truckParking: false, // OpenStreetMap does not reliably say; never claimed
    verificationStatus: 'UNVERIFIED',
    isSample: false,
    source: 'OSM',
    openingHours: t.opening_hours || null,
    distanceKm: round1(haversineKm(from, location)),
  };
}

function convert(elements: OsmElement[], kind: PlaceKind, from: GeoPoint): (Provider | FoodPlace)[] {
  const out: (Provider | FoodPlace)[] = [];
  const seen = new Set<string>();
  for (const e of elements) {
    if (!e.tags) continue;
    const k = kindOf(e.tags);
    if (k !== kind) continue;
    const item = kind === 'FOOD' ? toFood(e, from) : toProvider(e, kind, from);
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
}

/** Real places of one kind within `radiusKm` of `center`, nearest first. */
export async function placesNear(kind: PlaceKind, center: GeoPoint, radiusKm: number): Promise<(Provider | FoodPlace)[]> {
  const key = `${kind}:${center.lat.toFixed(3)}:${center.lng.toFixed(3)}:${radiusKm}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.items;
  const around = `(around:${Math.round(radiusKm * 1000)},${center.lat.toFixed(5)},${center.lng.toFixed(5)})`;
  const body = SELECTORS[kind].map((s) => `nwr${s}${around};`).join('');
  const elements = await runQuery(`[out:json][timeout:20];(${body});out center tags 250;`);
  const items = convert(elements, kind, center).filter((p) => (p.distanceKm ?? 0) <= radiusKm);
  cache.set(key, { at: Date.now(), items });
  return items;
}

/** Real places of every kind along a path (list of points), for the route planner. */
export async function placesAlong(points: GeoPoint[], corridorKm: number): Promise<Record<PlaceKind, (Provider | FoodPlace)[]>> {
  const coords = points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(',');
  const around = `(around:${Math.round(corridorKm * 1000)},${coords})`;
  const body = (Object.keys(SELECTORS) as PlaceKind[]).flatMap((k) => SELECTORS[k]).map((s) => `nwr${s}${around};`).join('');
  const elements = await runQuery(`[out:json][timeout:25];(${body});out center tags 400;`);
  const origin = points[0];
  return { MECHANIC: convert(elements, 'MECHANIC', origin), TYRE_SHOP: convert(elements, 'TYRE_SHOP', origin), FOOD: convert(elements, 'FOOD', origin) };
}
