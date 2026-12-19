import { Directory, File, Paths } from 'expo-file-system';
import { refreshSession } from '../api/client';
import { API_ORIGIN } from '../config/env';
import { tokenStore } from './storage';

/**
 * Saves one of the driver's stored photos (profile, licence, truck, request photos) on the phone and returns its
 * local address. The photo is downloaded with the current login token, exactly like the app's other server calls,
 * instead of asking the image view to send the token: that made every photo come back 401 and show blank.
 * If the server says the token is no longer valid, the login is renewed once and the download is tried again.
 */
export async function downloadPhoto(path: string): Promise<string> {
  const folder = new Directory(Paths.cache, 'driver-photos');
  // The file id in the path is random and the content never changes, so the path is a safe file name.
  const target = new File(folder, `${path.replace(/[^A-Za-z0-9_-]/g, '_')}.img`);
  if (target.exists) return target.uri;
  if (!folder.exists) folder.create({ idempotent: true });
  const attempt = async () => {
    const token = (await tokenStore.get())?.accessToken;
    return File.downloadFileAsync(`${API_ORIGIN}${path}`, target, { headers: token ? { Authorization: `Bearer ${token}` } : {}, idempotent: true });
  };
  try {
    return (await attempt()).uri;
  } catch (e) {
    if (!String(e).includes('401') || !(await refreshSession())) throw e;
    return (await attempt()).uri;
  }
}
