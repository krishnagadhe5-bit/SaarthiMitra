/**
 * Food Nearby from the Google Places API (New). https://developers.google.com/maps/documentation/places/web-service
 *
 *  - Nearby Search finds places around the driver's GPS position; Text Search finds places by name.
 *  - Every field shown (rating, review count, opening hours, phone, photo) is what Google returned. A field Google
 *    did not return stays empty – it is never filled in.
 *  - Billing: the field mask below includes rating, opening hours and phone, which are billed at Google's
 *    "Enterprise" rate. Results are limited to 20 per search and cached in memory for 10 minutes so repeated opens
 *    do not cost extra. Set a daily quota and budget alert in Google Cloud.
 *  - Google's terms do not allow storing Places content on the device, so results live only in memory for the
 *    current session (not in AsyncStorage). Attribution: results are labelled "Google Maps", and photo authors
 *    are shown where a photo is displayed.
 */
import { ApiError } from '../api/errors';
import { placesApiKey, placesBaseUrl, placesStatus } from '../config/services';
import { distanceM } from '../routing/routeProgress';
import type { FoodPlace, GeoPoint } from '../types';

export type FoodCategory = 'ALL' | 'RESTAURANT' | 'DHABA' | 'HOTEL' | 'CAFE' | 'FAST_FOOD';

export interface FoodSearch {
  center: GeoPoint;
  radiusKm: number;
  category: FoodCategory;
  /** Name typed by the driver; when not empty a text search is used. */
  query: string;
}

const FIELD_MASK = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.location', 'places.rating', 'places.userRatingCount',
  'places.currentOpeningHours', 'places.nationalPhoneNumber', 'places.photos', 'places.googleMapsUri', 'places.primaryType',
  'places.primaryTypeDisplayName', 'places.businessStatus',
].join(',');

/** Place types searched for each category (Nearby Search). Dhabas and hotels have no Google type, so they use Text Search. */
const TYPES: Record<Exclude<FoodCategory, 'DHABA' | 'HOTEL'>, string[]> = {
  ALL: ['restaurant', 'cafe', 'fast_food_restaurant', 'meal_takeaway', 'bakery'],
  RESTAURANT: ['restaurant'],
  CAFE: ['cafe', 'coffee_shop', 'tea_house'],
  FAST_FOOD: ['fast_food_restaurant', 'meal_takeaway'],
};

const TEXT_FOR: Partial<Record<FoodCategory, string>> = { DHABA: 'dhaba', HOTEL: 'hotel restaurant' };

interface GooglePlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  currentOpeningHours?: { openNow?: boolean; weekdayDescriptions?: string[] };
  nationalPhoneNumber?: string;
  photos?: { name?: string; authorAttributions?: { displayName?: string }[] }[];
  googleMapsUri?: string;
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  businessStatus?: string;
}
interface PlacesResponse { places?: GooglePlace[] }

export interface PlacesRequest {
  path: 'places:searchNearby' | 'places:searchText';
  body: Record<string, unknown>;
}

export function buildRequest(s: FoodSearch): PlacesRequest {
  const radius = Math.min(Math.max(s.radiusKm, 0.1), 50) * 1000;
  const circle = { center: { latitude: s.center.lat, longitude: s.center.lng }, radius };
  const query = s.query.trim();
  const text = query || TEXT_FOR[s.category];
  if (text) {
    // Text Search can only bias (not restrict) the area, so results are filtered to the radius afterwards.
    const textQuery = query && TEXT_FOR[s.category] ? `${query} ${TEXT_FOR[s.category]}` : text;
    return { path: 'places:searchText', body: { textQuery, locationBias: { circle }, maxResultCount: 20, rankPreference: 'DISTANCE' } };
  }
  const types = TYPES[s.category as keyof typeof TYPES] ?? TYPES.ALL;
  return { path: 'places:searchNearby', body: { includedTypes: types, maxResultCount: 20, rankPreference: 'DISTANCE', locationRestriction: { circle } } };
}

const photoUrl = (name: string): string => `${placesBaseUrl()}/${name}/media?maxHeightPx=400${placesApiKey() ? `&key=${encodeURIComponent(placesApiKey())}` : ''}`;

const kindOf = (p: GooglePlace): string => {
  const name = (p.displayName?.text ?? '').toLowerCase();
  if (/dhab/.test(name)) return 'DHABA';
  if (p.primaryType === 'cafe' || p.primaryType === 'coffee_shop' || p.primaryType === 'tea_house') return 'CAFE';
  if (p.primaryType === 'bakery') return 'BAKERY';
  if (p.primaryType === 'fast_food_restaurant' || p.primaryType === 'meal_takeaway') return 'FOOD_STALL';
  if (/hotel|lodge/.test(name)) return 'HOTEL';
  return 'RESTAURANT';
};

/** Turns Google's answer into FoodPlace items within `radiusKm`, nearest first. Places Google marks closed for good are left out. */
export function parsePlaces(json: PlacesResponse, center: GeoPoint, radiusKm: number): FoodPlace[] {
  const out: FoodPlace[] = [];
  for (const p of json.places ?? []) {
    if (!p.id || p.location?.latitude == null || p.location?.longitude == null) continue;
    if (p.businessStatus === 'CLOSED_PERMANENTLY') continue;
    const location: GeoPoint = { lat: p.location.latitude, lng: p.location.longitude };
    const km = distanceM(center, location) / 1000;
    if (km > radiusKm + 0.05) continue;
    const photo = p.photos?.[0];
    out.push({
      id: `g-${p.id}`,
      name: p.displayName?.text ?? 'Food place',
      kind: kindOf(p),
      cuisines: [],
      foodInfo: p.primaryTypeDisplayName?.text ?? null,
      phone: p.nationalPhoneNumber ?? null,
      address: p.formattedAddress ?? null,
      location,
      truckParking: false, // Google does not say; never claimed
      verificationStatus: 'UNVERIFIED',
      isSample: false,
      source: 'GOOGLE',
      distanceKm: Math.round(km * 10) / 10,
      rating: typeof p.rating === 'number' ? p.rating : null,
      ratingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
      openNow: typeof p.currentOpeningHours?.openNow === 'boolean' ? p.currentOpeningHours.openNow : null,
      weekdayHours: p.currentOpeningHours?.weekdayDescriptions ?? null,
      photoUrl: photo?.name ? photoUrl(photo.name) : null,
      photoAttribution: photo?.authorAttributions?.[0]?.displayName ?? null,
      googleMapsUri: p.googleMapsUri ?? null,
    });
  }
  return out.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
}

// ---- in-memory only (see the note at the top about Google's storage terms) ----
const results = new Map<string, { at: number; items: FoodPlace[] }>();
const places = new Map<string, FoodPlace>();
const TTL_MS = 10 * 60 * 1000;

/** A place from a result list of this session (for the detail screen). */
export const foodPlaceFromSession = (id: string): FoodPlace | null => places.get(id) ?? null;

/** Forget cached results (used by "Refresh" and by tests). */
export function clearFoodCache(): void {
  results.clear();
  places.clear();
}

const apiError = (status: number, code: string, message: string) => new ApiError(message, status, code, undefined, code === 'PLACES_UNREACHABLE');

export async function searchFood(s: FoodSearch, fresh = false): Promise<FoodPlace[]> {
  const status = placesStatus();
  if (!status.configured) throw apiError(503, 'PLACES_NOT_CONFIGURED', status.missing);

  const key = `${s.category}|${s.query.trim().toLowerCase()}|${s.center.lat.toFixed(3)},${s.center.lng.toFixed(3)}|${s.radiusKm}`;
  const hit = results.get(key);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.items;

  const req = buildRequest(s);
  let res: Response;
  try {
    res = await fetch(`${placesBaseUrl()}/${req.path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-FieldMask': FIELD_MASK, ...(placesApiKey() ? { 'X-Goog-Api-Key': placesApiKey() } : {}) },
      body: JSON.stringify(req.body),
    });
  } catch {
    throw apiError(0, 'PLACES_UNREACHABLE', 'Could not reach Google Maps. Check your internet connection and try again.');
  }
  if (res.status === 429) throw apiError(429, 'PLACES_QUOTA', 'The Google Places usage limit has been reached. Please try again later.');
  if (res.status === 401 || res.status === 403) {
    throw apiError(res.status, 'PLACES_REJECTED', 'Google Places refused the request. Check that Places API (New) is enabled, billing is switched on, and the key is allowed for this app.');
  }
  if (!res.ok) throw apiError(res.status, 'PLACES_ERROR', `Google Places could not complete the search (code ${res.status}).`);
  let json: PlacesResponse;
  try {
    json = (await res.json()) as PlacesResponse;
  } catch {
    throw apiError(res.status, 'PLACES_ERROR', 'Google Places returned an unreadable answer.');
  }
  const items = parsePlaces(json, s.center, s.radiusKm);
  results.set(key, { at: Date.now(), items });
  items.forEach((p) => places.set(p.id, p));
  return items;
}
