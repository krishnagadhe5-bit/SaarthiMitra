/**
 * External services used by the app and how they are configured.
 *
 * KEYS AND SECURITY
 *  - Every EXPO_PUBLIC_* value is compiled into the app and can be extracted from it. Never put an
 *    unrestricted server-side key here.
 *  - Google Maps Platform key (Places): restrict it in Google Cloud to this Android app (package name + SHA-1)
 *    and to "Places API (New)" only, and set a daily quota / budget alert.
 *  - HERE key (truck routing): restrict it to this app in the HERE platform portal and set a usage limit.
 *  - For production, prefer a small backend proxy that holds the real key: set EXPO_PUBLIC_PLACES_PROXY_URL /
 *    EXPO_PUBLIC_ROUTING_PROXY_URL to it and leave the keys empty. The app then sends no key at all.
 *
 * Nothing falls back to fake data: when a service is not configured the app says exactly what is missing.
 *
 * Values are read when needed (functions, not constants). Expo still inlines each literal
 * `process.env.EXPO_PUBLIC_NAME` at build time, so each one is written out in full.
 */
export interface ServiceStatus {
  configured: boolean;
  /** What the driver / developer must set, shown when configured is false. */
  missing: string;
}

const trimSlash = (s: string): string => s.replace(/\/$/, '');

// ---- Google Places API (New): Food Nearby ----
export const placesBaseUrl = (): string => trimSlash(process.env.EXPO_PUBLIC_PLACES_PROXY_URL || 'https://places.googleapis.com/v1');
/** Key sent with Places requests. Empty when a proxy is used (the proxy adds its own key). */
export const placesApiKey = (): string => (process.env.EXPO_PUBLIC_PLACES_PROXY_URL ? '' : process.env.EXPO_PUBLIC_GOOGLE_PLACES_API_KEY ?? '');
export const placesStatus = (): ServiceStatus => ({
  configured: !!(process.env.EXPO_PUBLIC_PLACES_PROXY_URL || process.env.EXPO_PUBLIC_GOOGLE_PLACES_API_KEY),
  missing: 'Google Places is not configured. Set EXPO_PUBLIC_GOOGLE_PLACES_API_KEY (a Google Maps Platform key restricted to this app and to Places API (New)) or EXPO_PUBLIC_PLACES_PROXY_URL, then restart the app.',
});

// ---- HERE Routing API v8: truck-specific routing ----
export const hereRoutingBaseUrl = (): string => trimSlash(process.env.EXPO_PUBLIC_ROUTING_PROXY_URL || 'https://router.hereapi.com/v8');
export const hereApiKey = (): string => (process.env.EXPO_PUBLIC_ROUTING_PROXY_URL ? '' : process.env.EXPO_PUBLIC_HERE_API_KEY ?? '');
export const hereStatus = (): ServiceStatus => ({
  configured: !!(process.env.EXPO_PUBLIC_ROUTING_PROXY_URL || process.env.EXPO_PUBLIC_HERE_API_KEY),
  missing: 'Truck routing is not configured. Set EXPO_PUBLIC_HERE_API_KEY (a HERE API key restricted to this app) or EXPO_PUBLIC_ROUTING_PROXY_URL, then restart the app.',
});

// ---- Live location sharing service (temporary links) ----
export const liveShareBaseUrl = (): string => trimSlash(process.env.EXPO_PUBLIC_LIVE_SHARE_API_URL ?? '');
export const liveShareStatus = (): ServiceStatus => ({
  configured: !!process.env.EXPO_PUBLIC_LIVE_SHARE_API_URL,
  missing: 'Live location sharing is not configured. It needs a live-share service: set EXPO_PUBLIC_LIVE_SHARE_API_URL to its address.',
});

// ---- Toll plazas on the journey route ----
/**
 * Which source supplies toll plazas for the active route. OFF unless chosen explicitly, because no source has
 * been verified to cover Indian toll plazas completely:
 *  - "here":  HERE Routing v8 `return=tolls` on the same truck-route request (needs HERE routing configured;
 *             each route with tolls is billed as an extra HERE transaction).
 *  - "proxy": your own service at EXPO_PUBLIC_TOLL_PROXY_URL (for example backed by Mappls Trip Cost / toll
 *             data, or a verified NHAI / NETC plaza list). See README "Upcoming toll plaza" for the HTTP contract.
 * There is no automatic fallback from one source to another.
 */
export type TollSourceId = 'here' | 'proxy';
export const tollSource = (): TollSourceId | null => {
  const v = (process.env.EXPO_PUBLIC_TOLL_DATA_PROVIDER ?? '').trim().toLowerCase();
  return v === 'here' || v === 'proxy' ? v : null;
};
export const tollProxyBaseUrl = (): string => trimSlash(process.env.EXPO_PUBLIC_TOLL_PROXY_URL ?? '');
export const tollDataStatus = (): ServiceStatus => {
  const source = tollSource();
  if (source === 'here') {
    const here = hereStatus();
    return here.configured ? { configured: true, missing: '' } : { configured: false, missing: `Toll data is set to HERE, but HERE truck routing is not configured. ${here.missing}` };
  }
  if (source === 'proxy') {
    return process.env.EXPO_PUBLIC_TOLL_PROXY_URL
      ? { configured: true, missing: '' }
      : { configured: false, missing: 'Toll data is set to "proxy", but EXPO_PUBLIC_TOLL_PROXY_URL is empty. Set it to the address of your toll-data service, then restart the app.' };
  }
  return { configured: false, missing: 'No toll-data source is configured. Set EXPO_PUBLIC_TOLL_DATA_PROVIDER to "here" (with HERE routing configured) or "proxy" (with EXPO_PUBLIC_TOLL_PROXY_URL), then restart the app.' };
};
