import type { TruckRoute } from '../routing/types';
import type { FastagInfo, FuelEntry, FuelEntryInput, Journey, JourneyInput, JourneyStatus, TollInfo, TollInput } from '../types/logs';

/**
 * Contracts for the driver's logs. The implementations in this folder keep data on the phone; a backend
 * implementation can replace them later without changing any screen.
 */
export interface FuelLogRepository {
  list(userId: string): Promise<FuelEntry[]>;
  get(userId: string, id: string): Promise<FuelEntry | null>;
  /** Creates an entry, or updates it when `id` is given. */
  save(userId: string, input: FuelEntryInput, id?: string): Promise<FuelEntry>;
  remove(userId: string, id: string): Promise<void>;
}

export interface JourneyRepository {
  /** The journey in progress, or null. */
  getActive(userId: string): Promise<Journey | null>;
  /** Starts a journey. Refuses (throws) if one is already in progress. */
  start(userId: string, input: JourneyInput): Promise<Journey>;
  /** Records the status the driver chose. Refuses (throws) if there is no journey in progress. */
  updateStatus(userId: string, status: JourneyStatus): Promise<Journey>;
  /** Ends the journey in progress and keeps it in the history. */
  end(userId: string): Promise<Journey>;
  /** Finished journeys, newest first. */
  history(userId: string): Promise<Journey[]>;
}

export interface FastagRepository {
  get(userId: string): Promise<FastagInfo>;
  save(userId: string, info: Pick<FastagInfo, 'balance' | 'lowBalanceThreshold' | 'tagNote'>): Promise<FastagInfo>;
}

export interface TollRepository {
  get(userId: string): Promise<TollInfo | null>;
  save(userId: string, input: TollInput): Promise<TollInfo>;
  clear(userId: string): Promise<void>;
}

/** The last truck route calculated for a journey. */
export interface RouteRepository {
  get(userId: string, journeyId: string): Promise<TruckRoute | null>;
  save(userId: string, journeyId: string, route: TruckRoute): Promise<void>;
  clear(userId: string, journeyId: string): Promise<void>;
}

export interface DriverRepositories {
  fuel: FuelLogRepository;
  route: RouteRepository;
  journey: JourneyRepository;
  fastag: FastagRepository;
  toll: TollRepository;
}
