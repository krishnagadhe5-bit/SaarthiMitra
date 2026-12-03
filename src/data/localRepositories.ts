import type { FastagInfo, FuelEntry, FuelEntryInput, Journey, JourneyInput, JourneyStatus, TollInfo, TollInput } from '../types/logs';
import { DEFAULT_LOW_BALANCE } from '../types/logs';
import { sortFuelEntries } from '../utils/fuel';
import { uid } from '../utils/format';
import { dataKey, readJson, writeJson, removeKey } from './localStore';
import type { DriverRepositories, FastagRepository, FuelLogRepository, JourneyRepository, RouteRepository, TollRepository } from './repositories';
import type { TruckRoute } from '../routing/types';

const nowIso = (): string => new Date().toISOString();
const MAX_JOURNEY_HISTORY = 30;

// ---------------- Fuel log ----------------
const fuelKey = (userId: string) => dataKey(userId, 'fuel');

const localFuel: FuelLogRepository = {
  async list(userId) {
    return sortFuelEntries(await readJson<FuelEntry[]>(fuelKey(userId), []));
  },
  async get(userId, id) {
    return (await readJson<FuelEntry[]>(fuelKey(userId), [])).find((e) => e.id === id) ?? null;
  },
  async save(userId, input: FuelEntryInput, id) {
    const all = await readJson<FuelEntry[]>(fuelKey(userId), []);
    const ts = nowIso();
    let saved: FuelEntry;
    if (id) {
      const existing = all.find((e) => e.id === id);
      if (!existing) throw new Error('This fuel entry no longer exists.');
      saved = { ...existing, ...input, id, updatedAt: ts };
      await writeJson(fuelKey(userId), all.map((e) => (e.id === id ? saved : e)));
    } else {
      saved = { ...input, id: uid(), createdAt: ts, updatedAt: ts };
      await writeJson(fuelKey(userId), [...all, saved]);
    }
    return saved;
  },
  async remove(userId, id) {
    const all = await readJson<FuelEntry[]>(fuelKey(userId), []);
    await writeJson(fuelKey(userId), all.filter((e) => e.id !== id));
  },
};

// ---------------- Journey ----------------
const activeKey = (userId: string) => dataKey(userId, 'journey_active');
const historyKey = (userId: string) => dataKey(userId, 'journey_history');

const localJourney: JourneyRepository = {
  async getActive(userId) {
    return readJson<Journey | null>(activeKey(userId), null);
  },
  async start(userId, input: JourneyInput) {
    if (await readJson<Journey | null>(activeKey(userId), null)) throw new Error('A journey is already in progress. End it before starting a new one.');
    const ts = nowIso();
    const journey: Journey = {
      id: uid(), origin: input.origin.trim(), destination: input.destination.trim(), originPoint: input.originPoint ?? null, destinationPoint: input.destinationPoint ?? null, truckId: input.truckId, registrationNumber: input.registrationNumber,
      startedAt: ts, endedAt: null, status: 'DRIVING', history: [{ status: 'DRIVING', at: ts }],
    };
    await writeJson(activeKey(userId), journey);
    return journey;
  },
  async updateStatus(userId, status: JourneyStatus) {
    const current = await readJson<Journey | null>(activeKey(userId), null);
    if (!current) throw new Error('There is no journey in progress.');
    const updated: Journey = { ...current, status, history: [...current.history, { status, at: nowIso() }] };
    await writeJson(activeKey(userId), updated);
    return updated;
  },
  async end(userId) {
    const current = await readJson<Journey | null>(activeKey(userId), null);
    if (!current) throw new Error('There is no journey in progress.');
    const finished: Journey = { ...current, endedAt: nowIso() };
    const past = await readJson<Journey[]>(historyKey(userId), []);
    await writeJson(historyKey(userId), [finished, ...past].slice(0, MAX_JOURNEY_HISTORY));
    await removeKey(activeKey(userId));
    // The journey's route (and the toll plazas stored with it) is no longer needed once the journey has ended.
    await removeKey(routeKey(userId, current.id));
    return finished;
  },
  async history(userId) {
    return readJson<Journey[]>(historyKey(userId), []);
  },
};

// ---------------- FASTag ----------------
const fastagKey = (userId: string) => dataKey(userId, 'fastag');
const EMPTY_FASTAG: FastagInfo = { balance: null, lowBalanceThreshold: DEFAULT_LOW_BALANCE, tagNote: '', updatedAt: null };

const localFastag: FastagRepository = {
  async get(userId) {
    return { ...EMPTY_FASTAG, ...(await readJson<Partial<FastagInfo>>(fastagKey(userId), {})) };
  },
  async save(userId, info) {
    const saved: FastagInfo = { balance: info.balance, lowBalanceThreshold: info.lowBalanceThreshold, tagNote: info.tagNote.trim(), updatedAt: nowIso() };
    await writeJson(fastagKey(userId), saved);
    return saved;
  },
};

// ---------------- Upcoming toll ----------------
const tollKey = (userId: string) => dataKey(userId, 'toll');

const localToll: TollRepository = {
  async get(userId) {
    return readJson<TollInfo | null>(tollKey(userId), null);
  },
  async save(userId, input: TollInput) {
    const saved: TollInfo = { name: input.name.trim(), distanceKm: input.distanceKm, charge: input.charge, note: input.note.trim(), updatedAt: nowIso() };
    await writeJson(tollKey(userId), saved);
    return saved;
  },
  async clear(userId) {
    await removeKey(tollKey(userId));
  },
};

// ---------------- Journey route (cached so the routing service is not billed on every screen open) ----------------
const routeKey = (userId: string, journeyId: string) => dataKey(userId, `route_${journeyId}`);

const localRoute: RouteRepository = {
  async get(userId, journeyId) {
    return readJson<TruckRoute | null>(routeKey(userId, journeyId), null);
  },
  async save(userId, journeyId, route) {
    await writeJson(routeKey(userId, journeyId), route);
  },
  async clear(userId, journeyId) {
    await removeKey(routeKey(userId, journeyId));
  },
};

/** Repositories that keep the data on this phone. */
export const localRepositories: DriverRepositories = { fuel: localFuel, journey: localJourney, fastag: localFastag, toll: localToll, route: localRoute };
