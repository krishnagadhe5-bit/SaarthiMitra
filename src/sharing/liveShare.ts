import { liveShareBaseUrl, liveShareStatus } from '../config/services';
import { tokenStore } from '../services/storage';

/**
 * Live location sharing: a temporary link that shows the truck's position to someone the driver chooses.
 *
 * This needs a SERVICE that stores the latest position and serves the link page – the phone alone cannot do it.
 * The app talks to that service through LiveShareProvider. The HTTP contract implemented below (the service must
 * provide it) is:
 *
 *   POST   {base}/live-shares                 body {journeyId, expiresInMinutes}
 *          → 201 {id, url, expiresAt, updateToken}        (url is the temporary link; updateToken only updates this share)
 *   PUT    {base}/live-shares/{id}/location   body {lat, lng, accuracyM, at}      header Authorization: Bearer {updateToken}
 *          → 204
 *   DELETE {base}/live-shares/{id}                                                header Authorization: Bearer {updateToken}
 *          → 204        (the link stops working immediately)
 *
 * Until such a service is configured (EXPO_PUBLIC_LIVE_SHARE_API_URL) live sharing is UNAVAILABLE and the app
 * never claims otherwise.
 */
export interface LiveShareSession {
  id: string;
  journeyId: string;
  /** The temporary link to give to the person who should follow the journey. */
  url: string;
  expiresAt: string;
  updateToken: string;
  startedAt: string;
}

export interface LivePoint {
  lat: number;
  lng: number;
  accuracyM: number | null;
  /** ISO time of the GPS reading. */
  at: string;
}

export type LiveShareErrorCode = 'NOT_CONFIGURED' | 'NETWORK' | 'REJECTED';

export class LiveShareError extends Error {
  code: LiveShareErrorCode;
  constructor(code: LiveShareErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface StartShareInput {
  journeyId: string;
  expiresInMinutes: number;
}

export interface CreatedShare {
  id: string;
  url: string;
  expiresAt: string;
  updateToken: string;
}

export interface LiveShareProvider {
  isConfigured(): boolean;
  missingConfiguration(): string;
  start(input: StartShareInput): Promise<CreatedShare>;
  update(session: LiveShareSession, point: LivePoint): Promise<void>;
  stop(session: LiveShareSession): Promise<void>;
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new LiveShareError('NETWORK', 'Could not reach the live-share service. Check your internet connection.');
  }
}

const reject = (what: string, status: number): LiveShareError => new LiveShareError('REJECTED', `The live-share service did not accept the ${what} (code ${status}).`);

export const httpLiveShareProvider: LiveShareProvider = {
  isConfigured: () => liveShareStatus().configured,
  missingConfiguration: () => liveShareStatus().missing,

  async start(input) {
    if (!liveShareStatus().configured) throw new LiveShareError('NOT_CONFIGURED', liveShareStatus().missing);
    const auth = (await tokenStore.get())?.accessToken;
    const res = await send(`${liveShareBaseUrl()}/live-shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      body: JSON.stringify(input),
    });
    if (res.status !== 201 && res.status !== 200) throw reject('request to start sharing', res.status);
    const json = (await res.json().catch(() => null)) as Partial<CreatedShare> | null;
    if (!json || !json.id || !json.url || !json.expiresAt || !json.updateToken) throw new LiveShareError('REJECTED', 'The live-share service returned an incomplete answer, so no link was created.');
    return { id: json.id, url: json.url, expiresAt: json.expiresAt, updateToken: json.updateToken };
  },

  async update(session, point) {
    const res = await send(`${liveShareBaseUrl()}/live-shares/${encodeURIComponent(session.id)}/location`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.updateToken}` },
      body: JSON.stringify(point),
    });
    if (res.status !== 204 && res.status !== 200) throw reject('location update', res.status);
  },

  async stop(session) {
    const res = await send(`${liveShareBaseUrl()}/live-shares/${encodeURIComponent(session.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.updateToken}` },
    });
    // 404/410 mean the link is already gone, which is what the driver wanted.
    if (res.status !== 204 && res.status !== 200 && res.status !== 404 && res.status !== 410) throw reject('request to stop sharing', res.status);
  },
};
