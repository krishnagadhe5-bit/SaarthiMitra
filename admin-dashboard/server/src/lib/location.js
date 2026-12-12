// Live position rules, shared by tracking, request detail and assignment.
// A mechanic has a live position only if they share location AND the mechanic
// app reported one. Positions older than LIVE_FRESH_MINUTES are "stale" and are
// never presented as current. The registered base (lat/lng) is never shown as live.

export const LIVE_FRESH_MINUTES = 15;

export function distanceKm(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v == null)) return null;
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(a)) * 10) / 10;
}

/** { lat, lng, updatedAt, fresh } or null when no shared position exists. */
export function livePosition(m) {
  if (!m.location_sharing || m.live_lat == null || m.live_lng == null || !m.location_updated_at) return null;
  const ageMin = (Date.now() - Date.parse(m.location_updated_at)) / 60000;
  return { lat: m.live_lat, lng: m.live_lng, updatedAt: m.location_updated_at, fresh: ageMin <= LIVE_FRESH_MINUTES };
}

/** Best distance to a point: fresh live position if available, else registered base. */
export function bestDistance(m, lat, lng) {
  const live = livePosition(m);
  if (live?.fresh) return { km: distanceKm(lat, lng, live.lat, live.lng), basis: 'live' };
  return { km: distanceKm(lat, lng, m.lat, m.lng), basis: 'base' };
}

/** Where a mechanic's distance to requests is measured from: the live position when fresh, else the garage pin, else null. */
export function mechanicOrigin(m) {
  const live = livePosition(m);
  if (live?.fresh) return { lat: live.lat, lng: live.lng, basis: 'live' };
  if (m.lat != null && m.lng != null) return { lat: m.lat, lng: m.lng, basis: 'base' };
  return null;
}
