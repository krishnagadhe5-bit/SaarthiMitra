import { hereProvider } from './hereProvider';
import type { TruckRoutingProvider } from './types';

/**
 * The truck-routing provider used for journeys. To switch provider, or add another, implement
 * TruckRoutingProvider (routing/types.ts) and return it here. Providers are tried in order and the first
 * configured one is used; the journey screens never mention a provider by name.
 */
const PROVIDERS: TruckRoutingProvider[] = [hereProvider];

export function activeTruckRouting(): TruckRoutingProvider | null {
  return PROVIDERS.find((p) => p.isConfigured()) ?? null;
}

/** What to tell the driver when no provider is configured. */
export function truckRoutingMissingConfiguration(): string {
  return PROVIDERS[0].missingConfiguration();
}
