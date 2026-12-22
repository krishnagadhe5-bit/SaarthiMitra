import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { AuthTokens } from '../types';

const TOKEN_KEY = 'sm_auth_tokens';

/** Tokens live in the device keychain/keystore (SecureStore). Web has no keystore, so it falls back to AsyncStorage. */
export const tokenStore = {
  async get(): Promise<AuthTokens | null> {
    try {
      const raw = Platform.OS === 'web' ? await AsyncStorage.getItem(TOKEN_KEY) : await SecureStore.getItemAsync(TOKEN_KEY);
      return raw ? (JSON.parse(raw) as AuthTokens) : null;
    } catch {
      return null;
    }
  },
  async set(tokens: AuthTokens) {
    const raw = JSON.stringify(tokens);
    if (Platform.OS === 'web') await AsyncStorage.setItem(TOKEN_KEY, raw);
    else await SecureStore.setItemAsync(TOKEN_KEY, raw);
  },
  async clear() {
    try {
      if (Platform.OS === 'web') await AsyncStorage.removeItem(TOKEN_KEY);
      else await SecureStore.deleteItemAsync(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

export async function getJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function setJson(key: string, value: unknown) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable – non critical */
  }
}

export async function remove(key: string) {
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export const KEYS = {
  lang: 'sm_lang',
  profileCache: 'sm_cache_profile',
  trucksCache: 'sm_cache_trucks',
  activeCache: 'sm_cache_active',
  historyCache: (bucket: string) => `sm_cache_history_${bucket}`,
  notificationsCache: 'sm_cache_notifications',
  zonesCache: 'sm_cache_zones',
  lastLocation: 'sm_last_location',
  sosDraft: 'sm_draft_sos',
  tyreDraft: 'sm_draft_tyre',
  pendingEmergencies: 'sm_pending_emergencies',
  /** Whose unsent SOS was kept when their login expired (see clearUserData). */
  pendingOwner: 'sm_pending_owner',
  offlineQueue: 'sm_offline_queue',
  fatigue: 'sm_fatigue',
  onboardingSeen: 'sm_onboarding_seen',
};

/**
 * Clears all user-specific data on logout (keeps language preference). When the login merely expired the driver did
 * not ask for this, so an SOS that nobody has received yet stays on the phone until the same driver logs in again.
 */
export async function clearUserData({ keepUnsentSos = false } = {}) {
  if (keepUnsentSos) await setJson(KEYS.pendingOwner, (await getJson<{ id?: string } | null>(KEYS.profileCache, null))?.id ?? null);
  const keys = [KEYS.profileCache, KEYS.trucksCache, KEYS.activeCache, KEYS.notificationsCache, KEYS.sosDraft, KEYS.tyreDraft,
    ...(keepUnsentSos ? [] : [KEYS.pendingEmergencies, KEYS.pendingOwner]), KEYS.offlineQueue, KEYS.fatigue, KEYS.lastLocation, KEYS.zonesCache,
    ...['active', 'pending', 'completed', 'cancelled', 'all'].map(KEYS.historyCache)];
  try {
    await AsyncStorage.multiRemove(keys);
  } catch {
    /* ignore */
  }
}

/** After a login: a kept SOS belongs to the driver who wrote it and is never sent from someone else's account. */
export async function claimUnsentSos(driverId: string) {
  const owner = await getJson<string | null>(KEYS.pendingOwner, null);
  if (owner && owner !== driverId) await remove(KEYS.pendingEmergencies);
  await remove(KEYS.pendingOwner);
}
