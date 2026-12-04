/**
 * DEMO_MODE enables clearly-labelled sample data and the "simulate admin decision"
 * controls. In production this must be false and the service layer in lib/api.ts
 * must be replaced by real HTTP calls (see README.md).
 */
export const DEMO_MODE = true;
export const DEFAULT_CENTER = { lat: 28.4595, lng: 77.0266 }; // used when no garage pin is set
export const SESSION_DAYS = 7;
