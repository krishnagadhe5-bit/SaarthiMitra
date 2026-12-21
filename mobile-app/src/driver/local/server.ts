/**
 * Local server used while no SaarthiMitra backend exists (see local/config.ts).
 *
 * It answers the same paths and response shapes as the real backend, but it only does things that are
 * genuinely possible on the phone:
 *   • accounts, profile, licence details, trucks and settings are stored on the phone;
 *   • nearby mechanics / tyre shops / food places are real OpenStreetMap data;
 *   • SOS, tyre and mechanic requests CANNOT be delivered (there is no provider network), so creating one
 *     fails with NO_SERVICE and the app keeps it on the phone as "NOT SENT".
 * Nothing is invented: no providers, stock, prices, acceptance, tracking, payments or reviews.
 */
import { ApiError } from '../api/errors';
import type { DriverDocument, DriverProfile, FoodPlace, GeoPoint, Provider, Truck, TruckDimensions, TyreInfo } from '../types';
import { checkDimensions } from '../utils/truckProfile';
import { LOCAL_MODE, DUMMY_OTP } from './config';
import { haversineKm, round1 } from './geo';
import { placesAlong, placesNear } from './places';
import { foodPlaceFromSession, searchFood, type FoodCategory } from '../places/osmFood';
import { type Account, type LocalDb, getDb, newId, nowIso, rememberPlaces, saveDb } from './store';

const RADIUS_KM = 10;
const MAX_RADIUS_KM = 50;

const err = (status: number, message: string, code: string, details?: unknown) => new ApiError(message, status, code, details);
const validation = (message: string) => err(400, message, 'VALIDATION_ERROR');
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

type Body = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const optStr = (v: unknown): string | null => {
  const s = str(v);
  return s ? s : null;
};
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const isIndianMobile = (s: string) => /^[6-9]\d{9}$/.test(s);

function parseQuery(qs?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!qs) return out;
  for (const part of qs.split('&')) {
    if (!part) continue;
    const [k, v = ''] = part.split('=');
    out[decodeURIComponent(k)] = decodeURIComponent(v);
  }
  return out;
}

interface FormFile { field: string; uri: string; type: string; name: string }
function readForm(form?: FormData): { fields: Record<string, string>; files: FormFile[] } {
  const fields: Record<string, string> = {};
  const files: FormFile[] = [];
  if (!form) return { fields, files };
  const parts = (form as unknown as { getParts?: () => { fieldName: string; string?: string; uri?: string; type?: string; name?: string }[] }).getParts?.();
  if (parts) {
    for (const p of parts) {
      if (p.uri) files.push({ field: p.fieldName, uri: p.uri, type: p.type || 'image/jpeg', name: p.name || 'photo.jpg' });
      else if (typeof p.string === 'string') fields[p.fieldName] = p.string;
    }
  } else {
    form.forEach((v, k) => {
      if (typeof v === 'string') fields[k] = v;
      else {
        const make = (URL as unknown as { createObjectURL?: (b: Blob) => string }).createObjectURL;
        files.push({ field: k, uri: make ? make(v as unknown as Blob) : '', type: (v as Blob).type || 'image/jpeg', name: (v as { name?: string }).name || 'photo.jpg' });
      }
    });
  }
  return { fields, files };
}

/** Dummy OTP flow: nothing is sent. The response says so and carries the fixed code. */
const otpResponse = () => ({ sent: false, expiresInSeconds: 300, resendAfterSeconds: 10, smsDelivered: false, devOtp: DUMMY_OTP });

// ---------------------------------------------------------------------------------------------
// Route table
// ---------------------------------------------------------------------------------------------
interface Ctx {
  db: LocalDb;
  params: Record<string, string>;
  query: Record<string, string>;
  body: Body;
  form?: FormData;
  acc: () => Account;
}
type Handler = (c: Ctx) => unknown | Promise<unknown>;
const routes: { method: string; re: RegExp; keys: string[]; handler: Handler }[] = [];
function route(method: string, pattern: string, handler: Handler) {
  const keys: string[] = [];
  const re = new RegExp(`^${pattern.replace(/:([a-zA-Z]+)/g, (_m, k: string) => { keys.push(k); return '([^/]+)'; })}$`);
  routes.push({ method, re, keys, handler });
}

const findAccount = (db: LocalDb, cc: string, phone: string) => db.accounts.find((a) => a.profile.countryCode === cc && a.profile.phone === phone);

function createAccount(db: LocalDb, phone: string, f: Body) {
  const id = newId('drv');
  const profile: DriverProfile = {
    id, countryCode: '+91', phone, memberSince: nowIso(), fullName: str(f.fullName), email: optStr(f.email), address: optStr(f.address), city: optStr(f.city), state: optStr(f.state),
    emergencyContact: null, preferredLanguage: f.preferredLanguage === 'hi' || f.preferredLanguage === 'mr' ? f.preferredLanguage : 'en', photoUrl: null,
    licence: { number: null, type: null, issuingState: null, expiryDate: null }, kyc: { status: 'NOT_SUBMITTED', remarks: null }, documents: [],
    locationSharingConsent: false, notificationPrefs: { service: true, announcements: true }, truckCount: 0,
  };
  const acc = { id, profile, trucks: [], notifications: [], reports: [] };
  db.accounts.push(acc);
  db.pendingReg = null;
  return acc;
}

// ---- Auth (dummy OTP) ----
route('GET', '/auth/config', () => ({
  otpMode: 'dummy', devSimulatorEnabled: false, serviceRadiusKm: RADIUS_KM, maxServiceRadiusKm: MAX_RADIUS_KM,
  payments: { mode: 'DEMO', upiEnabled: false }, pushNotifications: false, requestsEnabled: false,
}));

route('POST', '/auth/register', ({ db, body }) => {
  const fullName = str(body.fullName);
  const phone = str(body.phone);
  if (fullName.length < 2) throw validation('Enter your full name');
  if (!isIndianMobile(phone)) throw validation('Enter a valid 10-digit mobile number');
  const email = str(body.email);
  if (email && !isEmail(email)) throw validation('Enter a valid email or leave it empty');
  if (str(body.address).length < 3) throw validation('Enter your address');
  if (str(body.state).length < 2) throw validation('Choose your state');
  if (str(body.city).length < 2) throw validation('Choose your city');
  if (findAccount(db, '+91', phone)) throw err(409, 'This mobile number is already registered. Please log in.', 'ALREADY_REGISTERED');
  db.pendingReg = { fields: body, phone, countryCode: '+91' };
  return otpResponse();
});

route('POST', '/auth/send-otp', ({ db, body }) => {
  const phone = str(body.phone);
  const purpose = body.purpose === 'REGISTER' ? 'REGISTER' : 'LOGIN';
  if (!isIndianMobile(phone)) throw validation('Enter a valid 10-digit mobile number');
  if (purpose === 'LOGIN') {
    if (!findAccount(db, '+91', phone)) throw err(404, 'No account found for this number. Please register first.', 'USER_NOT_FOUND');
  } else {
    if (findAccount(db, '+91', phone)) throw err(409, 'This mobile number is already registered. Please log in.', 'ALREADY_REGISTERED');
    if (!db.pendingReg || db.pendingReg.phone !== phone) throw err(400, 'Please fill the registration form again.', 'REGISTRATION_MISSING');
  }
  return otpResponse();
});

route('POST', '/auth/verify-otp', ({ db, body }) => {
  const phone = str(body.phone);
  const purpose = body.purpose === 'REGISTER' ? 'REGISTER' : 'LOGIN';
  if (!/^\d{6}$/.test(str(body.otp))) throw validation('OTP must be 6 digits');
  if (str(body.otp) !== DUMMY_OTP) throw err(400, 'Wrong OTP. Real OTP SMS is not connected yet; use the dummy OTP shown on screen.', 'OTP_INVALID', { attemptsLeft: 4 });
  let acc = findAccount(db, '+91', phone);
  let isNewUser = false;
  if (purpose === 'REGISTER') {
    if (acc) throw err(409, 'This mobile number is already registered. Please log in.', 'ALREADY_REGISTERED');
    const p = db.pendingReg;
    if (!p || p.phone !== phone) throw err(400, 'Registration data missing. Please register again.', 'REGISTRATION_MISSING');
    acc = createAccount(db, phone, p.fields);
    isNewUser = true;
  } else if (!acc) throw err(404, 'No account found for this number. Please register first.', 'USER_NOT_FOUND');
  db.currentId = acc.id;
  return { accessToken: `local-${acc.id}`, refreshToken: `local-refresh-${acc.id}`, isNewUser, userId: acc.id };
});

const byEmail = (db: LocalDb, email: string) => db.accounts.find((a) => (a.profile.email ?? '').trim().toLowerCase() === email);
const emailTaken = () => err(409, 'This email address already has an account. Please log in.', 'ALREADY_REGISTERED');
const noEmailAccount = () => err(404, 'No account uses this email. Please register first.', 'USER_NOT_FOUND');

route('POST', '/auth/email/register', ({ db, body }) => {
  const email = str(body.email).toLowerCase();
  const phone = str(body.phone);
  if (str(body.fullName).length < 2) throw validation('Enter your full name');
  if (!isIndianMobile(phone)) throw validation('Enter a valid 10-digit mobile number');
  if (!isEmail(email)) throw validation('Enter a valid email address');
  if (str(body.address).length < 3) throw validation('Enter your address');
  if (str(body.state).length < 2) throw validation('Choose your state');
  if (str(body.city).length < 2) throw validation('Choose your city');
  if (findAccount(db, '+91', phone)) throw err(409, 'This mobile number is already registered. Please log in.', 'ALREADY_REGISTERED');
  if (byEmail(db, email)) throw emailTaken();
  db.pendingReg = { fields: { ...body, email }, phone, countryCode: '+91' };
  return otpResponse();
});

route('POST', '/auth/email/send-code', ({ db, body }) => {
  const email = str(body.email).toLowerCase();
  if (!isEmail(email)) throw validation('Enter a valid email address');
  if (body.purpose === 'REGISTER') {
    if (byEmail(db, email)) throw emailTaken();
    if (db.pendingReg?.fields.email !== email) throw err(400, 'Please fill the registration form again.', 'REGISTRATION_MISSING');
  } else if (!byEmail(db, email)) throw noEmailAccount();
  return otpResponse();
});

route('POST', '/auth/email/verify', ({ db, body }) => {
  const email = str(body.email).toLowerCase();
  if (!/^\d{6}$/.test(str(body.code))) throw validation('The code must be 6 digits');
  if (str(body.code) !== DUMMY_OTP) throw err(400, 'Wrong code. Email is not connected in local mode; use the dummy code shown on screen.', 'OTP_INVALID', { attemptsLeft: 4 });
  let acc = byEmail(db, email);
  let isNewUser = false;
  if (body.purpose === 'REGISTER') {
    if (acc) throw emailTaken();
    const p = db.pendingReg;
    if (!p || p.fields.email !== email) throw err(400, 'Registration data missing. Please register again.', 'REGISTRATION_MISSING');
    acc = createAccount(db, p.phone, p.fields);
    isNewUser = true;
  } else if (!acc) throw noEmailAccount();
  db.currentId = acc.id;
  return { accessToken: `local-${acc.id}`, refreshToken: `local-refresh-${acc.id}`, isNewUser, userId: acc.id };
});

route('POST', '/auth/logout', ({ db }) => {
  db.currentId = null;
  return { ok: true };
});

// ---- Driver ----
route('GET', '/drivers/me', ({ acc }) => {
  const a = acc();
  a.profile.truckCount = a.trucks.length;
  return a.profile;
});

route('PUT', '/drivers/me', ({ acc, body }) => {
  const a = acc();
  const p = a.profile;
  if (body.fullName !== undefined && str(body.fullName).length < 2) throw validation('Enter your full name');
  if (body.email !== undefined && body.email !== null && str(body.email) && !isEmail(str(body.email))) throw validation('Enter a valid email or leave it empty');
  if (body.emergencyContact !== undefined && body.emergencyContact !== null && str(body.emergencyContact) && !/^\+?\d{10,14}$/.test(str(body.emergencyContact))) {
    throw validation('Enter a valid emergency contact number');
  }
  const l = (body.licence ?? {}) as Body;
  if (l.number !== undefined && l.number !== null && str(l.number) && !/^[A-Z0-9 -]{8,20}$/.test(str(l.number).toUpperCase())) throw validation('Enter a valid driving licence number');
  if (l.expiryDate !== undefined && l.expiryDate !== null && str(l.expiryDate) && !/^\d{4}-\d{2}-\d{2}$/.test(str(l.expiryDate))) throw validation('Use YYYY-MM-DD');
  const before = JSON.stringify(p.licence);
  const pick = (v: unknown, cur: string | null) => (v === undefined ? cur : optStr(v));
  if (body.fullName !== undefined) p.fullName = str(body.fullName);
  p.email = pick(body.email, p.email);
  p.address = pick(body.address, p.address);
  p.city = pick(body.city, p.city);
  p.state = pick(body.state, p.state);
  p.emergencyContact = pick(body.emergencyContact, p.emergencyContact);
  if (body.preferredLanguage === 'en' || body.preferredLanguage === 'hi' || body.preferredLanguage === 'mr') p.preferredLanguage = body.preferredLanguage;
  if (body.licence) {
    p.licence = {
      number: l.number === undefined ? p.licence.number : optStr(l.number)?.toUpperCase() ?? null,
      type: pick(l.type, p.licence.type),
      issuingState: pick(l.issuingState, p.licence.issuingState),
      expiryDate: pick(l.expiryDate, p.licence.expiryDate),
    };
  }
  if (JSON.stringify(p.licence) !== before && p.kyc.status !== 'NOT_SUBMITTED') p.kyc = { status: 'RESUBMISSION_REQUIRED', remarks: 'Licence details changed – please submit again.' };
  if (typeof body.locationSharingConsent === 'boolean') p.locationSharingConsent = body.locationSharingConsent;
  if (body.notificationPrefs) p.notificationPrefs = { ...p.notificationPrefs, ...(body.notificationPrefs as object) };
  p.truckCount = a.trucks.length;
  return p;
});

route('POST', '/drivers/photo', ({ acc, form }) => {
  const f = readForm(form).files[0];
  if (!f) throw err(400, 'Please choose a file', 'FILE_REQUIRED');
  acc().profile.photoUrl = f.uri;
  return acc().profile;
});

route('POST', '/drivers/documents', ({ acc, form }) => {
  const { fields, files } = readForm(form);
  const f = files[0];
  if (!f) throw err(400, 'Please choose a file', 'FILE_REQUIRED');
  if (fields.docType !== 'LICENCE_FRONT' && fields.docType !== 'LICENCE_BACK') throw validation('Invalid document type');
  const p = acc().profile;
  const doc: DriverDocument = { id: newId('doc'), docType: fields.docType, status: 'SAVED_ON_PHONE', remarks: null, url: f.uri, createdAt: nowIso() };
  p.documents = [doc, ...p.documents.filter((d) => d.docType !== doc.docType)];
  return p;
});

route('POST', '/drivers/kyc/submit', ({ acc }) => {
  const p = acc().profile;
  if (!p.licence.number || !p.licence.type || !p.licence.expiryDate) throw err(400, 'Please add your licence number, type and expiry date first.', 'INCOMPLETE');
  if (!p.documents.some((d) => d.docType === 'LICENCE_FRONT')) throw err(400, 'Please upload the front photo of your licence first.', 'INCOMPLETE');
  // No review service exists yet: the status stays "pending" and is never auto-approved.
  p.kyc = { status: 'PENDING_VERIFICATION', remarks: 'Saved on this phone. The licence review service is not connected yet, so nothing has been verified.' };
  return p;
});

// ---- Trucks ----
const REG_RE = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2})$/;
const normReg = (s: unknown) => str(s).toUpperCase().replace(/[\s-]/g, '');
const asTyre = (v: unknown): TyreInfo | null => {
  const t = v as Partial<TyreInfo> | null | undefined;
  if (!t || !str(t.tyreSize)) return null;
  return { tyreSize: str(t.tyreSize), tyreType: optStr(t.tyreType), tubeType: optStr(t.tubeType), tyreCount: typeof t.tyreCount === 'number' ? t.tyreCount : null, specifications: optStr(t.specifications), spareAvailable: !!t.spareAvailable };
};
const asDimensions = (v: unknown): TruckDimensions | null => {
  if (v == null) return null;
  const d = v as Partial<TruckDimensions>;
  const out: TruckDimensions = {
    heightM: num(d.heightM), widthM: num(d.widthM), lengthM: num(d.lengthM), grossWeightT: num(d.grossWeightT), weightPerAxleT: num(d.weightPerAxleT),
    trailerCount: typeof d.trailerCount === 'number' ? d.trailerCount : 0,
  };
  const problem = checkDimensions(out);
  if (problem) throw validation(problem);
  return out;
};
const truckOf = (a: Account, id: string) => {
  const t = a.trucks.find((x) => x.id === id);
  if (!t) throw err(404, 'Truck not found', 'NOT_FOUND');
  return t;
};

route('GET', '/trucks', ({ acc }) => acc().trucks);
route('GET', '/trucks/:id', ({ acc, params }) => truckOf(acc(), params.id));
route('POST', '/trucks', ({ acc, body }) => {
  const a = acc();
  const reg = normReg(body.registrationNumber);
  if (!REG_RE.test(reg)) throw validation('Enter a valid registration number, e.g. MH12AB1234');
  if (a.trucks.some((t) => t.registrationNumber === reg)) throw err(409, 'This truck is already added.', 'DUPLICATE_TRUCK');
  const isPrimary = a.trucks.length === 0 || !!body.isPrimary;
  if (isPrimary) a.trucks.forEach((t) => { t.isPrimary = false; });
  const truck: Truck = {
    id: newId('truck'), registrationNumber: reg, model: optStr(body.model), manufacturer: optStr(body.manufacturer), truckType: optStr(body.truckType), axles: num(body.axles),
    fuelType: optStr(body.fuelType), photoUrl: null, rcUrl: null, verificationStatus: 'NOT_SUBMITTED', isPrimary, tyre: asTyre(body.tyre), dimensions: asDimensions(body.dimensions), createdAt: nowIso(),
  };
  a.trucks.push(truck);
  a.profile.truckCount = a.trucks.length;
  return truck;
});
route('PUT', '/trucks/:id', ({ acc, params, body }) => {
  const a = acc();
  const t = truckOf(a, params.id);
  if (body.registrationNumber !== undefined) {
    const reg = normReg(body.registrationNumber);
    if (!REG_RE.test(reg)) throw validation('Enter a valid registration number, e.g. MH12AB1234');
    if (a.trucks.some((x) => x.id !== t.id && x.registrationNumber === reg)) throw err(409, 'Another truck has this registration number.', 'DUPLICATE_TRUCK');
    t.registrationNumber = reg;
  }
  if (body.model !== undefined) t.model = optStr(body.model);
  if (body.manufacturer !== undefined) t.manufacturer = optStr(body.manufacturer);
  if (body.truckType !== undefined) t.truckType = optStr(body.truckType);
  if (body.fuelType !== undefined) t.fuelType = optStr(body.fuelType);
  if (body.axles !== undefined) t.axles = num(body.axles);
  if (body.tyre !== undefined) t.tyre = asTyre(body.tyre);
  if (body.dimensions !== undefined) t.dimensions = asDimensions(body.dimensions);
  if (body.isPrimary === true) {
    a.trucks.forEach((x) => { x.isPrimary = false; });
    t.isPrimary = true;
  }
  return t;
});
route('POST', '/trucks/:id/documents', ({ acc, params, form }) => {
  const t = truckOf(acc(), params.id);
  const { fields, files } = readForm(form);
  const f = files[0];
  if (!f) throw err(400, 'Please choose a file', 'FILE_REQUIRED');
  if (fields.docType === 'TRUCK_PHOTO') t.photoUrl = f.uri;
  else if (fields.docType === 'RC') {
    t.rcUrl = f.uri;
    t.verificationStatus = 'PENDING_VERIFICATION';
  } else throw validation('Invalid document type');
  return t;
});

// ---- Requests: there is no provider network, so nothing can be delivered ----
const NO_SERVICE = () => err(
  503,
  'The request service is not connected yet. Your request is saved on this phone and has NOT been sent to any mechanic or shop.',
  'NO_SERVICE',
  undefined,
);
const noService = (): ApiError => {
  const e = NO_SERVICE();
  e.isNetworkError = true; // lets the app keep the request as "NOT SENT" and retry later
  return e;
};
route('POST', '/requests/breakdown', () => { throw noService(); });
route('POST', '/requests/tyre', () => { throw noService(); });
route('POST', '/mechanic-requests', () => { throw noService(); });
route('GET', '/requests/active', ({ acc }) => { acc(); return { active: [], awaitingAction: [] }; });
route('GET', '/requests/:id', ({ acc }) => { acc(); throw err(404, 'Request not found', 'NOT_FOUND'); });
route('GET', '/services/history', ({ acc }) => { acc(); return []; });
route('GET', '/payments/history', ({ acc }) => { acc(); return []; });
route('POST', '/reports', ({ acc, body }) => {
  const a = acc();
  const description = str(body.description);
  if (description.length < 10) throw validation('Please describe the problem (at least 10 characters)');
  const id = newId('rep');
  a.reports.push({ id, requestId: optStr(body.requestId), category: str(body.category) || 'OTHER', description, at: nowIso() });
  return { id, status: 'SAVED_ON_PHONE' };
});

// ---- Notifications (only real events create these; today none exist) ----
route('GET', '/notifications', ({ acc }) => {
  const items = acc().notifications;
  return { unread: items.filter((n) => !n.isRead).length, items };
});
route('PATCH', '/notifications/:id/read', ({ acc, params }) => {
  const n = acc().notifications.find((x) => x.id === params.id);
  if (!n) throw err(404, 'Notification not found', 'NOT_FOUND');
  n.isRead = true;
  return { ok: true };
});
route('POST', '/notifications/read-all', ({ acc }) => {
  acc().notifications.forEach((n) => { n.isRead = true; });
  return { ok: true };
});

// ---- Discovery: real places from OpenStreetMap ----
const centerFromQuery = (q: Record<string, string>): GeoPoint => {
  const lat = Number(q.lat);
  const lng = Number(q.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw validation('Your location is needed to find places near you.');
  return { lat, lng };
};
const radiusOf = (q: Record<string, string>) => Math.min(Number(q.radiusKm) || RADIUS_KM, MAX_RADIUS_KM);

// Garages SaarthiMitra surveyed come from the server (api/endpoints.ts sets this; local mode has none).
type ListedGarages = (center: GeoPoint, radiusKm: number) => Promise<Provider[]>;
let listedGarages: ListedGarages | null = null;
export const setListedGaragesSource = (fn: ListedGarages | null) => {
  listedGarages = fn;
};

route('GET', '/mechanics/nearby', async ({ db, query }) => {
  const center = centerFromQuery(query);
  const radius = radiusOf(query);
  // Connected: only the garages SaarthiMitra surveyed. Local mode has no server, so it lists OpenStreetMap places.
  const items = listedGarages ? await listedGarages(center, radius) : (await placesNear('MECHANIC', center, radius)) as Provider[];
  rememberPlaces(db, items);
  saveDb();
  return { radiusKm: radius, items };
});
route('GET', '/mechanics/:id', ({ db, params }) => {
  const p = db.places[params.id] as Provider | undefined;
  if (!p || (p as Provider).type !== 'MECHANIC') throw err(404, 'This place is not in the saved list any more. Go back and refresh the list.', 'NOT_FOUND');
  return { ...p, reviews: [] };
});
route('GET', '/tyre-shops/nearby', async ({ db, query }) => {
  const center = centerFromQuery(query);
  const radius = radiusOf(query);
  const raw = (await placesNear('TYRE_SHOP', center, radius)) as Provider[];
  rememberPlaces(db, raw);
  saveDb();
  // OpenStreetMap does not list tyre sizes, so whether a shop has the requested size is unknown (null).
  return { radiusKm: radius, items: raw.map((p) => ({ ...p, listsRequestedSize: null })) };
});
route('GET', '/tyre-shops/:id', ({ db, params }) => {
  const p = db.places[params.id] as Provider | undefined;
  if (!p || p.type !== 'TYRE_SHOP') throw err(404, 'This place is not in the saved list any more. Go back and refresh the list.', 'NOT_FOUND');
  return { ...p, reviews: [] };
});
// Food places come from the server's own copy (api/endpoints.ts sets this; local mode has none).
export interface FoodQuery { center: GeoPoint; radiusKm: number; category: FoodCategory; query: string }
type FoodSource = (q: FoodQuery) => Promise<{ items: FoodPlace[]; truncated: boolean }>;
let foodSource: FoodSource | null = null;
export const setFoodSource = (fn: FoodSource | null) => {
  foodSource = fn;
};

route('GET', '/food/nearby', async ({ db, query }) => {
  const center = centerFromQuery(query);
  const radius = radiusOf(query);
  const q: FoodQuery = { center, radiusKm: radius, category: (query.category as FoodCategory) || 'ALL', query: query.q || '' };
  if (foodSource) {
    const r = await foodSource(q);
    rememberPlaces(db, r.items); // for the detail screen
    saveDb();
    return { radiusKm: radius, ...r };
  }
  // Local mode: OpenStreetMap through the free Overpass API (places/osmFood.ts).
  const r = await searchFood(q, query.fresh === '1');
  return { radiusKm: radius, items: r.items, truncated: r.truncated };
});
route('GET', '/food/:id', ({ db, params }) => {
  const fromResults = foodPlaceFromSession(params.id);
  if (fromResults) return fromResults;
  const f = db.places[params.id] as FoodPlace | undefined;
  if (!f || !('cuisines' in f)) throw err(404, 'This place is not in the saved list any more. Go back and refresh the list.', 'NOT_FOUND');
  return f;
});

route('POST', '/route/suggestions', async ({ db, body }) => {
  const pts = (body.points as GeoPoint[] | undefined) ?? [];
  if (pts.length < 2) throw validation('A start and an end point are required');
  const corridorKm = Math.min(num(body.corridorKm) ?? 5, 20);
  const a = pts[0];
  const b = pts[pts.length - 1];
  const totalKm = haversineKm(a, b);
  const count = Math.min(Math.max(Math.ceil(totalKm / Math.max(corridorKm, 5)), 2), 24);
  const samples = Array.from({ length: count + 1 }, (_x, i) => ({ lat: a.lat + ((b.lat - a.lat) * i) / count, lng: a.lng + ((b.lng - a.lng) * i) / count }));
  const found = await placesAlong(samples, corridorKm);
  const near = (p: GeoPoint) => {
    let best = Infinity;
    let idx = 0;
    samples.forEach((s, i) => { const d = haversineKm(p, s); if (d < best) { best = d; idx = i; } });
    return { offRouteKm: round1(best), alongRouteKm: Math.round((totalKm * idx) / Math.max(samples.length - 1, 1)) };
  };
  const withRoute = <T extends { location?: GeoPoint }>(items: T[]) => items
    .filter((p): p is T & { location: GeoPoint } => !!p.location)
    .map((p) => ({ ...p, ...near(p.location) }))
    .sort((x, y) => x.alongRouteKm - y.alongRouteKm);
  const mechanics = withRoute(found.MECHANIC as Provider[]);
  const tyreShops = withRoute(found.TYRE_SHOP as Provider[]);
  const food = withRoute((found.FOOD as FoodPlace[]).map((f) => ({ ...f })));
  rememberPlaces(db, [...mechanics, ...tyreShops, ...food]);
  saveDb();
  return { routeKm: Math.round(totalKm), isStraightLine: true, corridorKm, mechanics, tyreShops, food };
});

// No real safety-zone data source exists yet, so none is shown.
route('GET', '/safety/zones', () => []);

// ---------------------------------------------------------------------------------------------
// Entry point used by api/client.ts
// ---------------------------------------------------------------------------------------------
/**
 * Lookups the phone does itself in every mode: nearby mechanics, tyre shops and food places, route
 * suggestions and safety zones. They read OpenStreetMap / Google directly and need no SaarthiMitra account,
 * so they keep working here when a SaarthiMitra backend handles everything else.
 */
export const isPhonePath = (rawPath: string) => /^\/(mechanics|tyre-shops|food|route|safety)\//.test(rawPath);

export async function localRequest<T>(method: string, rawPath: string, opts: { body?: unknown; form?: FormData } = {}): Promise<T> {
  if (!LOCAL_MODE && !isPhonePath(rawPath)) throw err(500, 'Local mode is off', 'LOCAL_MODE_OFF');
  const db = await getDb();
  const [path, qs] = rawPath.split('?');
  const query = parseQuery(qs);
  for (const rt of routes) {
    if (rt.method !== method) continue;
    const m = rt.re.exec(path);
    if (!m) continue;
    const params: Record<string, string> = {};
    rt.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
    const acc = () => {
      const a = db.accounts.find((x) => x.id === db.currentId);
      if (!a) throw err(401, 'Your session has expired. Please log in again.', 'SESSION_EXPIRED');
      return a;
    };
    try {
      const result = await rt.handler({ db, params, query, body: (opts.body as Body) ?? {}, form: opts.form, acc });
      saveDb();
      return clone(result) as T;
    } catch (e) {
      saveDb();
      throw e;
    }
  }
  throw err(404, 'Not found', 'NOT_FOUND');
}
