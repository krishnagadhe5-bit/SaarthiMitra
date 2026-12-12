import * as Location from 'expo-location';
import { Linking, Platform } from 'react-native';
import type { GeoPoint, LocationPayload } from '../types';
import { searchPlace } from './placeSearch';

export type PermissionState = 'unknown' | 'granted' | 'denied' | 'blocked';

export interface LocationResult {
  payload: LocationPayload | null;
  permission: PermissionState;
  gpsEnabled: boolean;
  error?: string;
  /** When the GPS fix itself was taken (ms since epoch); earlier than "now" when a last-known fix was used. */
  fixedAt?: number;
}

export interface LocationOptions {
  /** Oldest last-known fix to accept when a fresh one cannot be read (default 10 min; emergencies pass 2 min). */
  maxAgeMs?: number;
  /** How long to wait for a fresh fix (default 15 s). */
  timeoutMs?: number;
}

export async function getPermissionState(): Promise<PermissionState> {
  try {
    const p = await Location.getForegroundPermissionsAsync();
    if (p.granted) return 'granted';
    return p.canAskAgain ? (p.status === 'undetermined' ? 'unknown' : 'denied') : 'blocked';
  } catch {
    return 'unknown';
  }
}

export async function requestPermission(): Promise<PermissionState> {
  const p = await Location.requestForegroundPermissionsAsync();
  if (p.granted) return 'granted';
  return p.canAskAgain ? 'denied' : 'blocked';
}

async function reverseGeocode(lat: number, lng: number) {
  try {
    const [a] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    if (!a) return { address: null, city: null, state: null };
    const address = a.formattedAddress || [a.name, a.street, a.district, a.city, a.region].filter(Boolean).join(', ');
    return { address: address || null, city: a.city || a.subregion || a.district || null, state: a.region || null };
  } catch {
    // Offline or geocoder unavailable – coordinates are still real and sufficient.
    return { address: null, city: null, state: null };
  }
}

/** Reads the real device GPS. Never returns invented coordinates. */
export async function getCurrentLocation(askPermission = true, opts: LocationOptions = {}): Promise<LocationResult> {
  let permission = await getPermissionState();
  if (permission !== 'granted' && askPermission && permission !== 'blocked') permission = await requestPermission();
  if (permission !== 'granted') return { payload: null, permission, gpsEnabled: true, error: 'Location permission not given' };

  const gpsEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
  if (!gpsEnabled) return { payload: null, permission, gpsEnabled: false, error: 'GPS is turned off' };

  try {
    let pos: Location.LocationObject | null = null;
    try {
      pos = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), opts.timeoutMs ?? 15000)),
      ]);
    } catch {
      pos = null;
    }
    // Fall back to the last known fix (still a real reading from this device).
    if (!pos) pos = await Location.getLastKnownPositionAsync({ maxAge: opts.maxAgeMs ?? 10 * 60 * 1000 });
    if (!pos) return { payload: null, permission, gpsEnabled, error: 'Could not get a GPS fix. Move to an open area and try again.' };
    const { latitude: lat, longitude: lng, accuracy } = pos.coords;
    const geo = await reverseGeocode(lat, lng);
    return { payload: { lat, lng, accuracy: accuracy ?? null, ...geo, source: 'GPS' }, permission, gpsEnabled, fixedAt: pos.timestamp || Date.now() };
  } catch (e) {
    return { payload: null, permission, gpsEnabled, error: e instanceof Error ? e.message : 'Location error' };
  }
}

/** Manual correction: find coordinates for a typed place/landmark. */
export async function geocodePlace(query: string): Promise<LocationPayload | null> {
  // expo-location has no geocoder on web (it always throws), so web goes straight to OpenStreetMap.
  // On a phone the device geocoder is tried first; if it fails or finds nothing, OpenStreetMap is the fallback.
  if (Platform.OS !== 'web') {
    try {
      const first = (await Location.geocodeAsync(query))[0];
      if (first) {
        const geo = await reverseGeocode(first.latitude, first.longitude);
        return { lat: first.latitude, lng: first.longitude, accuracy: null, ...geo, address: geo.address || query, source: 'MANUAL' };
      }
    } catch {
      /* fall through to OpenStreetMap */
    }
  }
  const found = await searchPlace(query, { headers: Platform.OS === 'web' ? undefined : { 'User-Agent': 'SaarthiMitra-DriverApp/1.0' } });
  if (!found) return null;
  return { lat: found.lat, lng: found.lng, accuracy: null, address: found.displayName || query, city: found.city, state: found.state, source: 'MANUAL' };
}

export { placeSearchMessage } from './placeSearch';

export function openDirections(to: GeoPoint, label?: string) {
  const dest = `${to.lat},${to.lng}`;
  const url = Platform.OS === 'ios'
    ? `http://maps.apple.com/?daddr=${dest}&q=${encodeURIComponent(label || 'Destination')}`
    : `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
  Linking.openURL(url).catch(() => {});
}

export function openSettings() {
  // react-native-web has no Linking.openSettings (calling it throws), and a browser cannot open its own site settings.
  if (typeof Linking.openSettings !== 'function') {
    if (typeof window !== 'undefined' && typeof window.alert === 'function') window.alert("Open your browser's site settings and allow location for this site.");
    return;
  }
  try {
    Linking.openSettings().catch(() => {});
  } catch {
    /* settings cannot be opened here */
  }
}

export const mapsLink = (p: GeoPoint) => `https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

export function distanceKm(a: GeoPoint, b: GeoPoint) {
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
