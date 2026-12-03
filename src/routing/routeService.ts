import { repositories } from '../data';
import { tollSource } from '../config/services';
import type { GeoPoint } from '../types';
import { activeTruckRouting, truckRoutingMissingConfiguration } from './registry';
import { RoutingError, type TruckRoute } from './types';
import type { TruckRoutingProfile } from '../utils/truckProfile';

/**
 * Calculates a truck route for a journey and stores it with the journey. Requests for the same journey that
 * overlap (several screens open at once) share one call, so the routing service is billed once.
 */
const inflight = new Map<string, Promise<TruckRoute>>();

type Listener = (journeyId: string, route: TruckRoute) => void;
const listeners = new Set<Listener>();

/** Be told whenever a new route has been calculated for a journey. Returns an unsubscribe function. */
export function onRouteCalculated(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface CalculateInput {
  userId: string;
  journeyId: string;
  origin: GeoPoint;
  destination: GeoPoint;
  vehicle: TruckRoutingProfile;
}

export function calculateAndStoreRoute(input: CalculateInput): Promise<TruckRoute> {
  const existing = inflight.get(input.journeyId);
  if (existing) return existing;
  const provider = activeTruckRouting();
  if (!provider) return Promise.reject(new RoutingError('NOT_CONFIGURED', truckRoutingMissingConfiguration()));
  const job = (async () => {
    const route = await provider.calculate({ origin: input.origin, destination: input.destination, vehicle: input.vehicle, includeTolls: tollSource() === provider.id });
    await repositories.route.save(input.userId, input.journeyId, route);
    listeners.forEach((l) => l(input.journeyId, route));
    return route;
  })();
  inflight.set(input.journeyId, job);
  const done = () => inflight.delete(input.journeyId);
  job.then(done, done);
  return job;
}
