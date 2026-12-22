/**
 * Emergency (SOS / tyre burst) submissions that could not reach the server.
 * They are stored on the phone, shown prominently as "NOT SENT", retried when the network returns
 * (safe because the server de-duplicates by clientRequestId), and can be sent via SMS fallback.
 */
import * as SMS from 'expo-sms';
// The app's Alert wrapper: translated, and shown in a browser too (react-native's Alert is silent on web).
import { Alert } from '../components/T';
import { api, type BreakdownInput, type TyreInput } from '../api/endpoints';
import { ApiError } from '../api/client';
import { SOS_SMS_NUMBER, EMERGENCY_HELPLINE } from '../config/env';
import { isPendingTooOld, notDelivered, smsRecipient } from './emergencyRules';
import { getJson, setJson, KEYS } from './storage';
import { appendImage, type PickedImage } from './upload';
import { getCurrentLocation, mapsLink } from './location';
import { labelOf, BREAKDOWN_CATEGORIES } from '../constants/options';
import type { DriverProfile, ServiceRequest } from '../types';

export type DeliveryState = 'NOT_SENT' | 'SMS_OPENED';

export interface PendingEmergency {
  localId: string; // = clientRequestId
  kind: 'BREAKDOWN' | 'TYRE';
  input: BreakdownInput | TyreInput;
  images: PickedImage[];
  createdAt: string;
  state: DeliveryState;
  smsResult?: string;
  smsAt?: string;
  attempts: number;
  lastError?: string;
  /** The server refused it, so it is no longer retried by itself; `lastError` says why. */
  refused?: boolean;
  truckLabel?: string | null;
}

type Listener = (items: PendingEmergency[]) => void;
const listeners = new Set<Listener>();

export const listPending = () => getJson<PendingEmergency[]>(KEYS.pendingEmergencies, []);

async function save(items: PendingEmergency[]) {
  await setJson(KEYS.pendingEmergencies, items);
  listeners.forEach((l) => l(items));
}

export function subscribePending(l: Listener) {
  listeners.add(l);
  listPending().then(l);
  return () => {
    listeners.delete(l);
  };
}

export async function savePending(p: PendingEmergency) {
  const items = (await listPending()).filter((x) => x.localId !== p.localId);
  items.unshift(p);
  await save(items);
}

export async function removePending(localId: string) {
  await save((await listPending()).filter((x) => x.localId !== localId));
}

async function updatePending(localId: string, patch: Partial<PendingEmergency>) {
  const items = await listPending();
  await save(items.map((x) => (x.localId === localId ? { ...x, ...patch } : x)));
}

/** Uploads damage photos. Failures here never undo the request; the caller is told how many failed. */
export async function uploadImages(requestId: string, images: PickedImage[]): Promise<{ ok: number; failed: number; request?: ServiceRequest }> {
  if (!images.length) return { ok: 0, failed: 0 };
  const form = new FormData();
  images.forEach((img) => appendImage(form, 'files', img));
  form.append('descriptions', JSON.stringify(images.map((i) => i.description || '')));
  try {
    const request = await api.uploadRequestMedia(requestId, form);
    return { ok: images.length, failed: 0, request };
  } catch {
    return { ok: 0, failed: images.length };
  }
}

export interface SubmitOutcome {
  request?: ServiceRequest;
  /** Request is stored on the phone, NOT on the server. */
  pending?: PendingEmergency;
  photoUploadFailed?: number;
  error?: ApiError;
}

/** Submit an emergency. Whenever it did not get through it is saved locally as NOT SENT – never discarded. */
export async function submitEmergency(kind: 'BREAKDOWN' | 'TYRE', input: BreakdownInput | TyreInput, images: PickedImage[], truckLabel?: string | null, isRetry = false): Promise<SubmitOutcome> {
  try {
    const request = kind === 'BREAKDOWN' ? await api.createBreakdown(input as BreakdownInput) : await api.createTyre(input as TyreInput);
    await removePending(input.clientRequestId);
    const up = await uploadImages(request.id, images);
    return { request: up.request || request, photoUploadFailed: up.failed };
  } catch (e) {
    const error = e instanceof ApiError ? e : new ApiError('Something went wrong', 0, 'UNKNOWN');
    if (notDelivered(error)) {
      const existing = (await listPending()).find((x) => x.localId === input.clientRequestId);
      if (isRetry && !existing) return { error }; // the driver discarded it while it was being retried
      const pending: PendingEmergency = existing
        ? { ...existing, attempts: existing.attempts + 1, lastError: error.message, refused: false }
        : { localId: input.clientRequestId, kind, input, images, createdAt: new Date().toISOString(), state: 'NOT_SENT', attempts: 1, lastError: error.message, truckLabel };
      await savePending(pending);
      return { pending, error };
    }
    return { error };
  }
}

/** True when this queued request is too old to be re-sent automatically (30 minutes). */
export const isTooOld = (p: PendingEmergency) => isPendingTooOld(p.createdAt);

/**
 * Retry locally saved emergencies (idempotent on the server). A request older than 30 minutes is NOT re-sent
 * automatically: the driver may have moved, so it waits for "Send again with my current location".
 */
export function retryPending(): Promise<ServiceRequest[]> {
  retrying ??= sendPending().finally(() => { retrying = null; });
  return retrying;
}
let retrying: Promise<ServiceRequest[]> | null = null;

/** True when there is a saved request the app should keep trying to send by itself. */
export const hasRetryable = (items: PendingEmergency[]) => items.some((p) => !p.refused && !isTooOld(p));

async function sendPending(): Promise<ServiceRequest[]> {
  const items = await listPending();
  const done: ServiceRequest[] = [];
  for (const p of items) {
    if (isTooOld(p)) continue;
    const r = await submitEmergency(p.kind, p.input, p.images, p.truckLabel, true);
    if (r.request) done.push(r.request);
    else if (r.error && !notDelivered(r.error)) {
      // e.g. an active request already exists – keep it visible with the reason.
      await updatePending(p.localId, { lastError: r.error.message, refused: true });
    } else break; // the server cannot be reached now, so the others would fail too
  }
  return done;
}

/**
 * Re-sends a saved request after taking a fresh GPS fix. The request details are kept; only the location
 * and the saved time are replaced. Returns locationError when no fresh location could be read.
 */
export async function resendWithCurrentLocation(localId: string): Promise<SubmitOutcome & { locationError?: string }> {
  const p = (await listPending()).find((x) => x.localId === localId);
  if (!p) return { error: new ApiError('This request is no longer saved on the phone.', 0, 'UNKNOWN') };
  const fix = await getCurrentLocation(true, { maxAgeMs: 2 * 60 * 1000, timeoutMs: 15000 });
  if (!fix.payload) return { locationError: fix.error || 'Could not get your current location. Turn on GPS and try again.' };
  const input = { ...p.input, location: fix.payload } as BreakdownInput | TyreInput;
  await updatePending(localId, { input, createdAt: new Date().toISOString(), state: 'NOT_SENT', refused: false });
  return submitEmergency(p.kind, input, p.images, p.truckLabel);
}

export function buildSmsText(p: PendingEmergency, profile: DriverProfile | null) {
  const loc = p.input.location;
  const what = p.kind === 'BREAKDOWN'
    ? `BREAKDOWN: ${labelOf(BREAKDOWN_CATEGORIES, (p.input as BreakdownInput).category)}`
    : `TYRE BURST: ${(p.input as TyreInput).damagedCount} tyre(s), size ${(p.input as TyreInput).tyreSize}${(p.input as TyreInput).preferredShop ? `, preferred shop ${(p.input as TyreInput).preferredShop?.name}` : ''}`;
  return [
    'SAARTHIMITRA SOS',
    `Driver: ${profile?.fullName ?? 'Unknown'} (${profile ? `${profile.countryCode}${profile.phone}` : ''})`,
    p.truckLabel ? `Truck: ${p.truckLabel}` : null,
    what,
    `GPS: ${loc.lat.toFixed(6)},${loc.lng.toFixed(6)}`,
    mapsLink(loc),
    `Ref: ${p.localId.slice(0, 12)}`,
    `Time: ${new Date(p.createdAt).toLocaleString()}`,
  ].filter(Boolean).join('\n');
}

/**
 * SMS fallback using the phone's own SMS app. The driver presses Send in the SMS app.
 * The app can only report that the SMS app was opened; it cannot confirm delivery or server receipt.
 */
export async function sendSmsFallback(p: PendingEmergency, profile: DriverProfile | null): Promise<boolean> {
  // Never "no number": with no SOS number and no emergency contact the text goes to the national helpline.
  const { number: recipient } = smsRecipient(SOS_SMS_NUMBER, profile?.emergencyContact, EMERGENCY_HELPLINE);
  const available = await SMS.isAvailableAsync().catch(() => false);
  if (!available) {
    Alert.alert('SMS not available', 'This device cannot send SMS. Please call 112 or your emergency contact.');
    return false;
  }
  const { result } = await SMS.sendSMSAsync([recipient], buildSmsText(p, profile));
  await updatePending(p.localId, { state: 'SMS_OPENED', smsResult: result, smsAt: new Date().toISOString() });
  return true;
}
