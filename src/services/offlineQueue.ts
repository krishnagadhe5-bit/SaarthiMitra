/**
 * Queue for retryable NON-emergency actions (profile edits, feedback, reports, messages, read receipts).
 * Emergency requests are handled separately in emergency.ts and are never silently queued.
 */
import { apiRequest, ApiError } from '../api/client';
import { getJson, setJson, KEYS } from './storage';
import { uid } from '../utils/format';

export interface QueuedAction {
  id: string;
  label: string;
  method: 'POST' | 'PUT' | 'PATCH';
  path: string;
  body?: unknown;
  createdAt: string;
  attempts: number;
  status: 'PENDING' | 'FAILED';
  lastError?: string;
}

type Listener = (q: QueuedAction[]) => void;
const listeners = new Set<Listener>();
let flushing = false;

export const getQueue = () => getJson<QueuedAction[]>(KEYS.offlineQueue, []);

async function save(q: QueuedAction[]) {
  await setJson(KEYS.offlineQueue, q);
  listeners.forEach((l) => l(q));
}

export function subscribeQueue(l: Listener) {
  listeners.add(l);
  getQueue().then(l);
  return () => {
    listeners.delete(l);
  };
}

export async function enqueue(a: Omit<QueuedAction, 'id' | 'createdAt' | 'attempts' | 'status'>) {
  const q = await getQueue();
  q.push({ ...a, id: uid(), createdAt: new Date().toISOString(), attempts: 0, status: 'PENDING' });
  await save(q);
}

export async function removeAction(id: string) {
  await save((await getQueue()).filter((a) => a.id !== id));
}

/** Try now; if there is no network, queue it. Returns { queued } so the UI can say "saved, will sync". */
export async function runOrQueue<T>(label: string, method: QueuedAction['method'], path: string, body?: unknown): Promise<{ queued: boolean; result?: T }> {
  try {
    const result = await apiRequest<T>(path, { method, body });
    return { queued: false, result };
  } catch (e) {
    if (e instanceof ApiError && e.isNetworkError) {
      await enqueue({ label, method, path, body });
      return { queued: true };
    }
    throw e;
  }
}

/** Sends queued actions in order. Stops at the first network failure. */
export async function flushQueue(): Promise<{ sent: number; failed: number }> {
  if (flushing) return { sent: 0, failed: 0 };
  flushing = true;
  let sent = 0;
  let failed = 0;
  try {
    const q = await getQueue();
    const remaining: QueuedAction[] = [];
    let stop = false;
    for (const a of q) {
      if (stop || a.status === 'FAILED') {
        remaining.push(a);
        continue;
      }
      try {
        await apiRequest(a.path, { method: a.method, body: a.body });
        sent++;
      } catch (e) {
        if (e instanceof ApiError && e.isNetworkError) {
          remaining.push({ ...a, attempts: a.attempts + 1 });
          stop = true;
        } else {
          // Server rejected it (e.g. validation). Keep it visible as FAILED rather than dropping silently.
          failed++;
          remaining.push({ ...a, attempts: a.attempts + 1, status: 'FAILED', lastError: e instanceof Error ? e.message : 'Failed' });
        }
      }
    }
    await save(remaining);
  } finally {
    flushing = false;
  }
  return { sent, failed };
}
