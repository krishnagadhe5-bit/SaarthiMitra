/**
 * Food Nearby from OpenStreetMap (free; no API key, no billing). Data: © OpenStreetMap contributors, ODbL.
 *
 * One Overpass query per place and distance fetches every supported kind of place; the category and the
 * name search are then applied on the phone. Switching category or typing a name therefore sends no new
 * request. Results are kept in memory for 15 minutes, and a list fetched for a larger distance around the
 * same place also answers smaller distances.
 *
 * Categories (OpenStreetMap tags):
 *   Restaurant  amenity=restaurant
 *   Dhaba       amenity=restaurant / fast_food / food_court whose name (or cuisine) says "dhaba"
 *   Hotel       tourism=hotel, and eating places named "Hotel …" (common in India for restaurants)
 *   Café        amenity=cafe
 *   Fast food   amenity=fast_food / food_court
 *   All         all of the above
 * Nothing is invented: OpenStreetMap has no ratings, no "open now" and no verification, so those stay empty.
 */
import { ApiError } from '../api/errors';
import { haversineKm, round1 } from '../local/geo';
import type { FoodPlace, GeoPoint } from '../types';
import { overpassQuery, type OsmElement } from './overpass';

export type FoodCategory = 'ALL' | 'RESTAURANT' | 'DHABA' | 'HOTEL' | 'CAFE' | 'FAST_FOOD';
export const FOOD_CATEGORIES: FoodCategory[] = ['ALL', 'RESTAURANT', 'DHABA', 'HOTEL', 'CAFE', 'FAST_FOOD'];

export interface FoodSearch {
  center: GeoPoint;
  radiusKm: number;
  category: FoodCategory;
  /** Part of a place name typed by the driver; empty for no name filter. */
  query: string;
}

export const MIN_RADIUS_KM = 1;
export const MAX_RADIUS_KM = 50;
/** Most places the server may return for one search, and most shown to the driver (nearest first). */
const SERVER_LIMIT = 3000;
export const MAX_RESULTS = 200;
const TTL_MS = 15 * 60 * 1000;
/** "Refresh" asks the server again only if the list is older than this. */
const MIN_REFRESH_MS = 60 * 1000;

const FOOD_AMENITY = /^(restaurant|fast_food|food_court|cafe)$/;
const DHABA = /dhaba|dhabha|ढाबा/i;
const HOTEL_NAME = /(^|[^a-z])hotel([^a-z]|$)|हॉटेल|होटल/i;

export interface FoodSearchResult {
  items: FoodPlace[];
  /** True when the server returned its maximum, so the area may hold more places than were checked. */
  truncated: boolean;
}

/** One fetched list: `radiusKm` is the distance actually fetched, `askedKm` the distance the driver chose. */
interface Area { at: number; center: GeoPoint; radiusKm: number; askedKm: number; places: FoodPlace[]; truncated: boolean }
const areas: Area[] = [];
const byId = new Map<string, FoodPlace>();

/** A place from this session's results (for the detail screen). */
export const foodPlaceFromSession = (id: string): FoodPlace | null => byId.get(id) ?? null;

/** Tests only. */
export function clearFoodCache(): void {
  areas.length = 0;
  byId.clear();
}

const invalid = (message: string) => new ApiError(message, 400, 'VALIDATION_ERROR');

/** Checks the coordinates and keeps the distance within 1–50 km. */
export function validSearch(s: FoodSearch): FoodSearch {
  const { lat, lng } = s.center;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
    throw invalid('Your location is needed to find places near you.');
  }
  const r = Number(s.radiusKm);
  const radiusKm = Number.isFinite(r) ? Math.min(Math.max(r, MIN_RADIUS_KM), MAX_RADIUS_KM) : 10;
  const category = FOOD_CATEGORIES.includes(s.category) ? s.category : 'ALL';
  return { center: { lat, lng }, radiusKm, category, query: String(s.query ?? '').trim().slice(0, 60) };
}

/**
 * One query for every supported kind of place in the square around the circle. A bounding box is used
 * because the servers answer it far faster than an `around` circle (measured: 11 s against a refusal for
 * 5 km in Pune); places in the corners are then dropped on the phone by their real distance.
 */
export function buildFoodQuery(center: GeoPoint, radiusKm: number): string {
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.max(Math.cos((center.lat * Math.PI) / 180), 0.01));
  const bbox = [center.lat - dLat, center.lng - dLng, center.lat + dLat, center.lng + dLng].map((v) => v.toFixed(5)).join(',');
  return `[out:json][timeout:25][bbox:${bbox}];(nwr["amenity"~"^(restaurant|fast_food|food_court|cafe)$"];nwr["tourism"="hotel"];);out center tags ${SERVER_LIMIT};`;
}

const coordOf = (e: OsmElement): GeoPoint | null => (typeof e.lat === 'number' && typeof e.lon === 'number' ? { lat: e.lat, lng: e.lon }
  : e.center ? { lat: e.center.lat, lng: e.center.lon } : null);

function addressOf(t: Record<string, string>): string | null {
  if (t['addr:full']) return t['addr:full'];
  const parts = [t['addr:housenumber'], t['addr:street'], t['addr:suburb'] || t['addr:neighbourhood'], t['addr:city'] || t['addr:town'] || t['addr:village'], t['addr:postcode']].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

const namesOf = (t: Record<string, string>): string[] => [t.name, t['name:en'], t['name:mr'], t['name:hi'], t.brand].filter((x): x is string => !!x);

/** The categories a place belongs to (a dhaba is also a restaurant; "Hotel Sai" serving food is also a restaurant). */
export function categoriesOf(t: Record<string, string>): FoodCategory[] {
  const out = new Set<FoodCategory>();
  const food = FOOD_AMENITY.test(t.amenity ?? '');
  const names = namesOf(t).join(' ');
  if (t.amenity === 'restaurant') out.add('RESTAURANT');
  if (t.amenity === 'cafe') out.add('CAFE');
  if (t.amenity === 'fast_food' || t.amenity === 'food_court') out.add('FAST_FOOD');
  if (food && t.amenity !== 'cafe' && (DHABA.test(names) || /dhaba/i.test(t.cuisine ?? ''))) out.add('DHABA');
  if (t.tourism === 'hotel' || (food && HOTEL_NAME.test(names))) out.add('HOTEL');
  return [...out];
}

function kindOf(t: Record<string, string>, cats: FoodCategory[]): string {
  if (cats.includes('DHABA')) return 'DHABA';
  if (cats.includes('HOTEL')) return 'HOTEL';
  if (t.amenity === 'cafe') return 'CAFE';
  if (t.amenity === 'fast_food' || t.amenity === 'food_court') return 'FOOD_STALL';
  return 'RESTAURANT';
}

function toPlace(e: OsmElement, center: GeoPoint): (FoodPlace & { categories: FoodCategory[]; names: string[] }) | null {
  const t = e.tags ?? {};
  const location = coordOf(e);
  const name = t.name || t['name:en'];
  if (!location || !name) return null; // an unnamed place cannot be found or asked for by a driver
  const categories = categoriesOf(t);
  if (!categories.length) return null;
  const lodging = t.tourism === 'hotel' && !FOOD_AMENITY.test(t.amenity ?? '');
  const info = [
    lodging ? 'Hotel (lodging) in OpenStreetMap. It may not serve food to visitors, so please call first.' : null,
    t.cuisine ? `Cuisine (OpenStreetMap): ${t.cuisine.replace(/[;_]/g, ', ')}` : null,
  ].filter(Boolean).join(' ');
  return {
    id: `osm-${e.type[0]}${e.id}`,
    name,
    kind: kindOf(t, categories),
    cuisines: [],
    foodInfo: info || null,
    phone: (t.phone || t['contact:phone'] || t.mobile || t['contact:mobile'] || '').split(';')[0].trim() || null,
    address: addressOf(t),
    location,
    truckParking: false, // OpenStreetMap does not reliably say; never claimed
    verificationStatus: 'UNVERIFIED',
    isSample: false,
    source: 'OSM',
    openingHours: t.opening_hours || null,
    distanceKm: round1(haversineKm(center, location)),
    categories,
    names: namesOf(t).map((n) => n.toLowerCase()),
  };
}

/** Turns the server's elements into places within the distance, nearest first. */
export function parseFood(elements: OsmElement[], center: GeoPoint, radiusKm: number): FoodPlace[] {
  const seen = new Set<string>();
  const out: FoodPlace[] = [];
  for (const e of elements) {
    const p = toPlace(e, center);
    if (!p || seen.has(p.id) || (p.distanceKm ?? 0) > radiusKm) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
}

type Tagged = FoodPlace & { categories?: FoodCategory[]; names?: string[] };

function select(area: Area, s: FoodSearch): FoodSearchResult {
  const q = s.query.toLowerCase();
  const items = (area.places as Tagged[])
    .map((p) => ({ ...p, distanceKm: round1(haversineKm(s.center, p.location)) }))
    .filter((p) => (p.distanceKm ?? 0) <= s.radiusKm)
    .filter((p) => s.category === 'ALL' || p.categories?.includes(s.category))
    .filter((p) => !q || p.names?.some((n) => n.includes(q)))
    .sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0))
    .slice(0, MAX_RESULTS)
    .map(({ categories: _c, names: _n, ...p }) => p as FoodPlace);
  items.forEach((p) => byId.set(p.id, p));
  return { items, truncated: area.truncated };
}

/** A recent list around (almost) the same spot that covers the requested distance. */
function cachedArea(s: FoodSearch, maxAgeMs: number): Area | null {
  const now = Date.now();
  for (let i = areas.length - 1; i >= 0; i--) {
    const a = areas[i];
    if (now - a.at > TTL_MS) { areas.splice(i, 1); continue; }
    const moved = haversineKm(a.center, s.center);
    if (now - a.at > maxAgeMs || moved > 0.3 || a.radiusKm < s.radiusKm + moved) continue;
    // A list the server cut short is reused only for the same distance: a smaller one could miss nearer places.
    if (!a.truncated || a.askedKm === s.radiusKm) return a;
  }
  return null;
}

/**
 * Real food places within the distance, nearest first.
 * `fresh` (Refresh) asks the server again, unless the list is less than a minute old.
 */
export async function searchFood(input: FoodSearch, fresh = false): Promise<FoodSearchResult> {
  const s = validSearch(input);
  const hit = cachedArea(s, fresh ? MIN_REFRESH_MS : TTL_MS);
  if (hit) return select(hit, s);
  // Rounded to ~100 m so small GPS changes reuse the same query (and share one request).
  const center = { lat: Math.round(s.center.lat * 1000) / 1000, lng: Math.round(s.center.lng * 1000) / 1000 };
  // Fetched 0.5 km wider than asked, so moving a little (or the rounding above) still finds every place in range.
  const fetchKm = s.radiusKm + 0.5;
  const elements = await overpassQuery(buildFoodQuery(center, fetchKm));
  const area: Area = { at: Date.now(), center, radiusKm: fetchKm, askedKm: s.radiusKm, places: parseFood(elements, center, fetchKm), truncated: elements.length >= SERVER_LIMIT };
  areas.push(area);
  if (areas.length > 8) areas.shift();
  return select(area, s);
}
