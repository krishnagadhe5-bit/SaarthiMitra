import type { GeoPoint } from './index';

/**
 * Types for the driver's own logs. Everything here is DRIVER-ENTERED and stored on this phone only
 * (see src/data). Nothing is read from a vehicle, a toll operator, a bank or a tracking service.
 */

/** Where a piece of information comes from, shown to the driver as a small tag. */
export type InfoSource = 'DEVICE' | 'DRIVER' | 'LOCAL' | 'AWAITING';

// ---------------- Fuel log ----------------
export interface FuelEntry {
  id: string;
  truckId: string | null;
  /** Registration number at the time of the entry (kept even if the truck is edited later). */
  registrationNumber: string | null;
  /** Date of filling, YYYY-MM-DD. */
  date: string;
  quantityLitres: number;
  /** Total amount paid, in rupees. */
  amount: number;
  odometerKm: number;
  stationName: string;
  createdAt: string;
  updatedAt: string;
}

/** What the form collects (no id / timestamps). */
export interface FuelEntryInput {
  truckId: string | null;
  registrationNumber: string | null;
  date: string;
  quantityLitres: number;
  amount: number;
  odometerKm: number;
  stationName: string;
}

export interface FuelSummary {
  entries: number;
  totalLitres: number;
  totalAmount: number;
  /** Total amount / total litres, or null when there is nothing to divide. */
  averagePricePerLitre: number | null;
}

// ---------------- Journey ----------------
export type JourneyStatus = 'DRIVING' | 'RESTING' | 'LOADING_UNLOADING' | 'FUELLING' | 'DELAYED' | 'BREAKDOWN';

export interface JourneyStatusUpdate {
  status: JourneyStatus;
  at: string;
}

export interface Journey {
  id: string;
  origin: string;
  destination: string;
  /** Coordinates of the typed places, found by the phone's place search when the journey was started. */
  originPoint?: GeoPoint | null;
  destinationPoint?: GeoPoint | null;
  truckId: string | null;
  registrationNumber: string | null;
  startedAt: string;
  /** null while the journey is in progress. */
  endedAt: string | null;
  /** The status the driver last chose. It is NOT detected automatically. */
  status: JourneyStatus;
  history: JourneyStatusUpdate[];
}

export interface JourneyInput {
  origin: string;
  destination: string;
  originPoint?: GeoPoint | null;
  destinationPoint?: GeoPoint | null;
  truckId: string | null;
  registrationNumber: string | null;
}

// ---------------- FASTag ----------------
export interface FastagInfo {
  /** Balance typed in by the driver (rupees), or null if never entered. */
  balance: number | null;
  /** The warning shows when balance is below this amount (rupees). */
  lowBalanceThreshold: number;
  /** Optional note such as the tag number or bank, typed in by the driver. */
  tagNote: string;
  /** When the driver last typed the balance. */
  updatedAt: string | null;
}

export const DEFAULT_LOW_BALANCE = 500;

// ---------------- Upcoming toll ----------------
export interface TollInfo {
  name: string;
  /** Distance typed in by the driver (km), or null. */
  distanceKm: number | null;
  /** Expected charge typed in by the driver (rupees), or null. */
  charge: number | null;
  note: string;
  updatedAt: string;
}

export interface TollInput {
  name: string;
  distanceKm: number | null;
  charge: number | null;
  note: string;
}

// ---------------- Live location sharing ----------------
/**
 * Live sharing needs a service that receives the location. None is connected, so the state is always
 * UNAVAILABLE today. ACTIVE exists only so the UI is ready; nothing may set it until sharing really works.
 */
export type LiveShareState = 'UNAVAILABLE' | 'INACTIVE' | 'ACTIVE';
