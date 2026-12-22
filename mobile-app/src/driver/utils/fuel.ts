import type { FuelEntry, FuelEntryInput, FuelSummary } from '../types/logs';
import { isValidIsoDate, todayIso } from './dates';

/** The raw text a form collects before it is validated and converted to numbers. */
export interface FuelFormText {
  date: string;
  quantity: string;
  amount: string;
  odometer: string;
  station: string;
}

export type FuelFormErrors = Partial<Record<keyof FuelFormText, string>>;

/** Parses a decimal typed by the driver ("45.5", "45,5"). Returns null when it is not a number. */
export function parseNumber(text: string): number | null {
  const cleaned = text.trim().replace(/,/g, '.').replace(/\s/g, '');
  if (!cleaned || !/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export interface FuelValidation {
  errors: FuelFormErrors;
  /** The converted entry when there are no errors. */
  value: Pick<FuelEntryInput, 'date' | 'quantityLitres' | 'amount' | 'odometerKm' | 'stationName'> | null;
}

export function validateFuelForm(f: FuelFormText, today: string = todayIso()): FuelValidation {
  const errors: FuelFormErrors = {};
  const date = f.date.trim();
  if (!isValidIsoDate(date)) errors.date = 'Use the date format YYYY-MM-DD';
  else if (date > today) errors.date = 'The date cannot be in the future';

  const quantity = parseNumber(f.quantity);
  if (quantity == null || quantity <= 0) errors.quantity = 'Enter the litres filled';
  else if (quantity > 1000) errors.quantity = 'That is more than a truck tank can hold. Check the litres';

  const amount = parseNumber(f.amount);
  if (amount == null || amount <= 0) errors.amount = 'Enter the amount paid';
  else if (amount > 1000000) errors.amount = 'Check the amount';

  const odo = parseNumber(f.odometer);
  if (odo == null || odo < 0 || !Number.isInteger(odo)) errors.odometer = 'Enter the odometer reading in whole km';
  else if (odo > 9999999) errors.odometer = 'Check the odometer reading';

  const station = f.station.trim();
  if (station.length < 2) errors.station = 'Enter the fuel station name';
  else if (station.length > 80) errors.station = 'The name is too long';

  if (Object.keys(errors).length) return { errors, value: null };
  return { errors, value: { date, quantityLitres: quantity as number, amount: amount as number, odometerKm: odo as number, stationName: station } };
}

/** Entries newest first (by date, then by when they were added). */
export function sortFuelEntries(entries: FuelEntry[]): FuelEntry[] {
  return [...entries].sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)));
}

/** Totals calculated only from the driver's own entries. */
export function summariseFuel(entries: FuelEntry[]): FuelSummary {
  const totalLitres = entries.reduce((s, e) => s + e.quantityLitres, 0);
  const totalAmount = entries.reduce((s, e) => s + e.amount, 0);
  return {
    entries: entries.length,
    totalLitres: Math.round(totalLitres * 100) / 100,
    totalAmount: Math.round(totalAmount * 100) / 100,
    averagePricePerLitre: totalLitres > 0 ? Math.round((totalAmount / totalLitres) * 100) / 100 : null,
  };
}

/**
 * The reading of the most recent entry that is dated on or before `date`, excluding `ignoreId`. With `truckId`, only
 * that truck's entries count (each truck has its own odometer). A lower new reading must be confirmed before saving.
 */
export function previousOdometer(entries: FuelEntry[], date: string, ignoreId?: string, truckId?: string | null): number | null {
  const before = sortFuelEntries(entries.filter((e) => e.id !== ignoreId && e.date <= date && (truckId === undefined || e.truckId === truckId)));
  return before.length ? before[0].odometerKm : null;
}
