/**
 * Service layer for the Mechanic app.
 *
 * DEMO IMPLEMENTATION: data lives in AsyncStorage on this phone so the whole app works
 * without a backend. Every exported function maps to one REST endpoint the SaarthiMitra
 * backend must provide. Screens only talk to this file, so going live means replacing it
 * with fetch() calls.
 *
 * Rules enforced here (the backend MUST enforce them again):
 *  - every call is scoped to the signed-in mechanic (no mechanic id is passed in)
 *  - only APPROVED mechanics can see/accept real requests
 *  - a request can be accepted by exactly one mechanic
 *  - a mechanic can read/update only jobs assigned to them
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ExpoSecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { DEFAULT_CENTER, DEMO_MODE, SESSION_DAYS } from "../config";
import type {
  ChargeLine, JobStatus, LatLng, Mechanic, MechanicView, Notice, NoticeKind, RequestView, ServiceRequest, Shop, ShopView, VerificationStatus,
} from "../types";
import { haversineKm } from "./geo";
import { HttpError } from "./errors";
import { isEmail, isUpi, validateAll } from "./validation";

const K = { mechanics: "sm_mechanics", session: "sm_session", requests: "sm_requests", notices: "sm_notices", invoiceSeq: "sm_invoice_seq" };

// The session lives in the phone's secure store. Browsers have none (expo-secure-store has no web
// implementation), so on the web the session is kept in AsyncStorage (local storage) instead.
const SecureStore = {
  getItemAsync: (k: string) => (Platform.OS === "web" ? AsyncStorage.getItem(k) : ExpoSecureStore.getItemAsync(k)),
  setItemAsync: (k: string, v: string) => (Platform.OS === "web" ? AsyncStorage.setItem(k, v) : ExpoSecureStore.setItemAsync(k, v)),
  deleteItemAsync: (k: string) => (Platform.OS === "web" ? AsyncStorage.removeItem(k) : ExpoSecureStore.deleteItemAsync(k)),
};

// Loaded on first use: only local mode needs it, and the server build must not fail if the phone lacks it.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const crypto = (): typeof import("expo-crypto") => require("expo-crypto");
const delay = (ms = 200) => new Promise<void>((r) => setTimeout(r, ms));
const uid = (p: string) => p + "-" + crypto().randomUUID().slice(0, 8);

// Serialise read-modify-write cycles so two quick taps can never both win (e.g. double accept).
let chain: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

async function read<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
async function write(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new Error("Phone storage is full. Remove some photos and try again.");
  }
}

// ---------- helpers ----------
const allMechanics = () => read<Mechanic[]>(K.mechanics, []);
const saveMechanics = (l: Mechanic[]) => write(K.mechanics, l);
const strip = (m: Mechanic): MechanicView => ({ ...m });

async function currentId(): Promise<string | null> {
  try {
    const raw = await SecureStore.getItemAsync(K.session);
    if (!raw) return null;
    const s = JSON.parse(raw) as { id: string; exp: number };
    if (s.exp < Date.now()) { await SecureStore.deleteItemAsync(K.session); return null; }
    return s.id;
  } catch { return null; }
}
const startSession = (id: string) => SecureStore.setItemAsync(K.session, JSON.stringify({ id, exp: Date.now() + SESSION_DAYS * 864e5 }));

async function requireMe(): Promise<Mechanic> {
  const id = await currentId();
  const me = id ? (await allMechanics()).find((m) => m.id === id) : undefined;
  if (!me) throw new Error("Please log in again.");
  return me;
}
async function requireApproved(): Promise<Mechanic> {
  const me = await requireMe();
  if (me.status !== "approved") throw new Error("Your account is not approved yet, so you cannot receive or accept live requests.");
  return me;
}
async function patchMe(fn: (m: Mechanic) => void): Promise<Mechanic> {
  return locked(async () => {
    const id = await currentId();
    const list = await allMechanics();
    const me = list.find((m) => m.id === id);
    if (!me) throw new Error("Please log in again.");
    fn(me);
    await saveMechanics(list);
    return me;
  });
}
/** Where distances are measured from: the pinned garage. Local mode has no live position, and an unpinned garage means "no location" (nothing is invented). */
const originOf = (m: Mechanic): LatLng | null => m.garage.location ?? null;

async function notify(mechanicId: string, text: string, kind: NoticeKind = "info") {
  const list = await read<Notice[]>(K.notices, []);
  list.unshift({ id: uid("n"), mechanicId, text, kind, at: new Date().toISOString(), read: false });
  await write(K.notices, list.slice(0, 200));
}

export const emptyPersonal = (mobile = ""): Mechanic["personal"] => ({ fullName: "", mobile, email: "", language: "", experienceYears: "", bio: "" });
export const emptyGarage = (): Mechanic["garage"] => ({ type: "own", name: "", address: "", city: "", district: "", state: "", pin: "", photos: [], phone: "", staffCount: "" });
export const emptySkills = (): Mechanic["skills"] => ({ selected: [], experience: {}, vehicleTypes: [], tools: "", roadside: true, hasServiceVehicle: false });
export const emptyAvailability = (): Mechanic["availability"] => ({ days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], from: "08:00", to: "20:00", emergency247: false, serviceAreas: "", maxDistanceKm: 30, available: false });
export const emptyDocuments = (): Mechanic["documents"] => ({ idType: "", certificates: [] });

// ---------- auth ----------
// Email codes as in connected mode, but no email is sent: the demo code is shown on screen.
let codeRec: { email: string; code: string; sentAt: number; exp: number; tries: number } | null = null;
let codeOk: string | null = null;
const norm = (email: string) => email.trim().toLowerCase();
const byEmail = (list: Mechanic[], email: string) => list.find((m) => norm(m.personal.email) === email);

export async function sendEmailCode(email: string, purpose: "LOGIN" | "REGISTER", mobile?: string): Promise<{ demoCode?: string; resendAfter: number }> {
  await delay();
  const e = norm(email);
  if (!isEmail(e)) throw new HttpError("Enter a valid email address", 400);
  const list = await allMechanics();
  if (purpose === "LOGIN" && !byEmail(list, e)) throw new HttpError("No mechanic account uses this email. New mechanics can register.", 404, "USER_NOT_FOUND");
  if (purpose === "REGISTER" && byEmail(list, e)) throw new HttpError("This email is already registered. Please log in.", 409, "ALREADY_REGISTERED");
  if (purpose === "REGISTER" && mobile && list.some((m) => m.mobile === mobile)) throw new HttpError("This mobile number is already registered. Please log in.", 409, "ALREADY_REGISTERED");
  return issueCode(e);
}

export async function resendEmailCode(email: string): Promise<{ demoCode?: string; resendAfter: number }> {
  await delay();
  return issueCode(norm(email));
}

function issueCode(e: string): { demoCode?: string; resendAfter: number } {
  if (codeRec && codeRec.email === e && Date.now() - codeRec.sentAt < 20000) throw new HttpError("Please wait a few seconds before asking for a new code.", 429, "OTP_COOLDOWN");
  const code = String(new DataView(crypto().getRandomBytes(4).buffer).getUint32(0) % 1000000).padStart(6, "0");
  codeRec = { email: e, code, sentAt: Date.now(), exp: Date.now() + 10 * 60000, tries: 0 };
  codeOk = null;
  return { demoCode: DEMO_MODE ? code : undefined, resendAfter: 20 };
}

export async function verifyEmailCode(email: string, code: string): Promise<void> {
  await delay();
  const e = norm(email);
  if (!codeRec || codeRec.email !== e) throw new Error("Please request a new code.");
  if (codeRec.exp < Date.now()) throw new Error("This code has expired. Request a new one.");
  if (codeRec.tries >= 5) throw new Error("Too many wrong attempts. Request a new code.");
  if (codeRec.code !== code.trim()) { codeRec.tries++; throw new Error("That code is not correct."); }
  codeOk = e;
  codeRec = null;
}
export const isEmailVerified = (email: string) => codeOk === norm(email);

export async function registerMechanic(personal: Mechanic["personal"]): Promise<MechanicView> {
  await delay();
  if (!isEmailVerified(personal.email)) throw new Error("Verify your email address with the code first.");
  const email = norm(personal.email);
  return locked(async () => {
    const list = await allMechanics();
    if (byEmail(list, email)) throw new Error("This email is already registered. Please log in.");
    if (list.some((m) => m.mobile === personal.mobile)) throw new Error("This mobile number is already registered. Please log in.");
    codeOk = null;
    const m: Mechanic = {
      id: uid("mech"), mobile: personal.mobile,
      personal: { ...personal, email }, garage: emptyGarage(), skills: emptySkills(), availability: emptyAvailability(), documents: emptyDocuments(),
      bank: { holder: "", upi: "" }, settings: { notifyPush: true, notifySms: true, notifyEmail: false, notifySound: true },
      status: "profile_incomplete", progress: 1, createdAt: new Date().toISOString(),
    };
    list.push(m);
    await saveMechanics(list);
    await startSession(m.id);
    return strip(m);
  });
}

/** Log in with the email address. It must have just been verified with a code. */
export async function login(email: string): Promise<MechanicView> {
  await delay(300);
  if (!isEmailVerified(email)) throw new Error("Verify your email address with the code first.");
  const m = byEmail(await allMechanics(), norm(email));
  if (!m) throw new Error("No mechanic account uses this email. Please register first.");
  codeOk = null; // one-time: the code proves this login only
  await startSession(m.id);
  return strip(m);
}

export async function logout() { await SecureStore.deleteItemAsync(K.session).catch(() => undefined); }

export async function getMe(): Promise<MechanicView | null> {
  const id = await currentId();
  const m = id ? (await allMechanics()).find((x) => x.id === id) : undefined;
  return m ? strip(m) : null;
}

// ---------- profile ----------
type Patch = Partial<Pick<Mechanic, "personal" | "garage" | "skills" | "availability" | "documents" | "bank" | "settings">>;

export async function updateMe(patch: Patch, completedStep?: number): Promise<MechanicView> {
  const me = await patchMe((m) => {
    // The mobile number is fixed after registration, and so is the sign-in email.
    if (patch.personal) m.personal = { ...patch.personal, mobile: m.mobile, email: m.personal.email || patch.personal.email };
    if (patch.garage) m.garage = patch.garage;
    if (patch.skills) m.skills = patch.skills;
    if (patch.availability) m.availability = patch.availability;
    if (patch.documents) m.documents = patch.documents;
    if (patch.bank) {
      if (!isUpi(patch.bank.upi)) throw new Error("Enter a valid UPI ID like name@bank, or leave it empty.");
      m.bank = patch.bank;
    }
    if (patch.settings) m.settings = patch.settings;
    if (completedStep && m.status === "profile_incomplete") m.progress = Math.max(m.progress, completedStep);
    if (m.status !== "approved") m.availability.available = false; // unapproved can never be Available
  });
  return strip(me);
}

export async function setAvailable(available: boolean): Promise<MechanicView> {
  await requireApproved();
  return strip(await patchMe((m) => { m.availability.available = available; }));
}

export async function submitForVerification(): Promise<MechanicView> {
  await delay(400);
  const me = await requireMe();
  const failing = validateAll(me);
  if (failing.length) throw new Error(`Some sections are incomplete: step ${failing.join(", ")}. Please fix them first.`);
  if (me.status === "approved") throw new Error("Your profile is already approved.");
  const updated = await patchMe((m) => { m.status = "verification_pending"; m.statusNote = undefined; m.submittedAt = new Date().toISOString(); m.progress = 6; });
  await notify(me.id, "Your registration was submitted. Our team will review your documents.", "account");
  return strip(updated);
}

/** DEMO ONLY: stands in for the admin review that will live in the admin portal. */
export async function demoSetStatus(status: VerificationStatus, note?: string): Promise<MechanicView> {
  if (!DEMO_MODE) throw new Error("Not available");
  const me = await requireMe();
  if (me.status === "profile_incomplete") throw new Error("Submit the registration first.");
  const updated = await patchMe((m) => { m.status = status; m.statusNote = note; if (status !== "approved") m.availability.available = false; });
  const msg: Record<string, string> = {
    approved: "Congratulations! Your profile is approved. You can now receive requests.",
    rejected: "Your verification was rejected. See the note for the reason.",
    additional_info_required: "We need more information to verify your profile.",
  };
  if (msg[status]) await notify(me.id, msg[status], "account");
  if (status === "approved") await seedDemoRequests(updated);
  return strip(updated);
}

// ---------- demo data (always labelled) ----------
async function seedDemoRequests(m: Mechanic) {
  const list = await read<ServiceRequest[]>(K.requests, []);
  if (list.some((r) => r.demoFor === m.id)) return;
  const o = originOf(m) ?? DEFAULT_CENTER; // only where the sample requests are placed; distances stay unknown without a pin
  const mk = (dLat: number, dLng: number, mins: number, d: Partial<ServiceRequest>, label: string, colour: string): ServiceRequest => ({
    id: "SOS-" + crypto().randomUUID().slice(0, 6).toUpperCase(), isDemo: true, demoFor: m.id,
    driver: { name: "", phone: "" }, truck: { registration: "", model: "" }, breakdownType: "", description: "",
    location: { lat: o.lat + dLat, lng: o.lng + dLng, address: "" }, photos: [`sample:${label}:${colour}`],
    createdAt: new Date(Date.now() - mins * 60000).toISOString(), status: "open", timeline: [], payment: { status: "not_due" },
    ...d,
  } as ServiceRequest);
  list.push(
    mk(0.05, 0.03, 6, { driver: { name: "Ramesh Yadav (sample)", phone: "9000000001" }, truck: { registration: "HR 55 AB 1234", model: "Tata Prima 4025" }, breakdownType: "Engine overheating", description: "Temperature gauge in the red, steam from the radiator. Stopped on the service lane. Fully loaded.", location: { lat: o.lat + 0.05, lng: o.lng + 0.03, address: "NH-48 service lane near toll plaza (sample location)" } }, "Engine overheating", "#9A3412"),
    mk(-0.09, 0.06, 18, { driver: { name: "Gurpreet Singh (sample)", phone: "9000000002" }, truck: { registration: "PB 10 CK 7788", model: "Ashok Leyland 3718" }, breakdownType: "Brake failure", description: "Rear brakes are locking and air pressure drops quickly. Cannot move safely.", location: { lat: o.lat - 0.09, lng: o.lng + 0.06, address: "Highway dhaba parking, km 142 (sample location)" } }, "Brake system", "#334155"),
    mk(0.12, -0.1, 41, { driver: { name: "Mohd. Iqbal (sample)", phone: "9000000003" }, truck: { registration: "UP 80 FT 4521", model: "Eicher Pro 3015" }, breakdownType: "Battery / starter problem", description: "Truck does not start, only a clicking sound. Battery is 3 years old.", location: { lat: o.lat + 0.12, lng: o.lng - 0.1, address: "Transport Nagar gate 2 (sample location)" } }, "Battery / starter", "#0F766E"),
    mk(0.9, 0.7, 12, { driver: { name: "Sunil Patil (sample)", phone: "9000000004" }, truck: { registration: "MH 12 QR 9090", model: "BharatBenz 2823" }, breakdownType: "Clutch failure", description: "Clutch pedal went to the floor. Cannot change gears.", location: { lat: o.lat + 0.9, lng: o.lng + 0.7, address: "Far-away sample location (outside most service radii)" } }, "Clutch", "#6B21A8"),
  );
  await write(K.requests, list);
  await notify(m.id, "Sample requests were added so you can try the app. They are marked DEMO and are not real.");
}

// ---------- requests & jobs ----------
const allRequests = () => read<ServiceRequest[]>(K.requests, []);
const withDistance = (r: ServiceRequest, from: LatLng | null): RequestView => ({ ...r, distanceKm: from ? haversineKm(from, r.location) : null, distanceFrom: from ? "garage" : undefined });
const activeJobOf = (list: ServiceRequest[], m: Mechanic) => list.find((r) => r.mechanicId === m.id && r.status === "accepted");
const visibleTo = (r: ServiceRequest, m: Mechanic) => !r.demoFor || r.demoFor === m.id;

export type RequestFeed =
  | { state: "blocked"; reason: "not_approved" | "unavailable"; requests: [] }
  | { state: "ok"; requests: RequestView[]; blocked?: "no_location" | "busy"; activeJobId?: string; distanceFrom?: "location" | "garage" };

export async function listOpenRequests(): Promise<RequestFeed> {
  const me = await requireMe();
  if (me.status !== "approved") return { state: "blocked", reason: "not_approved", requests: [] };
  if (!me.availability.available) return { state: "blocked", reason: "unavailable", requests: [] };
  const o = originOf(me);
  if (!o) return { state: "ok", requests: [], blocked: "no_location" };
  const all = await allRequests();
  const busy = activeJobOf(all, me);
  const requests = all
    .filter((r) => r.status === "open" && visibleTo(r, me))
    .map((r) => withDistance(r, o))
    .filter((r) => (r.distanceKm ?? Infinity) <= me.availability.maxDistanceKm)
    .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  return { state: "ok", requests, distanceFrom: "garage", ...(busy ? { blocked: "busy" as const, activeJobId: busy.id } : {}) };
}

export async function getRequest(id: string): Promise<RequestView | null> {
  const me = await requireMe();
  const r = (await allRequests()).find((x) => x.id === id);
  if (!r || !visibleTo(r, me)) return null;
  if (r.status !== "open" && r.mechanicId !== me.id) return null;
  if (r.status === "open" && me.status !== "approved") return null;
  return withDistance(r, originOf(me));
}

export async function acceptRequest(id: string): Promise<RequestView> {
  const me = await requireApproved();
  if (!me.availability.available) throw new HttpError("Switch to Available before accepting requests.", 409, "OFFLINE");
  return locked(async () => {
    const list = await allRequests();
    const r = list.find((x) => x.id === id);
    if (!r || !visibleTo(r, me)) throw new HttpError("This request no longer exists.", 404, "NOT_FOUND");
    if (r.status === "cancelled") throw new HttpError("The driver cancelled this request.", 409, "CANCELLED");
    if (r.status !== "open") throw new HttpError(r.mechanicId === me.id ? "You already accepted this request." : "Sorry, another mechanic already accepted this request.", 409, "REQUEST_TAKEN"); // backend: atomic check-and-set
    const busy = activeJobOf(list, me);
    if (busy) throw new HttpError(`Finish your current job (${busy.id}) before accepting another.`, 409, "BUSY");
    const o = originOf(me);
    if (!o) throw new HttpError("Set your garage location on the map before accepting requests.", 409, "NO_LOCATION");
    if (haversineKm(o, r.location) > me.availability.maxDistanceKm) throw new HttpError(`This request is outside your ${me.availability.maxDistanceKm} km service range.`, 409, "OUT_OF_RANGE");
    r.status = "accepted"; r.mechanicId = me.id; r.jobStatus = "accepted"; r.timeline = [{ status: "accepted", at: new Date().toISOString() }];
    await write(K.requests, list);
    await notify(me.id, `You accepted request ${r.id}. The driver has been informed.`, "accepted");
    return withDistance(r, originOf(me));
  });
}

function myJob(list: ServiceRequest[], id: string, me: Mechanic): ServiceRequest {
  const r = list.find((x) => x.id === id);
  if (!r || r.mechanicId !== me.id) throw new Error("This job is not assigned to you.");
  return r;
}

export async function listJobs(kind: "active" | "history"): Promise<RequestView[]> {
  const me = await requireMe();
  const o = originOf(me);
  return (await allRequests())
    .filter((r) => r.mechanicId === me.id && (kind === "active" ? r.status === "accepted" : r.status === "completed"))
    .map((r) => withDistance(r, o))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getJob(id: string): Promise<RequestView | null> {
  const me = await requireMe();
  const r = (await allRequests()).find((x) => x.id === id && x.mechanicId === me.id);
  return r ? withDistance(r, originOf(me)) : null;
}

const ORDER: JobStatus[] = ["accepted", "travelling", "arrived", "inspecting", "repairing", "waiting_parts", "completed"];

export async function updateJobStatus(id: string, next: JobStatus): Promise<RequestView> {
  const me = await requireApproved();
  return locked(async () => {
    const list = await allRequests();
    const r = myJob(list, id, me);
    if (r.status !== "accepted" || !r.jobStatus) throw new HttpError("This job is already closed.", 409, "CLOSED");
    if (next === "completed") throw new Error("Use the completion form to finish the repair.");
    const cur = ORDER.indexOf(r.jobStatus);
    const nxt = ORDER.indexOf(next);
    const allowed =
      (nxt === cur + 1 && next !== "waiting_parts") ||
      (r.jobStatus === "repairing" && next === "waiting_parts") ||
      (r.jobStatus === "waiting_parts" && next === "repairing") ||
      (r.jobStatus === "inspecting" && next === "waiting_parts");
    if (!allowed) throw new Error("That step is not available yet.");
    r.jobStatus = next;
    r.timeline.push({ status: next, at: new Date().toISOString() });
    await write(K.requests, list);
    return withDistance(r, originOf(me));
  });
}

/**
 * Record that the mechanic is travelling or has arrived. Called from the job screen when the phone's
 * foreground location shows movement towards / arrival at the breakdown ("gps"), or when the mechanic
 * marks arrival themselves because location is unavailable ("manual"). Only moves forward.
 * Arriving straight from "accepted" also records the travelling step.
 */
export async function advanceTrip(id: string, to: "travelling" | "arrived", by: "gps" | "manual"): Promise<RequestView> {
  const me = await requireApproved();
  return locked(async () => {
    const list = await allRequests();
    const r = myJob(list, id, me);
    if (r.status !== "accepted" || !r.jobStatus) throw new HttpError("This job is already closed.", 409, "CLOSED");
    const cur = ORDER.indexOf(r.jobStatus);
    if (cur >= ORDER.indexOf(to)) return withDistance(r, originOf(me)); // already there: nothing to do
    const at = new Date().toISOString();
    if (to === "arrived" && r.jobStatus === "accepted") r.timeline.push({ status: "travelling", at, by });
    r.timeline.push({ status: to, at, by });
    r.jobStatus = to;
    await write(K.requests, list);
    return withDistance(r, originOf(me));
  });
}

/** Local mode has no driver app on the other side, so there is nobody to report the position to. */
export async function reportJobPosition(_id: string, _position: LatLng): Promise<void> {}

export async function reportPosition(_position: LatLng): Promise<void> {}

// Local mode has no server, so there is nothing to send push notifications (lib/push.ts never calls these then).
export async function registerPush(_token: string, _platform: "android" | "ios"): Promise<{ pushEnabled: boolean }> { return { pushEnabled: false }; }
export async function unregisterPush(_token: string): Promise<void> {}

/** "I can't take this job": until the mechanic is at the breakdown, the job goes back to the open list. */
export async function releaseJob(id: string, reason: string): Promise<void> {
  const me = await requireApproved();
  if (reason.trim().length < 3) throw new Error("Tell the driver and SaarthiMitra briefly why you cannot take this job.");
  await locked(async () => {
    const list = await allRequests();
    const r = myJob(list, id, me);
    if (r.status !== "accepted" || !["accepted", "travelling"].includes(r.jobStatus ?? "")) {
      throw new HttpError("You are already at the breakdown, so this job cannot be given back. Contact SaarthiMitra support if you cannot finish it.", 409, "TOO_LATE");
    }
    r.status = "open"; r.mechanicId = undefined; r.jobStatus = undefined; r.timeline = [];
    await write(K.requests, list);
  });
}

/** Local mode: removes this account and its jobs' link to it from the phone. */
export async function deleteAccount(email: string): Promise<void> {
  const me = await requireMe();
  if (!isEmailVerified(email) || norm(email) !== norm(me.personal.email)) throw new Error("Verify your sign-in email with the code first.");
  await locked(async () => {
    const jobs = await allRequests();
    if (activeJobOf(jobs, me)) throw new HttpError("Finish or give back your current job before deleting your account.", 409, "ACTIVE_JOB");
    await saveMechanics((await allMechanics()).filter((m) => m.id !== me.id));
    await write(K.notices, (await read<Notice[]>(K.notices, [])).filter((n) => n.mechanicId !== me.id));
  });
  codeOk = null;
  await SecureStore.deleteItemAsync(K.session).catch(() => undefined);
}

export async function setNeededParts(id: string, text: string): Promise<void> {
  const me = await requireApproved();
  await locked(async () => {
    const list = await allRequests();
    myJob(list, id, me).neededParts = text.slice(0, 300);
    await write(K.requests, list);
  });
}

export interface CompletionInput {
  issues: string[]; otherIssue?: string; partsUsed: string;
  items: ChargeLine[]; labour: number; completedAt: string; photos: string[];
}

const money = (n: number) => Math.round(n * 100) / 100;
/** Totals are always derived from the entered lines, never taken from the screen. */
export function chargeTotals(items: ChargeLine[], labour: number) {
  const lines = items.map((l) => ({ ...l, total: money(l.qty * l.unitPrice) }));
  const subtotal = money(lines.reduce((s, l) => s + l.total, 0));
  return { lines, subtotal, labour: money(labour), total: money(subtotal + labour) };
}

export async function completeJob(id: string, input: CompletionInput): Promise<RequestView> {
  const me = await requireApproved();
  return locked(async () => {
    const list = await allRequests();
    const r = myJob(list, id, me);
    if (r.status !== "accepted") throw new HttpError(r.status === "cancelled" ? "The driver cancelled this request." : "This job is already closed.", 409, "CLOSED");
    if (!["arrived", "inspecting", "repairing", "waiting_parts"].includes(r.jobStatus ?? "")) throw new Error("Reach the breakdown location before completing the job.");
    const issues = input.issues.map((s) => s.trim()).filter(Boolean).slice(0, 10);
    if (!issues.length) throw new Error("Select at least one repair issue.");
    const items = input.items.map((l) => ({ name: l.name.trim().slice(0, 80), qty: l.qty, unitPrice: l.unitPrice }));
    if (items.some((l) => !l.name || !(l.qty > 0) || l.qty > 9999 || !(l.unitPrice >= 0) || l.unitPrice > 1000000)) throw new Error("Check the item names, quantities and prices.");
    if (!(input.labour >= 0) || input.labour > 1000000) throw new Error("Enter a valid labour charge.");
    const t = chargeTotals(items, input.labour);
    if (!(t.total > 0)) throw new Error("Add at least one item or a labour charge.");
    const other = input.otherIssue?.trim().slice(0, 300) || undefined;
    r.completion = {
      issues, otherIssue: other, description: issues.join(", "), partsUsed: input.partsUsed.trim().slice(0, 300),
      items, labour: t.labour, amount: t.total, completedAt: input.completedAt, photos: input.photos,
    };
    r.status = "completed"; r.jobStatus = "completed";
    r.timeline.push({ status: "completed", at: new Date().toISOString() });
    r.payment = { status: "awaiting_driver" }; // completion is NOT payment
    await write(K.requests, list);
    await notify(me.id, `Job ${r.id} marked completed. The driver was asked to pay and rate you.`, "completed");
    return withDistance(r, originOf(me));
  });
}

/** DEMO ONLY: stands in for the driver app completing payment and rating. */
export async function demoDriverPays(id: string, rating: number, feedback: string): Promise<void> {
  if (!DEMO_MODE) throw new Error("Not available");
  const me = await requireMe();
  await locked(async () => {
    const list = await allRequests();
    const r = myJob(list, id, me);
    if (r.status !== "completed" || r.payment.status === "paid") throw new Error("Nothing to pay.");
    r.payment = { status: "paid", rating, feedback, paidAt: new Date().toISOString(), amount: r.completion?.amount ?? 0 };
    await write(K.requests, list);
    await notify(me.id, `${r.driver.name} paid for job ${r.id} and rated you ${rating}/5.`, "paid");
  });
}

/**
 * Give a completed job a receipt number, once. Numbers come from a counter on this phone
 * (INV-YYYYMMDD-0001...), so they are unique on this device only. Production: the backend issues them.
 */
export async function ensureInvoice(id: string): Promise<RequestView> {
  const me = await requireMe();
  return locked(async () => {
    const list = await allRequests();
    const r = myJob(list, id, me);
    if (r.status !== "completed" || !r.completion) throw new Error("Submit the completion report first.");
    if (!r.invoice) {
      const seq = (await read<number>(K.invoiceSeq, 0)) + 1;
      await write(K.invoiceSeq, seq);
      const d = new Date();
      const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
      r.invoice = { number: `INV-${ymd}-${String(seq).padStart(4, "0")}`, createdAt: d.toISOString() };
      await write(K.requests, list);
    }
    return withDistance(r, originOf(me));
  });
}

// ---------- notifications ----------
export async function listNotices(): Promise<Notice[]> {
  const me = await requireMe();
  return (await read<Notice[]>(K.notices, [])).filter((n) => n.mechanicId === me.id).slice(0, 30);
}
export async function markNoticesRead(): Promise<void> {
  const me = await requireMe();
  await locked(async () => write(K.notices, (await read<Notice[]>(K.notices, [])).map((n) => (n.mechanicId === me.id ? { ...n, read: true } : n))));
}

// ---------- spare parts directory ----------
const SAMPLE_SHOPS: { name: string; address: string; phone: string; off: [number, number]; parts: string[]; hours: string }[] = [
  { name: "Sharma Truck Spares", address: "Transport Nagar, Main Market", phone: "9000010001", off: [0.01, 0.015], parts: ["clutch plate", "pressure plate", "gearbox parts", "propeller shaft", "release bearing"], hours: "8 AM - 9 PM" },
  { name: "Bharat Auto Electricals", address: "Highway Road, Opp. Fuel Station", phone: "9000010002", off: [-0.02, 0.01], parts: ["battery", "alternator", "starter motor", "wiring harness", "headlight", "relay"], hours: "9 AM - 8 PM" },
  { name: "Gill Brake & Suspension House", address: "Industrial Area Phase 2", phone: "9000010003", off: [0.04, -0.03], parts: ["brake drum", "brake pad", "brake liner", "air dryer", "leaf spring", "shock absorber", "king pin"], hours: "9 AM - 7 PM" },
  { name: "National Radiator Works", address: "Old Bus Stand Road", phone: "9000010004", off: [-0.05, -0.04], parts: ["radiator", "water pump", "coolant", "fan belt", "thermostat", "hose pipe"], hours: "8 AM - 8 PM" },
  { name: "Punjab Diesel Parts", address: "GT Road, Km 18", phone: "9000010005", off: [0.07, 0.05], parts: ["fuel pump", "injector", "fuel filter", "air filter", "oil filter", "turbo"], hours: "24 hours" },
  { name: "Royal Tyres & Wheels", address: "Bypass Chowk", phone: "9000010006", off: [-0.08, 0.07], parts: ["tube", "wheel nut", "wheel rim", "valve", "hub bearing"], hours: "7 AM - 10 PM" },
  { name: "Kisan Engine Overhaul Store", address: "Mandi Gate, Shop 12", phone: "9000010007", off: [0.15, 0.1], parts: ["piston", "liner", "gasket set", "crankshaft bearing", "oil seal", "head gasket"], hours: "9 AM - 6 PM" },
];

export async function searchShops(query: string): Promise<ShopView[]> {
  const me = await requireApproved();
  const o = originOf(me);
  if (!o) return [];
  const q = query.trim().toLowerCase();
  // Demo directory. Production: query registered spare-part shops by geo + part keyword.
  const shops: Shop[] = DEMO_MODE
    ? SAMPLE_SHOPS.map((s, i) => ({ id: "shop-" + i, name: s.name, address: s.address, phone: s.phone, hours: s.hours, parts: s.parts, isSample: true, location: { lat: o.lat + s.off[0], lng: o.lng + s.off[1] } }))
    : [];
  return shops
    .filter((s) => !q || s.name.toLowerCase().includes(q) || s.parts.some((p) => p.includes(q) || q.includes(p)))
    .map((s) => ({ ...s, distanceKm: haversineKm(o, s.location) }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
}
