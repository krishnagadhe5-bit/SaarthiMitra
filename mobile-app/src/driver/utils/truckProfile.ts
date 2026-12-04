import type { Truck, TruckDimensions } from '../types';

/** Realistic ranges for a road truck. Values outside them are almost certainly typing mistakes. */
export const DIMENSION_LIMITS = {
  heightM: { min: 2, max: 5, label: 'Height (m)' },
  widthM: { min: 1.5, max: 3.5, label: 'Width (m)' },
  lengthM: { min: 4, max: 30, label: 'Length (m)' },
  grossWeightT: { min: 3, max: 100, label: 'Gross vehicle weight (tonnes)' },
  weightPerAxleT: { min: 1, max: 20, label: 'Heaviest axle load (tonnes)' },
} as const;

export type DimensionKey = keyof typeof DIMENSION_LIMITS;

/** Returns a message for the first value outside its range, or null when everything is acceptable. */
export function checkDimensions(d: TruckDimensions): string | null {
  const entries: [DimensionKey, number | null][] = [
    ['heightM', d.heightM], ['widthM', d.widthM], ['lengthM', d.lengthM], ['grossWeightT', d.grossWeightT], ['weightPerAxleT', d.weightPerAxleT],
  ];
  for (const [key, value] of entries) {
    if (value == null) {
      if (key !== 'weightPerAxleT') return `Enter ${DIMENSION_LIMITS[key].label}`;
      continue;
    }
    const { min, max, label } = DIMENSION_LIMITS[key];
    if (!Number.isFinite(value) || value < min || value > max) return `${label} must be between ${min} and ${max}`;
  }
  if (!Number.isInteger(d.trailerCount) || d.trailerCount < 0 || d.trailerCount > 3) return 'Number of trailers must be 0 to 3';
  return null;
}

/** What a truck router needs, in the units routers use (metres, kilograms). */
export interface TruckRoutingProfile {
  heightM: number;
  widthM: number;
  lengthM: number;
  grossWeightKg: number;
  axleCount: number;
  weightPerAxleKg: number | null;
  trailerCount: number;
}

export interface RoutingProfileResult {
  profile: TruckRoutingProfile | null;
  /** Names of the details the driver still has to add to the vehicle profile. */
  missing: string[];
}

/** Builds the routing profile from the driver's saved truck. Nothing is guessed: missing details are reported. */
export function routingProfileOf(truck: Truck | null): RoutingProfileResult {
  if (!truck) return { profile: null, missing: ['truck'] };
  const d = truck.dimensions;
  const missing: string[] = [];
  if (!d || d.heightM == null) missing.push('height');
  if (!d || d.widthM == null) missing.push('width');
  if (!d || d.lengthM == null) missing.push('length');
  if (!d || d.grossWeightT == null) missing.push('gross vehicle weight');
  if (truck.axles == null) missing.push('number of axles');
  if (missing.length || !d || truck.axles == null || d.heightM == null || d.widthM == null || d.lengthM == null || d.grossWeightT == null) return { profile: null, missing };
  return {
    profile: {
      heightM: d.heightM,
      widthM: d.widthM,
      lengthM: d.lengthM,
      grossWeightKg: Math.round(d.grossWeightT * 1000),
      axleCount: truck.axles,
      weightPerAxleKg: d.weightPerAxleT != null ? Math.round(d.weightPerAxleT * 1000) : null,
      trailerCount: d.trailerCount,
    },
    missing: [],
  };
}
