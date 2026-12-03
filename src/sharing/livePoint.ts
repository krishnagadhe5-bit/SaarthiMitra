import * as Location from 'expo-location';
import type { LivePoint } from './liveShare';

/** Reads the phone's GPS (foreground only). Throws if there is no permission or no fix. */
export async function readCurrentPoint(): Promise<LivePoint> {
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy ?? null, at: new Date(pos.timestamp).toISOString() };
}
