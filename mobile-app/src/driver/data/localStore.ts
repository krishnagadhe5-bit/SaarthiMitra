import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * The only place that touches the phone's storage for the driver's own logs.
 * Repositories (fuel log, journey, FASTag, toll) sit on top of this, and screens only talk to repositories,
 * so replacing local storage with a backend later means replacing the repositories, not the screens.
 *
 * Unlike the app's caches, a failed write here throws: the driver must be told when something was NOT saved.
 */
const PREFIX = 'sm_driver_data_';

/** Storage key for one driver's named collection. */
export const dataKey = (userId: string, name: string): string => `${PREFIX}${userId}_${name}`;

export async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback; // unreadable data is treated as empty rather than crashing the screen
  }
}

export async function writeJson<T>(key: string, value: T): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function removeKey(key: string): Promise<void> {
  await AsyncStorage.removeItem(key);
}

/** Deletes every driver log stored on this phone (Settings → Delete local data). */
export async function clearAllDriverData(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const mine = keys.filter((k) => k.startsWith(PREFIX));
  if (mine.length) await AsyncStorage.multiRemove(mine);
}
