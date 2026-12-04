import type { DriverRepositories } from './repositories';
import { localRepositories } from './localRepositories';

export type { DriverRepositories, FastagRepository, FuelLogRepository, JourneyRepository, RouteRepository, TollRepository } from './repositories';
export { clearAllDriverData } from './localStore';

/**
 * The single switch point for where the driver's logs live. Today: on this phone.
 * When a backend exists, export an API-backed implementation of DriverRepositories here instead.
 */
export const repositories: DriverRepositories = localRepositories;
