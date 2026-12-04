import type { GeoPoint } from '../types';
import { sampleWaypoints } from './routeProgress';

const fmt = (p: GeoPoint) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/**
 * Google Maps directions URL. Google Maps plans car routes, not truck routes. To keep it close to the truck
 * route the app calculated, up to 8 points along that route are passed as waypoints; Google Maps may still
 * choose roads that are closed to trucks, so the driver is warned before this opens.
 */
export function googleMapsDirectionsUrl(origin: GeoPoint | null, destination: GeoPoint, routePoints: GeoPoint[]): string {
  const parts: string[] = ['api=1', `destination=${fmt(destination)}`, 'travelmode=driving'];
  if (origin) parts.push(`origin=${fmt(origin)}`);
  const waypoints = sampleWaypoints(routePoints, 8);
  if (waypoints.length) parts.push(`waypoints=${waypoints.map(fmt).join('%7C')}`);
  return `https://www.google.com/maps/dir/?${parts.join('&')}`;
}

export const GOOGLE_MAPS_TRUCK_WARNING = 'Google Maps does not know your truck’s size and weight and may send you on roads or under bridges that trucks cannot use. Use it for reference only, and follow road signs.';
