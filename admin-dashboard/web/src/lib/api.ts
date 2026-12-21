export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Options = { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown; signal?: AbortSignal };

/**
 * Single entry point for API calls. Sends the session cookie (same origin),
 * the CSRF header the server requires, and normalises errors into ApiError.
 */
export async function api<T>(path: string, { method = 'GET', body, signal }: Options = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        'X-SM-Admin': '1',
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError('Cannot reach the admin server. Check your connection and that the API is running.', 0, 'network');
  }

  let data: unknown = null;
  try { data = await res.json(); } catch { /* empty body */ }

  if (!res.ok) {
    const e = (data as { error?: { message?: string; code?: string } } | null)?.error;
    if (res.status === 401 && !path.startsWith('/auth/')) {
      window.dispatchEvent(new CustomEvent('sm:unauthorized'));
    }
    throw new ApiError(e?.message ?? `Request failed (${res.status}).`, res.status, e?.code);
  }
  return data as T;
}

/** Sends a file as it is (e.g. an .xlsx import), with the same session, header and error handling as api(). */
export async function apiUpload<T>(path: string, file: Blob): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-SM-Admin': '1', Accept: 'application/json', 'Content-Type': 'application/octet-stream' },
      body: file,
    });
  } catch {
    throw new ApiError('Cannot reach the admin server. Check your connection and that the API is running.', 0, 'network');
  }
  const data = (await res.json().catch(() => null)) as { error?: { message?: string; code?: string } } | null;
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new CustomEvent('sm:unauthorized'));
    throw new ApiError(data?.error?.message ?? `Request failed (${res.status}).`, res.status, data?.error?.code);
  }
  return data as T;
}

/** Build a query string from defined, non-empty values. */
export function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== false) sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}
