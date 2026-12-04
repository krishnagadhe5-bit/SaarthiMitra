import type { GeoPoint } from '../types';

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

/** Point `eastKm` east and `northKm` north of `from`. */
export function offsetKm(from: GeoPoint, eastKm: number, northKm: number): GeoPoint {
  return {
    lat: from.lat + northKm / 111.32,
    lng: from.lng + eastKm / (111.32 * Math.max(Math.cos(rad(from.lat)), 0.01)),
  };
}
