import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { LOCAL_MODE } from '../local/config';

/**
 * API base URL resolution:
 * 1. EXPO_PUBLIC_API_URL (set in mobile/.env) – use for staging/production.
 * 2. In development, the PC running Expo is also running the backend, so reuse its LAN IP.
 */
function resolveApiUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const hostUri = Constants.expoConfig?.hostUri; // e.g. "192.168.1.5:8081"
  if (hostUri) return `http://${hostUri.split(':')[0]}:4000/api/v1`;
  if (Platform.OS === 'web' && typeof window !== 'undefined') return `http://${window.location.hostname}:4000/api/v1`;
  return 'http://localhost:4000/api/v1';
}

export const API_URL = resolveApiUrl();
export const API_ORIGIN = API_URL.replace(/\/api\/v1$/, '');

/** Where API_URL came from – shown in development logs to help diagnose connection problems. */
export const API_URL_SOURCE = process.env.EXPO_PUBLIC_API_URL
  ? 'EXPO_PUBLIC_API_URL'
  : Constants.expoConfig?.hostUri
    ? 'Expo dev server address (backend must run on the same PC, port 4000)'
    : 'fallback';

if (__DEV__ && !LOCAL_MODE) console.log(`[api] Using ${API_URL} (from ${API_URL_SOURCE})`);

/** Optional number that receives SOS SMS fallback messages. If empty, the driver's emergency contact is used. */
export const SOS_SMS_NUMBER = process.env.EXPO_PUBLIC_SOS_SMS_NUMBER || '';

/** National emergency helpline (India). */
export const EMERGENCY_HELPLINE = '112';

export const REQUEST_TIMEOUT_MS = 20000;
