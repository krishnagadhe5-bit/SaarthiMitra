import { API_ORIGIN, API_URL, API_URL_SOURCE, REQUEST_TIMEOUT_MS } from '../config/env';
import { tokenStore } from '../services/storage';
import type { AuthTokens } from '../types';
import { ApiError } from './errors';
import { LOCAL_MODE } from '../local/config';
import { isPhonePath, localRequest } from '../local/server';

export { ApiError };

let onSessionExpired: (() => void) | null = null;
export const setSessionExpiredHandler = (fn: (() => void) | null) => {
  onSessionExpired = fn;
};

/** `unreachable`: the server gave no verdict (weak network, server error), so the driver stays logged in. */
type RefreshResult = 'renewed' | 'rejected' | 'unreachable';
let refreshing: Promise<RefreshResult> | null = null;

async function refreshTokens(): Promise<RefreshResult> {
  const tokens = await tokenStore.get();
  if (!tokens?.refreshToken) return 'rejected';
  try {
    const res = await fetchWithTimeout(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: tokens.refreshToken }),
    });
    if (res.status === 401) return 'rejected';
    if (!res.ok) return 'unreachable';
    const next = (await res.json()) as AuthTokens;
    await tokenStore.set(next);
    return 'renewed';
  } catch {
    return 'unreachable';
  }
}

/** Refreshes the login (one refresh at a time, shared with apiRequest). Stored photos are downloaded by services/authPhoto.ts, not by apiRequest, so it calls this when the server says its token is no longer valid. */
export const refreshSession = async (): Promise<boolean> => (await renewOnce()) === 'renewed';

function renewOnce(): Promise<RefreshResult> {
  if (!refreshing) refreshing = refreshTokens().finally(() => { refreshing = null; });
  return refreshing;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  form?: FormData;
  auth?: boolean;
  timeoutMs?: number;
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const { method = 'GET', body, form, auth = true, timeoutMs } = opts;

  // Local mode (no backend): answered on the phone by local/server.ts. No SaarthiMitra server is contacted.
  // Nearby-place lookups are answered on the phone in every mode (see isPhonePath).
  if (LOCAL_MODE || isPhonePath(path)) {
    try {
      return await localRequest<T>(method, path, { body, form });
    } catch (e) {
      if (LOCAL_MODE && e instanceof ApiError && e.status === 401 && auth) {
        await tokenStore.clear();
        onSessionExpired?.();
      }
      throw e;
    }
  }
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (auth) {
    const tokens = await tokenStore.get();
    if (tokens?.accessToken) headers.Authorization = `Bearer ${tokens.accessToken}`;
  }
  let payload: BodyInit | undefined;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetchWithTimeout(`${API_URL}${path}`, { method, headers, body: payload }, timeoutMs ?? (form ? 60000 : REQUEST_TIMEOUT_MS));
  } catch (e) {
    const aborted = e instanceof Error && e.name === 'AbortError';
    if (__DEV__) {
      // The real cause (e.g. "Network request failed" = nothing listening / blocked by firewall / wrong IP).
      console.warn(`[api] ${method} ${API_URL}${path} failed before reaching the server: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}. API_URL from ${API_URL_SOURCE}.`);
    }
    const hint = __DEV__ ? ` (Tried ${API_ORIGIN} – is the backend running and on the same Wi-Fi?)` : '';
    throw new ApiError(
      (aborted ? 'The server took too long to respond. Please check your network.' : 'Cannot reach SaarthiMitra server. Check your internet connection.') + hint,
      0, aborted ? 'TIMEOUT' : 'NETWORK', undefined, true,
    );
  }

  if (res.status === 401 && auth && !retried) {
    const result = await renewOnce();
    if (result === 'renewed') return apiRequest<T>(path, opts, true);
    if (result === 'unreachable') throw new ApiError('Cannot reach SaarthiMitra server. Check your internet connection.', 0, 'NETWORK', undefined, true);
    await tokenStore.clear();
    onSessionExpired?.();
    throw new ApiError('Your session has expired. Please log in again.', 401, 'SESSION_EXPIRED');
  }

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok) {
    const err = (json as { error?: { message?: string; code?: string; details?: unknown } } | null)?.error;
    // NO_SERVICE: the server has nobody to deliver this kind of request to (e.g. tyre shops). Treated like
    // "not delivered", so an emergency stays on the phone as NOT SENT with its retry and SMS options.
    throw new ApiError(err?.message || `Request failed (${res.status})`, res.status, err?.code || 'ERROR', err?.details, err?.code === 'NO_SERVICE');
  }
  return json as T;
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
export const isNetworkError = (e: unknown) => e instanceof ApiError && e.isNetworkError;
