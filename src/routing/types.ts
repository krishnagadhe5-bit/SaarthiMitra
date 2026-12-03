import type { GeoPoint } from '../types';
import type { TruckRoutingProfile } from '../utils/truckProfile';

/**
 * Truck routing contract. The journey feature only knows this interface, so another truck-routing provider
 * (TomTom, Mappls, a SaarthiMitra backend, …) can be added by implementing it and registering it in
 * routing/registry.ts – nothing in the screens changes.
 */
export interface RouteRequest {
  origin: GeoPoint;
  destination: GeoPoint;
  vehicle: TruckRoutingProfile;
  /** Also ask the provider for the toll plazas on this route (only if the provider supports it). */
  includeTolls?: boolean;
}

/** A toll collection point the routing provider reported for this route. Never written by the app. */
export interface ProviderToll {
  /** Provider's id for the toll (or a stable id built from its name and position). */
  id: string;
  /** Name exactly as the provider gave it. */
  name: string;
  location: GeoPoint;
}

export type NoticeSeverity = 'critical' | 'info';

/** A message the routing provider attached to the route (for example a truck restriction it could not avoid). */
export interface RouteNotice {
  /** Provider's own code, e.g. "violatedVehicleRestriction". */
  code: string;
  /** Provider's own text. Never written by the app. */
  title: string;
  severity: NoticeSeverity;
}

export interface TruckRoute {
  /** Id of the provider that calculated this route ("here"). */
  providerId: string;
  providerName: string;
  /** Route geometry as a flexible-polyline string (compact, so it can be stored with the journey). */
  encodedPolyline: string;
  distanceM: number;
  /** Driving time in seconds as estimated by the provider for the whole route. */
  durationS: number;
  notices: RouteNotice[];
  /**
   * Toll collection points the provider reported for this route. `undefined` = tolls were not requested with
   * this route; `[]` = requested, and the provider reported none.
   */
  tolls?: ProviderToll[];
  /** Where this route starts (the journey start, or the position the route was recalculated from). */
  origin: GeoPoint;
  destination: GeoPoint;
  calculatedAt: string;
}

/** Why a route could not be produced. `message` is safe to show to the driver. */
export type RouteErrorCode = 'NOT_CONFIGURED' | 'NETWORK' | 'NO_ROUTE' | 'REJECTED' | 'BAD_RESPONSE';

export class RoutingError extends Error {
  code: RouteErrorCode;
  constructor(code: RouteErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface TruckRoutingProvider {
  id: string;
  name: string;
  isConfigured(): boolean;
  /** What is missing when not configured. */
  missingConfiguration(): string;
  calculate(request: RouteRequest): Promise<TruckRoute>;
}

/** The sentence shown whenever a truck-specific route is not available. Exact wording is a product requirement. */
export const TRUCK_ROUTE_UNAVAILABLE = 'Truck-specific route verification is unavailable. Check road restrictions before travelling.';

/** Always shown with a route: a truck route is not a guarantee. */
export const TRUCK_ROUTE_DISCLAIMER = 'Calculated for your truck profile. Road data in India may be incomplete: always follow road signs and check restrictions before travelling.';
