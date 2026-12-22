/**
 * Service layer for the Mechanic app, connected: every function calls the SaarthiMitra backend
 * (admin-dashboard/server, routes/mobile/mechanic.js). It mirrors lib/api.local.ts function for function,
 * and the backend enforces the same rules (approved mechanics only, one mechanic per request, own jobs only).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { MECHANIC_API_URL } from "../config";
import { supabaseEmailEnabled, supabaseSend, supabaseVerify } from "../../driver/auth/emailCode";
import type { JobStatus, LatLng, Mechanic, MechanicView, Notice, RequestView, ShopView } from "../types";
import type { CompletionInput, RequestFeed } from "./api.local";
import { HttpError } from "./errors";

const TOKEN_KEY = "sm_mechanic_token";
const TIMEOUT_MS = 20000;
const UPLOAD_TIMEOUT_MS = 90000;

// The sign-in token lives in the device keystore. Web has no keystore, so it falls back to AsyncStorage.
const tokens = {
  get: async (): Promise<string | null> => {
    try { return Platform.OS === "web" ? await AsyncStorage.getItem(TOKEN_KEY) : await SecureStore.getItemAsync(TOKEN_KEY); } catch { return null; }
  },
  set: (t: string) => (Platform.OS === "web" ? AsyncStorage.setItem(TOKEN_KEY, t) : SecureStore.setItemAsync(TOKEN_KEY, t)),
  clear: async () => {
    try { if (Platform.OS === "web") await AsyncStorage.removeItem(TOKEN_KEY); else await SecureStore.deleteItemAsync(TOKEN_KEY); } catch { /* nothing to clear */ }
  },
};


async function call<T>(method: "GET" | "POST" | "PATCH" | "PUT", path: string, body?: unknown, opts: { auth?: boolean; timeoutMs?: number } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.auth !== false) {
    const token = await tokens.get();
    if (!token) throw new HttpError("Please log in again.", 401);
    headers.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${MECHANIC_API_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
  } catch {
    throw new HttpError("Cannot reach the SaarthiMitra server. Check your internet connection and try again.", 0);
  } finally {
    clearTimeout(timer);
  }
  const json = (await res.json().catch(() => null)) as { error?: { message?: string; code?: string } } | null;
  if (!res.ok) {
    if (res.status === 401 && opts.auth !== false) await tokens.clear();
    throw new HttpError(json?.error?.message || "Something went wrong. Please try again.", res.status, json?.error?.code);
  }
  return json as T;
}

/** The phone's last known position, only if location is already allowed (never asks). */
async function knownPosition(): Promise<LatLng | null> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const p = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60000 });
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : null;
  } catch {
    return null;
  }
}

// ---------- auth ----------
// Email codes, as in the driver app: Supabase Auth emails the 6-digit code and checks it, and the server
// confirms Supabase's access token. The mobile number is only a contact number.
let confirmed: { email: string; token: string } | null = null;
const norm = (email: string) => email.trim().toLowerCase();

/** Supabase errors arrive as the driver app's ApiError; screens here read HttpError. */
async function viaSupabase<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    const err = e as { message?: string; status?: number; code?: string };
    throw new HttpError(err.message || "Something went wrong. Please try again.", err.status ?? 0, err.code);
  }
}

/** The server checks first (an account for LOGIN; a free email and mobile for REGISTER), then Supabase emails the code. */
export async function sendEmailCode(email: string, purpose: "LOGIN" | "REGISTER", mobile?: string): Promise<{ demoCode?: string; resendAfter: number }> {
  confirmed = null;
  if (!supabaseEmailEnabled()) throw new HttpError("Email codes are not set up in this app.", 0, "EMAIL_NOT_CONFIGURED");
  const r = await call<{ resendAfterSeconds?: number }>("POST", "/auth/email/start", { purpose, email: norm(email), mobile }, { auth: false }).catch((e) => {
    // A server from before mechanic email sign-in has no such route.
    if (e instanceof HttpError && e.code === "NOT_FOUND") throw new HttpError("Email sign-in is not available on the SaarthiMitra server yet. The server needs to be updated.", 404, "SERVER_OUTDATED");
    throw e;
  });
  await viaSupabase(supabaseSend(norm(email)));
  return { resendAfter: r.resendAfterSeconds ?? 60 };
}

/** A new code for the same sign-in. Only Supabase is asked, as in the driver app, so it is not a new start on the server. */
export async function resendEmailCode(email: string): Promise<{ demoCode?: string; resendAfter: number }> {
  confirmed = null;
  await viaSupabase(supabaseSend(norm(email)));
  return { resendAfter: 60 };
}

export async function verifyEmailCode(email: string, code: string): Promise<void> {
  confirmed = null;
  const token = await viaSupabase(supabaseVerify(norm(email), code.trim()));
  confirmed = { email: norm(email), token };
}
export const isEmailVerified = (email: string) => confirmed?.email === norm(email);

async function startSession(r: { token: string; mechanic: MechanicView }): Promise<MechanicView> {
  confirmed = null; // the code proves one sign-in only
  await tokens.set(r.token);
  return r.mechanic;
}

const notVerified = () => new HttpError("Verify your email address with the code first.", 400, "EMAIL_NOT_VERIFIED");

export async function registerMechanic(personal: Mechanic["personal"]): Promise<MechanicView> {
  if (!confirmed || confirmed.email !== norm(personal.email)) throw notVerified();
  return startSession(await call("POST", "/register", { personal, accessToken: confirmed.token }, { auth: false, timeoutMs: UPLOAD_TIMEOUT_MS }));
}

/** Log in with the email address. It must have just been verified with a code. */
export async function login(email: string): Promise<MechanicView> {
  if (!confirmed || confirmed.email !== norm(email)) throw notVerified();
  return startSession(await call("POST", "/auth/email/finish", { accessToken: confirmed.token }, { auth: false }));
}

export async function logout() {
  await call("POST", "/logout").catch(() => undefined);
  await tokens.clear();
}

export async function getMe(): Promise<MechanicView | null> {
  if (!(await tokens.get())) return null;
  try {
    return await call<MechanicView>("GET", "/me");
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) return null;
    throw e;
  }
}

// ---------- profile ----------
type Patch = Partial<Pick<Mechanic, "personal" | "garage" | "skills" | "availability" | "documents" | "bank" | "settings">>;

export async function updateMe(patch: Patch, completedStep?: number): Promise<MechanicView> {
  return call("PATCH", "/me", { patch, completedStep }, { timeoutMs: UPLOAD_TIMEOUT_MS });
}

export async function setAvailable(available: boolean): Promise<MechanicView> {
  return call("POST", "/availability", { available, ...(available ? await knownPosition() : null) });
}

/** The phone's position while the mechanic is Available (see components/useOnlinePosition.ts). */
export async function reportPosition(position: LatLng): Promise<void> {
  await call("POST", "/position", position);
}

export async function submitForVerification(): Promise<MechanicView> {
  return call("POST", "/submit");
}

/** Local mode only: when connected, staff review registrations in the admin console. */
export async function demoSetStatus(): Promise<MechanicView> {
  throw new Error("Not available");
}

// ---------- requests & jobs ----------
export async function listOpenRequests(): Promise<RequestFeed> {
  const p = await knownPosition();
  const r = await call<{ state?: string; reason?: string; blocked?: string; activeJobId?: string; distanceFrom?: "location" | "garage"; requests?: RequestFeed["requests"] }>("GET", `/requests${p ? `?lat=${p.lat}&lng=${p.lng}` : ""}`);
  // `blocked` may say why the list is empty ("not_approved", "unavailable") or a condition on a normal list ("no_location", "busy").
  const why = r.blocked ?? (r.state === "blocked" ? r.reason : undefined);
  if (why === "not_approved" || why === "unavailable") return { state: "blocked", reason: why, requests: [] };
  const flag = why === "no_location" || why === "busy" ? why : undefined;
  return { state: "ok", requests: r.requests ?? [], blocked: flag, activeJobId: r.activeJobId, distanceFrom: r.distanceFrom };
}

export async function getRequest(id: string): Promise<RequestView | null> {
  return call("GET", `/requests/${encodeURIComponent(id)}`);
}

export async function acceptRequest(id: string): Promise<RequestView> {
  return call("POST", `/requests/${encodeURIComponent(id)}/accept`);
}

export async function listJobs(kind: "active" | "history"): Promise<RequestView[]> {
  return call("GET", `/jobs?kind=${kind}`);
}

export async function getJob(id: string): Promise<RequestView | null> {
  return call("GET", `/jobs/${encodeURIComponent(id)}`);
}

export async function updateJobStatus(id: string, next: JobStatus): Promise<RequestView> {
  return call("POST", `/jobs/${encodeURIComponent(id)}/status`, { next });
}

/** Travelling / arrived, from the phone's location ("gps") or the mechanic's own tap ("manual"). */
export async function advanceTrip(id: string, to: "travelling" | "arrived", by: "gps" | "manual"): Promise<RequestView> {
  return call("POST", `/jobs/${encodeURIComponent(id)}/trip`, { to, by, ...(await knownPosition()) });
}

/**
 * Tells the backend where the mechanic is while on the way to a job. Once the mechanic is within
 * 1 km of the driver, the backend stops the driver cancelling the request.
 */
export async function reportJobPosition(id: string, position: LatLng): Promise<void> {
  await call("POST", `/jobs/${encodeURIComponent(id)}/position`, position);
}

export async function setNeededParts(id: string, text: string): Promise<void> {
  await call("PUT", `/jobs/${encodeURIComponent(id)}/parts`, { text });
}

/** "I can't take this job": gives an accepted job back before reaching the driver. It is offered to other mechanics. */
export async function releaseJob(id: string, reason: string): Promise<void> {
  await call("POST", `/jobs/${encodeURIComponent(id)}/release`, { reason });
}

/** Deletes this account for good. The sign-in email must have just been verified with a code. */
export async function deleteAccount(email: string): Promise<void> {
  if (!confirmed || confirmed.email !== norm(email)) throw notVerified();
  await call("POST", "/me/delete", { accessToken: confirmed.token });
  confirmed = null;
  await tokens.clear();
}

export async function completeJob(id: string, input: CompletionInput): Promise<RequestView> {
  return call("POST", `/jobs/${encodeURIComponent(id)}/complete`, input, { timeoutMs: UPLOAD_TIMEOUT_MS });
}

/** Local mode only: when connected, the driver confirms and rates from the driver app. */
export async function demoDriverPays(): Promise<void> {
  throw new Error("Not available");
}

/** Gives a completed job its receipt number (issued once, by the backend). */
export async function ensureInvoice(id: string): Promise<RequestView> {
  return call("POST", `/jobs/${encodeURIComponent(id)}/invoice`);
}

// ---------- notifications ----------
export async function listNotices(): Promise<Notice[]> {
  return call("GET", "/notices");
}
export async function markNoticesRead(): Promise<void> {
  await call("POST", "/notices/read");
}

// ---------- push notifications ----------
/** Links this phone's Firebase token to the signed-in mechanic. */
export async function registerPush(token: string, platform: "android" | "ios"): Promise<{ pushEnabled: boolean }> {
  return call("POST", "/push/register", { token, platform });
}
export async function unregisterPush(token: string): Promise<void> {
  await call("POST", "/push/unregister", { token });
}

// ---------- spare parts directory ----------
/** No registered spare-part shops exist on the backend yet, so the connected app lists none. */
export async function searchShops(): Promise<ShopView[]> {
  return [];
}
