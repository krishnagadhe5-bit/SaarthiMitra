import { dataKey, readJson, removeKey, writeJson } from '../data/localStore';
import type { LiveShareState } from '../types/logs';
import { httpLiveShareProvider, LiveShareError, type LivePoint, type LiveShareProvider, type LiveShareSession } from './liveShare';

/**
 * Runs a live-share session: creates the link, sends the position now and then, and stops on request.
 *
 * Honest limits:
 *  - Updates are sent only while the app is open (the app has no background location permission).
 *  - The state is ACTIVE only after the service created the link. If a position update fails the state stays
 *    ACTIVE but `lastError` says so, and `lastUpdateAt` shows the last time a position really reached the service.
 */
export interface ShareStatus {
  state: LiveShareState;
  session: LiveShareSession | null;
  /** ISO time of the last position the service accepted. */
  lastUpdateAt: string | null;
  lastError: string | null;
}

/** How often (ms) the position is sent while sharing. */
export const UPDATE_INTERVAL_MS = 30000;
/** The link lives for the journey, but never longer than this many minutes. */
export const MAX_SHARE_MINUTES = 12 * 60;

let provider: LiveShareProvider = httpLiveShareProvider;
let session: LiveShareSession | null = null;
let lastUpdateAt: string | null = null;
let lastError: string | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let currentUser: string | null = null;
let getPoint: (() => Promise<LivePoint>) | null = null;
const listeners = new Set<(s: ShareStatus) => void>();

/** For tests and for swapping in a different live-share service. */
export function setLiveShareProvider(p: LiveShareProvider): void {
  provider = p;
}

export function getShareStatus(): ShareStatus {
  const state: LiveShareState = !provider.isConfigured() ? 'UNAVAILABLE' : session ? 'ACTIVE' : 'INACTIVE';
  return { state, session, lastUpdateAt, lastError };
}

export function subscribeShare(listener: (s: ShareStatus) => void): () => void {
  listeners.add(listener);
  listener(getShareStatus());
  return () => {
    listeners.delete(listener);
  };
}

const publish = (): void => listeners.forEach((l) => l(getShareStatus()));
const sessionKey = (userId: string) => dataKey(userId, 'live_share');

async function sendPosition(): Promise<void> {
  if (!session || !getPoint) return;
  try {
    const point = await getPoint();
    await provider.update(session, point);
    lastUpdateAt = point.at;
    lastError = null;
  } catch (e) {
    lastError = e instanceof Error ? e.message : 'The position could not be sent.';
  }
  publish();
}

function schedule(): void {
  if (timer) clearInterval(timer);
  timer = setInterval(() => { void sendPosition(); }, UPDATE_INTERVAL_MS);
}

export interface StartSharingInput {
  userId: string;
  journeyId: string;
  /** The driver's explicit consent. Sharing never starts without it. */
  consent: true;
  getPoint: () => Promise<LivePoint>;
}

/** Creates the temporary link and begins sending the position. Throws LiveShareError if the service says no. */
export async function startSharing(input: StartSharingInput): Promise<LiveShareSession> {
  if (!input.consent) throw new LiveShareError('REJECTED', 'Sharing needs your consent.');
  if (!provider.isConfigured()) throw new LiveShareError('NOT_CONFIGURED', provider.missingConfiguration());
  if (session) return session;
  const created = await provider.start({ journeyId: input.journeyId, expiresInMinutes: MAX_SHARE_MINUTES });
  session = { ...created, journeyId: input.journeyId, startedAt: new Date().toISOString() };
  currentUser = input.userId;
  getPoint = input.getPoint;
  lastUpdateAt = null;
  lastError = null;
  await writeJson(sessionKey(input.userId), session);
  schedule();
  publish();
  void sendPosition(); // the first position goes out straight away
  return session;
}

/** Stops sharing and asks the service to close the link. Local state is cleared even if the service cannot be reached. */
export async function stopSharing(userId: string): Promise<{ closedOnService: boolean }> {
  const s = session ?? (await readJson<LiveShareSession | null>(sessionKey(userId), null));
  if (timer) clearInterval(timer);
  timer = null;
  session = null;
  getPoint = null;
  currentUser = null;
  lastUpdateAt = null;
  await removeKey(sessionKey(userId));
  let closed = true;
  if (s) {
    try {
      await provider.stop(s);
      lastError = null;
    } catch (e) {
      closed = false;
      lastError = e instanceof Error ? e.message : 'The link could not be closed on the service.';
    }
  }
  publish();
  return { closedOnService: closed };
}

/**
 * After the app restarts: continue an earlier session if its journey is still in progress and the link has not
 * expired, otherwise close it.
 */
export async function resumeSharing(userId: string, activeJourneyId: string | null, point: () => Promise<LivePoint>): Promise<void> {
  if (session) return;
  const saved = await readJson<LiveShareSession | null>(sessionKey(userId), null);
  if (!saved) return;
  const expired = Date.parse(saved.expiresAt) <= Date.now();
  if (expired || saved.journeyId !== activeJourneyId || !provider.isConfigured()) {
    await stopSharing(userId);
    return;
  }
  session = saved;
  currentUser = userId;
  getPoint = point;
  schedule();
  publish();
  void sendPosition();
}

/** Test helper: forgets the in-memory session as if the app had restarted (stored session is kept). */
export function __forgetRunningSessionForTests(): void {
  if (timer) clearInterval(timer);
  timer = null;
  session = null;
  getPoint = null;
  currentUser = null;
}

/** The driver the running session belongs to (null when not sharing). */
export const sharingUser = (): string | null => currentUser;
