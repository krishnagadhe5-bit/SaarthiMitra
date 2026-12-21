import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import type { AppNotification, DriverProfile, FoodPlace, Provider, Truck } from '../types';

/** Everything the local server remembers about one driver on this phone. */
export interface Account {
  id: string;
  profile: DriverProfile;
  trucks: Truck[];
  notifications: AppNotification[];
  reports: { id: string; requestId: string | null; category: string; description: string; at: string }[];
}

export interface LocalDb {
  version: 2;
  accounts: Account[];
  currentId: string | null;
  /** Registration waiting for the dummy OTP. */
  pendingReg: { fields: Record<string, unknown>; phone: string; countryCode: string } | null;
  /** Places last returned by OpenStreetMap, so a place opened from a list can be shown again. */
  places: Record<string, Provider | FoodPlace>;
}

const KEY = 'sm_local_db_v2';
let db: LocalDb | null = null;
let loading: Promise<LocalDb> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export const nowIso = () => new Date().toISOString();
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const fresh = (): LocalDb => ({ version: 2, accounts: [], currentId: null, pendingReg: null, places: {} });

async function load(): Promise<LocalDb> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalDb;
      if (parsed?.version === 2) return parsed;
    }
  } catch {
    /* start with an empty database */
  }
  return fresh();
}

export async function getDb(): Promise<LocalDb> {
  if (db) return db;
  if (!loading) loading = load().then((d) => { db = d; return d; });
  return loading;
}

/** Writes the database to the phone shortly after changes (batched). */
export function saveDb() {
  if (!db) return;
  installFlushHooks();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    AsyncStorage.setItem(KEY, JSON.stringify(db)).catch(() => {});
  }, 150);
}

/** Writes a pending batched save at once (QA BUG-1: a reload inside the 150 ms window lost the new account). */
export function flushDb() {
  if (!saveTimer || !db) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  AsyncStorage.setItem(KEY, JSON.stringify(db)).catch(() => {});
}

let hooksInstalled = false;
/** Flushes when the page is hidden or unloaded (web) and when the app leaves the foreground (phone). */
function installFlushHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushDb);
    window.addEventListener('beforeunload', flushDb);
  }
  // Guarded: AppState is missing where react-native is stubbed (Node self-tests).
  AppState?.addEventListener?.('change', (s) => {
    if (s !== 'active') flushDb();
  });
}

/** Remember places so their detail screen still works after a list was loaded (keeps the newest 300). */
export function rememberPlaces(d: LocalDb, items: (Provider | FoodPlace)[]) {
  for (const p of items) {
    delete d.places[p.id]; // so a place seen before counts as new again, and is not the first to be dropped below
    d.places[p.id] = p;
  }
  const ids = Object.keys(d.places);
  if (ids.length > 300) for (const id of ids.slice(0, ids.length - 300)) delete d.places[id];
}

/** Deletes every local account and saved place on this phone (Settings → Delete local data). */
export async function resetLocalDb() {
  db = fresh();
  await AsyncStorage.setItem(KEY, JSON.stringify(db)).catch(() => {});
}
