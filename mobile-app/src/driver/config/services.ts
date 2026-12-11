/**
 * External services used by the app and how they are configured.
 *
 * KEYS AND SECURITY
 *  - Every EXPO_PUBLIC_* value is compiled into the app and can be extracted from it. Never put an
 *    unrestricted server-side key here.
 *  - HERE key (truck routing): restrict it to this app in the HERE platform portal and set a usage limit.
 *  - For production, prefer a small backend proxy that holds the real key: set EXPO_PUBLIC_ROUTING_PROXY_URL
 *    to it and leave the key empty. The app then sends no key at all.
 *  - Nearby places (food, mechanics, tyre shops) come from OpenStreetMap through the free Overpass API: no key.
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

/** Drivers see only the friendly text. The setting that is missing is for developers and goes to the console in development builds. */
const hinted = new Set<string>();
const notConfigured = (message: string, devHint: string): string => {
  if (__DEV__ && !hinted.has(devHint)) {
    hinted.add(devHint);
    console.warn(`[config] ${devHint}`);
  }
  return message;
};

// ---- OpenStreetMap Overpass API: nearby food, mechanics and tyre shops (free, no key) ----
/**
 * Public Overpass servers, tried in turn (see places/overpass.ts). They are free, run by volunteers and often
 * busy; none promises availability. EXPO_PUBLIC_OVERPASS_URL (one address, or several separated by commas)
 * replaces the list, e.g. with your own Overpass instance or a proxy later.
 */
const PUBLIC_OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
export const overpassEndpoints = (): string[] => {
  const own = (process.env.EXPO_PUBLIC_OVERPASS_URL ?? '').split(',').map((u: string) => trimSlash(u.trim())).filter((u: string) => /^https?:\/\//.test(u));
  return own.length ? own : PUBLIC_OVERPASS;
};

// ---- HERE Routing API v8: truck-specific routing ----
export const hereRoutingBaseUrl = (): string => trimSlash(process.env.EXPO_PUBLIC_ROUTING_PROXY_URL || 'https://router.hereapi.com/v8');
export const hereApiKey = (): string => (process.env.EXPO_PUBLIC_ROUTING_PROXY_URL ? '' : process.env.EXPO_PUBLIC_HERE_API_KEY ?? '');
export const hereStatus = (): ServiceStatus => ({
  configured: !!(process.env.EXPO_PUBLIC_ROUTING_PROXY_URL || process.env.EXPO_PUBLIC_HERE_API_KEY),
  get missing() { return notConfigured('Truck route planning is not available right now.', 'Truck routing is not configured. Set EXPO_PUBLIC_HERE_API_KEY (a HERE API key restricted to this app) or EXPO_PUBLIC_ROUTING_PROXY_URL, then restart the app.'); },
});

// ---- Live location sharing service (temporary links) ----
export const liveShareBaseUrl = (): string => trimSlash(process.env.EXPO_PUBLIC_LIVE_SHARE_API_URL ?? '');
export const liveShareStatus = (): ServiceStatus => ({
  configured: !!process.env.EXPO_PUBLIC_LIVE_SHARE_API_URL,
  get missing() { return notConfigured('Live location sharing is not available right now.', 'Live location sharing is not configured. Set EXPO_PUBLIC_LIVE_SHARE_API_URL to the live-share service address.'); },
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
    return here.configured ? { configured: true, missing: '' } : { configured: false, missing: 'Toll information is not available right now.' };
  }
  if (source === 'proxy') {
    return process.env.EXPO_PUBLIC_TOLL_PROXY_URL
      ? { configured: true, missing: '' }
      : { configured: false, missing: notConfigured('Toll information is not available right now.', 'Toll data is set to "proxy", but EXPO_PUBLIC_TOLL_PROXY_URL is empty. Set it to the address of your toll-data service, then restart the app.') };
  }
  return { configured: false, missing: notConfigured('Toll information is not available right now.', 'No toll-data source is configured. Set EXPO_PUBLIC_TOLL_DATA_PROVIDER to "here" (with HERE routing configured) or "proxy" (with EXPO_PUBLIC_TOLL_PROXY_URL), then restart the app.') };
};
