import type { LatLng } from "../types";

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 10) / 10;
}

/** Unrounded distance in metres (haversineKm rounds to 100 m, too coarse for arrival detection). */
export function distanceM(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** Straight-line distance for display; never "0 km" when the distance is simply unknown. */
export const kmLabel = (km: number | null | undefined) => (typeof km === "number" ? `${km} km` : "Distance unknown");
/** What a request's distance is measured from, in few words. */
export const distanceNote = (from?: "location" | "garage") =>
  from === "garage" ? "straight-line km from your garage" : from === "location" ? "straight-line km from your current location" : "straight-line km";

export const distanceLabel = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

export const directionsUrl = (to: LatLng) =>
  `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lng}&travelmode=driving`;

export function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hr ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The breakdown address, or the coordinates, or a plain note: never blank and never another place. */
export const placeLabel = (l?: { lat?: number | null; lng?: number | null; address?: string | null } | null) => {
  const a = l?.address?.trim();
  if (a) return a;
  if (typeof l?.lat === "number" && typeof l?.lng === "number") return `Address not available (pin at ${l.lat.toFixed(4)}, ${l.lng.toFixed(4)}). Use Navigate.`;
  return "Address not available";
};
/** "MH12AB1234 · Tata 407", or just the part that exists, or a note when neither does. */
export const truckLabel = (t?: { registration?: string; model?: string } | null) => [t?.registration, t?.model].map((x) => x?.trim()).filter(Boolean).join(" · ") || "Truck details not given";

/** Money for display: rupees with two decimals, e.g. ₹2,001.10. Use this everywhere an amount is shown. */
export const rupees = (n: number) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
