import type { GeoPoint } from '../types';
import type { ProviderToll, TruckRoute } from '../routing/types';

/**
 * Toll plazas on the active journey route. The dashboard only knows this contract, so the toll-data source
 * (HERE route tolls, a Mappls- or NHAI-backed service, …) can be replaced without touching the screens.
 */

/** A toll plaza that has been matched to the active route. */
export interface RouteToll {
  id: string;
  /** Name exactly as the toll-data source gave it. */
  name: string;
  location: GeoPoint;
  /** Where the plaza lies along the route line (metres of the route polyline from its start). */
  alongM: number;
  /** How far the plaza's reported position is from the route line, in metres. */
  offsetM: number;
}

export type TollErrorCode = 'NOT_CONFIGURED' | 'NOT_REQUESTED' | 'NETWORK' | 'REJECTED' | 'BAD_RESPONSE';

/** Why toll plazas could not be loaded. `message` is safe to show to the driver. */
export class TollDataError extends Error {
  code: TollErrorCode;
  constructor(code: TollErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** Who supplied the toll data, shown with every toll so the driver knows where it came from. */
export interface TollSourceInfo {
  id: string;
  /** Name of the data source, e.g. "HERE" or what the toll service reports about itself. */
  name: string;
}

export interface TollFetchResult {
  source: TollSourceInfo;
  /** Toll points as the source reported them. They are matched to the route afterwards. */
  tolls: ProviderToll[];
}

export interface TollDataProvider {
  id: string;
  name: string;
  isConfigured(): boolean;
  missingConfiguration(): string;
  /** Toll points for exactly this route. Must not return tolls that were merely found near the truck. */
  tollsForRoute(route: TruckRoute): Promise<TollFetchResult>;
}

/** Exact wording required by the product spec. */
export const TOLL_UNAVAILABLE = 'Toll information unavailable.';
export const NO_TOLL_AHEAD = 'No upcoming toll plaza on your route.';
export const WAITING_FOR_LOCATION = 'Waiting for location update.';

/** Why there are no tolls when the journey has no truck route. */
export const TOLLS_NEED_ROUTE = 'Toll plazas are found on the truck route, and no truck route is available.';

/** Shown with every toll: no source has been verified to list every Indian toll plaza. */
export const TOLL_COVERAGE_NOTE = 'Toll coverage of Indian roads by this source is not verified. A toll plaza may be missing: follow road signs.';
