import { LOCAL_MODE } from "../driver/local/config";
import { API_URL } from "../driver/config/env";

/**
 * LOCAL_MODE (EXPO_PUBLIC_LOCAL_MODE, on by default) keeps all data on this phone: lib/api.local.ts.
 * With it off, the app talks to the SaarthiMitra backend (admin-dashboard/server): lib/api.remote.ts.
 * The same switch controls the truck driver app, so one phone build is either local or connected.
 */
export { LOCAL_MODE };
/** Base URL of the mechanic endpoints on the backend. */
export const MECHANIC_API_URL = `${API_URL}/mechanic`;

/**
 * DEMO_MODE enables clearly-labelled sample data and the "simulate admin decision" controls.
 * It is on only in local mode: when connected, staff review registrations in the admin console.
 */
export const DEMO_MODE = LOCAL_MODE;
export const DEFAULT_CENTER = { lat: 28.4595, lng: 77.0266 }; // used when no garage pin is set
export const SESSION_DAYS = 7;
