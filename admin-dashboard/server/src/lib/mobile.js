// Shared pieces of the mobile app API (/api/v1): phone numbers, one-time passwords,
// app sessions, in-app notifications, stored photos and request numbering.
import { randomInt, timingSafeEqual } from 'node:crypto';
import { inWorkingHours, skillFits, skillsOf } from './matching.js';
import { getDb, tx, nowIso, afterCommit } from '../db/index.js';
import { HttpError } from './http.js';
import { distanceKm, mechanicOrigin } from './location.js';
import { OPEN_REQUEST_TTL_MINUTES, EXPIRED_REASON, PHONE_RETENTION_HOURS } from './constants.js';
import { pushTo, saveDevice, removeDevice, validPushToken, pushConfigured, CHANNEL } from './push.js';
import { randomToken, sha256 } from './security.js';
import { linkQuery } from './signedLinks.js';
import { storage } from './storage.js';
import { smsConnected, smsSender, devCodesAllowed, appLoginDisabled } from './sms.js';

/** Error in the shape both apps read: { error: { message, code, details } }. */
export class AppError extends HttpError {
  constructor(status, message, code, details) {
    super(status, message, code);
    this.details = details;
  }
}
export const invalid = (message) => new AppError(400, message, 'VALIDATION_ERROR');
export const notFoundApp = (what) => new AppError(404, `${what} not found`, 'NOT_FOUND');

/* ---------------- phone numbers ---------------- */

export const isIndianMobile = (s) => typeof s === 'string' && /^[6-9]\d{9}$/.test(s);
/** "9876543210" -> "+91 98765 43210", the format the admin console stores. */
export const storedPhone = (digits) => `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
/** "+91 98765 43210" -> "9876543210" */
export const phoneDigits = (stored) => String(stored ?? '').replace(/\D/g, '').slice(-10);

/* ---------------- one-time passwords ---------------- */
// Codes are sent by SMS (lib/sms.js). Only in local development without a provider is the code returned,
// so the app can show it; in production that never happens and the server will not start without SMS.
// Only a hash of the code is stored. Limits per phone number, which resending a code does NOT reset:
//   - a code works for 5 minutes and allows 5 tries;
//   - at most 5 codes and 10 wrong tries per hour, after which the number is locked until the hour is over.

const OTP_MINUTES = 5;
const OTP_RESEND_SECONDS = 20;
const OTP_MAX_ATTEMPTS = 5;
const OTP_WINDOW_MINUTES = 60;
const OTP_SENDS_PER_WINDOW = 5;
const OTP_FAILS_PER_WINDOW = 10;
export { smsConnected };

const codeHash = (phone, code) => sha256(`${phone}:${code}`);
const sameHash = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const windowOpen = (row) => !!row?.window_started_at && Date.now() - Date.parse(row.window_started_at) < OTP_WINDOW_MINUTES * 60000;
const lockedMessage = () => new AppError(429, 'Too many attempts for this number. Please try again in an hour.', 'OTP_LOCKED');

/** Creates (or replaces) the code for this phone and sends it. Returns the fields of the app's OtpResponse. */
export async function createOtp(actorType, phone, purpose, payload = null) {
  if (appLoginDisabled()) throw new AppError(503, 'Login by SMS is not available at the moment. Please try again later.', 'SMS_UNAVAILABLE');
  const db = getDb();
  const prev = await db.prepare('SELECT * FROM app_otps WHERE actor_type = ? AND phone = ?').get(actorType, phone);
  if (prev && Date.now() - Date.parse(prev.sent_at) < OTP_RESEND_SECONDS * 1000) {
    throw new AppError(429, 'Please wait a few seconds before asking for a new code.', 'OTP_TOO_SOON');
  }
  const inWindow = windowOpen(prev);
  if (inWindow && (prev.sends_in_window >= OTP_SENDS_PER_WINDOW || prev.fails_in_window >= OTP_FAILS_PER_WINDOW)) throw lockedMessage();

  const code = String(randomInt(0, 1000000)).padStart(6, '0');
  const now = Date.now();
  const iso = new Date(now).toISOString();
  await db.prepare(`INSERT INTO app_otps (actor_type, phone, purpose, code_hash, payload, attempts, sent_at, expires_at, verified_at,
                window_started_at, sends_in_window, fails_in_window)
              VALUES (?,?,?,?,?,0,?,?,NULL,?,1,0)
              ON CONFLICT (actor_type, phone) DO UPDATE SET purpose = excluded.purpose, code_hash = excluded.code_hash,
                payload = COALESCE(excluded.payload, app_otps.payload), attempts = 0, sent_at = excluded.sent_at,
                expires_at = excluded.expires_at, verified_at = NULL,
                window_started_at = ?, sends_in_window = ?, fails_in_window = ?`)
    .run(actorType, phone, purpose, codeHash(phone, code), payload ? JSON.stringify(payload) : null,
      iso, new Date(now + OTP_MINUTES * 60000).toISOString(), iso,
      inWindow ? prev.window_started_at : iso, inWindow ? prev.sends_in_window + 1 : 1, inWindow ? prev.fails_in_window : 0);

  const send = smsSender();
  if (send) {
    try {
      await send(phone, code);
    } catch (err) {
      // The code itself is never logged; the stored one is withdrawn so it cannot be used.
      console.error(`[sms] could not send a login code to ••••${phone.slice(-4)}: ${err.message}`);
      await db.prepare('UPDATE app_otps SET code_hash = ?, expires_at = ? WHERE actor_type = ? AND phone = ?').run('withdrawn', iso, actorType, phone);
      throw new AppError(502, 'We could not send the SMS right now. Please try again in a minute.', 'SMS_FAILED');
    }
  }
  return {
    sent: !!send, smsDelivered: !!send, expiresInSeconds: OTP_MINUTES * 60, resendAfterSeconds: OTP_RESEND_SECONDS,
    ...(devCodesAllowed() ? { devOtp: code } : {}),
  };
}

/** Checks the code. On success the row is marked verified and returned (with its parsed payload). */
export async function verifyOtp(actorType, phone, code) {
  const db = getDb();
  const row = await db.prepare('SELECT * FROM app_otps WHERE actor_type = ? AND phone = ?').get(actorType, phone);
  if (!row || row.verified_at) throw new AppError(400, 'Please request a new OTP.', 'OTP_MISSING');
  // The hourly 'locked' state stops new codes being sent (createOtp). It does not stop someone from entering a code they already
  // received: the per-code attempt cap below is what limits guessing.
  if (Date.parse(row.expires_at) <= Date.now()) throw new AppError(400, 'This OTP has expired. Request a new one.', 'OTP_EXPIRED');
  // The try is counted before the code is compared, in one statement, so parallel guesses cannot exceed the limit.
  const counted = await db.prepare(`UPDATE app_otps SET attempts = attempts + 1 WHERE id = ? AND attempts < ? AND verified_at IS NULL RETURNING attempts`)
    .get(row.id, OTP_MAX_ATTEMPTS);
  if (!counted) throw new AppError(429, 'Too many wrong attempts. Request a new OTP.', 'OTP_LOCKED');
  if (!sameHash(row.code_hash, codeHash(phone, String(code ?? '').trim()))) {
    await db.prepare('UPDATE app_otps SET fails_in_window = fails_in_window + 1 WHERE id = ?').run(row.id);
    throw new AppError(400, 'That OTP is not correct.', 'OTP_INVALID', { attemptsLeft: OTP_MAX_ATTEMPTS - counted.attempts });
  }
  await db.prepare('UPDATE app_otps SET verified_at = ? WHERE id = ?').run(nowIso(), row.id);
  return { ...row, payload: row.payload ? JSON.parse(row.payload) : null };
}

/** True when this phone passed the OTP check in the last few minutes and has not used it yet. */
export async function consumeVerifiedOtp(actorType, phone) {
  const db = getDb();
  const row = await db.prepare('SELECT id, verified_at FROM app_otps WHERE actor_type = ? AND phone = ?').get(actorType, phone);
  if (!row?.verified_at || Date.now() - Date.parse(row.verified_at) > 10 * 60000) return false;
  await db.prepare('DELETE FROM app_otps WHERE id = ?').run(row.id);
  return true;
}

/* ---------------- sessions ---------------- */

const ACCESS_HOURS = { driver: 12, mechanic: 7 * 24 };
const REFRESH_DAYS = 30;
const TOUCH_EVERY_MS = 60_000;

export async function issueSession(actorType, actorId) {
  const accessToken = `sma_${randomToken()}`;
  const refreshToken = actorType === 'driver' ? `smr_${randomToken()}` : null;
  const now = Date.now();
  await getDb().prepare(`INSERT INTO app_sessions (actor_type, actor_id, access_hash, access_expires_at, refresh_hash, refresh_expires_at, created_at)
                   VALUES (?,?,?,?,?,?,?)`)
    .run(actorType, actorId, sha256(accessToken), new Date(now + ACCESS_HOURS[actorType] * 3600000).toISOString(),
      refreshToken ? sha256(refreshToken) : null, refreshToken ? new Date(now + REFRESH_DAYS * 86400000).toISOString() : null,
      new Date(now).toISOString());
  return { accessToken, refreshToken };
}

/** Swaps a valid refresh token for a new pair (the old pair stops working). */
export async function rotateSession(refreshToken) {
  const db = getDb();
  const s = typeof refreshToken === 'string' ? await db.prepare('SELECT * FROM app_sessions WHERE refresh_hash = ?').get(sha256(refreshToken)) : null;
  if (!s || Date.parse(s.refresh_expires_at) < Date.now()) throw new AppError(401, 'Your session has expired. Please log in again.', 'SESSION_EXPIRED');
  await db.prepare('DELETE FROM app_sessions WHERE id = ?').run(s.id);
  return issueSession(s.actor_type, s.actor_id);
}

const bearer = (req) => /^Bearer\s+(sma_[A-Za-z0-9_-]{20,100})$/.exec(req.get('authorization') ?? '')?.[1];

export async function endSession(req) {
  const token = bearer(req);
  if (token) await getDb().prepare('DELETE FROM app_sessions WHERE access_hash = ?').run(sha256(token));
}

/** Middleware: requires a signed-in app user of this kind and sets req.actorId. */
export function appAuth(actorType) {
  return async (req, _res, next) => {
    const expired = new AppError(401, 'Your session has expired. Please log in again.', 'SESSION_EXPIRED');
    const token = bearer(req);
    if (!token) return next(expired);
    const db = getDb();
    const s = await db.prepare('SELECT * FROM app_sessions WHERE access_hash = ?').get(sha256(token));
    if (!s || s.actor_type !== actorType || Date.parse(s.access_expires_at) < Date.now()) return next(expired);
    if (!s.last_used_at || Date.now() - Date.parse(s.last_used_at) > TOUCH_EVERY_MS) {
      const now = nowIso();
      await db.prepare('UPDATE app_sessions SET last_used_at = ? WHERE id = ?').run(now, s.id);
      if (actorType === 'driver') await db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(now, s.actor_id);
    }
    req.actorId = s.actor_id;
    next();
  };
}

/* ---------------- notifications ---------------- */

/**
 * Adds a notification to the app's in-app list and, once the surrounding change is saved,
 * sends it to the account's phones as a push. One call is one notification: nothing else pushes it again.
 */
export async function notifyApp(db, actorType, actorId, kind, title, body, requestId = null) {
  await db.prepare(`INSERT INTO app_notifications (actor_type, actor_id, kind, title, body, request_id, created_at)
              VALUES (?,?,?,?,?,?,?)`).run(actorType, actorId, kind, title, body, requestId, nowIso());
  afterCommit(() => pushTo(actorType, [actorId], { title, body, data: { type: kind, requestId } }));
}

/** Tells the mechanic app's user behind a `mechanics` row something (no-op for rows without an app account). */
export async function notifyMechanic(db, mechanicId, kind, body, requestId = null) {
  const acc = await db.prepare('SELECT id FROM mechanic_accounts WHERE mechanic_id = ?').get(mechanicId);
  if (acc) await notifyApp(db, 'mechanic', acc.id, kind, 'SaarthiMitra', body, requestId);
}

const NEW_REQUEST_FANOUT = 50; // most mechanics told about one new request (the nearest ones)

/**
 * Tells approved mechanics who are Available, free and close enough that a new request is waiting, and
 * returns how many that is. A push only: the request already shows in their New Requests list, so no
 * in-app row is added. Distance is measured the way that list measures it (mechanicOrigin: fresh live
 * position, else the garage pin); a mechanic with no origin cannot see the request and is not counted.
 */
export async function pushNewRequestToMechanics(db, request, label) {
  if (request.lat == null) return 0;
  const rows = await db.prepare(`SELECT m.*, a.id AS account_id, a.data AS account_data FROM mechanics m JOIN mechanic_accounts a ON a.mechanic_id = m.id
    WHERE m.is_demo = 0 AND m.verification_status = 'verified' AND m.availability = 'online'
      AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.mechanic_id = m.id AND r.status IN ('mechanic_assigned','on_the_way','arrived','in_progress'))`).all();
  // Only mechanics who do this kind of work, are in their working hours, and are not the one who just gave it back.
  const suitable = rows.filter((m) => m.id !== request.except && skillFits(skillsOf(m.account_data), request.problem)
    && inWorkingHours(JSON.parse(m.account_data || '{}').availability));
  const near = suitable.map((m) => {
    const from = mechanicOrigin(m);
    return { id: m.account_id, km: from ? distanceKm(from.lat, from.lng, request.lat, request.lng) : null, radius: m.service_radius_km };
  }).filter((m) => m.km != null && m.km <= m.radius)
    .sort((a, b) => a.km - b.km).slice(0, NEW_REQUEST_FANOUT);
  if (!near.length) return 0;
  if (pushConfigured()) {
    const place = request.city ? ` in ${request.city}` : '';
    afterCommit(() => pushTo('mechanic', near.map((m) => m.id), {
      title: 'New breakdown request', body: `${label}${place}. Open SaarthiMitra to see it.`,
      data: { type: 'sos', requestId: request.id }, channel: CHANNEL.sos,
    }));
  }
  return near.length;
}

/** Open requests (no mechanic yet) older than this are expired; ISO text, so it compares with created_at. */
export const openCutoff = () => new Date(Date.now() - OPEN_REQUEST_TTL_MINUTES * 60000).toISOString();

/**
 * Cancels requests that no mechanic accepted within OPEN_REQUEST_TTL_MINUTES and tells the driver.
 * Safe to run repeatedly and from several servers: each row is claimed by its own conditional update.
 * Returns the number of requests expired.
 */
export async function expireOpenRequests() {
  const db = getDb();
  const stale = await db.prepare(`SELECT id FROM requests WHERE is_demo = 0 AND mechanic_id IS NULL AND status = 'pending' AND COALESCE(open_since, created_at) <= ? LIMIT 200`).all(openCutoff());
  let n = 0;
  for (const { id } of stale) {
    await tx(async (t) => {
      const now = nowIso();
      const done = await t.prepare(`UPDATE requests SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, cancelled_by = 'system', updated_at = ?
        WHERE id = ? AND mechanic_id IS NULL AND status = 'pending'`).run(now, EXPIRED_REASON, now, id);
      if (!done.changes) return;
      const r = await t.prepare('SELECT user_id FROM requests WHERE id = ?').get(id);
      await addRequestEvent(t, id, 'cancelled', `${EXPIRED_REASON}. The request was closed automatically after ${OPEN_REQUEST_TTL_MINUTES} minutes.`, 'system', null);
      await notifyApp(t, 'driver', r.user_id, 'request_expired', 'No mechanic found',
        `No mechanic accepted your request ${id} in time, so it was closed. You can raise a new request.`, id);
      n += 1;
    });
  }
  return n;
}

/* ---------------- push registration ---------------- */

/** Body of the apps' "register this phone" call: { token, platform }. */
export async function registerDevice(actorType, actorId, body) {
  const platform = body?.platform === 'ios' ? 'ios' : body?.platform === 'android' ? 'android' : null;
  if (!validPushToken(body?.token) || !platform) throw invalid('The notification token is not valid.');
  await saveDevice(actorType, actorId, body.token, platform);
  // pushEnabled false: the token is kept, but this server has no Firebase key yet, so nothing can be sent.
  return { ok: true, pushEnabled: pushConfigured() };
}

export async function unregisterDevice(actorType, actorId, body) {
  if (validPushToken(body?.token)) await removeDevice(actorType, actorId, body.token);
  return { ok: true };
}

/* ---------------- stored images ---------------- */

const IMAGE_TYPES = {
  'image/jpeg': { ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
  'image/png': { ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47] },
  'image/webp': { ext: 'webp', magic: [0x52, 0x49, 0x46, 0x46] },
  'application/pdf': { ext: 'pdf', magic: [0x25, 0x50, 0x44, 0x46] },
};
// The apps shrink photos before sending; this limit only has to cover an original that could not be shrunk.
export const MAX_FILE_BYTES = 12 * 1024 * 1024;

/** Finds the real type from the file's first bytes (the declared type is not trusted). */
export function sniffType(bytes, { allowPdf = false } = {}) {
  for (const [mime, t] of Object.entries(IMAGE_TYPES)) {
    if (mime === 'application/pdf' && !allowPdf) continue;
    if (t.magic.every((b, i) => bytes[i] === b)) return { mime, ext: t.ext };
  }
  return null;
}

/** Stores bytes as <folder>/<random name>.<ext> and returns that path (what the database keeps). */
export async function storeFile(folder, bytes, type) {
  const path = `${folder}/${randomToken(16)}.${type.ext}`;
  await storage.put(path, bytes, type.mime);
  return path;
}

/** "data:image/jpeg;base64,..." -> { bytes, mime, ext }, or null when it is not an acceptable file. */
export function decodeDataUrl(dataUrl, opts) {
  const m = /^data:[a-z]+\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof dataUrl === 'string' ? dataUrl : '');
  if (!m) return null;
  const bytes = Buffer.from(m[1], 'base64');
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) return null;
  const type = sniffType(bytes, opts);
  return type ? { bytes, ...type } : null;
}

export async function addRequestMedia(db, requestId, kind, bytes, type, description = null) {
  const id = randomToken(24);
  const filePath = await storeFile(`requests/${requestId}`, bytes, type);
  await db.prepare(`INSERT INTO request_media (id, request_id, kind, file_path, mime_type, description, created_at) VALUES (?,?,?,?,?,?,?)`)
    .run(id, requestId, kind, filePath, type.mime, description, nowIso());
  return id;
}

/** True while the driver and mechanic of this request may see each other's phone number: active, or ended less than PHONE_RETENTION_HOURS ago. */
export function contactOpen(r) {
  if (r.status !== 'completed' && r.status !== 'cancelled') return true;
  const ended = Date.parse((r.status === 'completed' ? r.completed_at : r.cancelled_at) ?? r.updated_at);
  return !Number.isFinite(ended) || Date.now() - ended <= PHONE_RETENTION_HOURS * 3600000;
}

export const MEDIA_SCOPE = 'request-media';
/** Request photos open only through this short-lived signed link (the apps load them as plain image URLs). Every API response that lists photos makes a fresh one. */
export const mediaPath = (id) => `/api/v1/media/${id}?${linkQuery(MEDIA_SCOPE, id, 6 * 60 * 60)}`;

/* ---------------- requests ---------------- */

/**
 * Once the assigned mechanic is this close to the driver (or has arrived), the driver can no longer
 * cancel the request from the app. It stops a job being taken off the platform at the last moment:
 * "cancel it in the app and pay me directly". Staff can still cancel from the console.
 */
export const CANCEL_LOCK_KM = 1;
export const CANCEL_LOCKED_MESSAGE = 'Your mechanic has reached you or is less than 1 km away, so this request can no longer be cancelled. '
  + 'If the mechanic has not come, or asks you to cancel and pay outside SaarthiMitra, use "Report a problem".';

export async function addRequestEvent(db, requestId, status, note, actorType, actorId) {
  await db.prepare(`INSERT INTO request_events (request_id, status, note, actor_type, actor_id, created_at)
              VALUES (?,?,?,?,?,?)`).run(requestId, status, note, actorType, actorId, nowIso());
}

/** Same as addRequestEvent, but does nothing when the latest event of the request already has this status
 *  (a repeated or simultaneous "On the Way" / "Arrived" update must not appear twice in the timeline). */
export async function addRequestEventOnce(db, requestId, status, note, actorType, actorId) {
  const last = await db.prepare('SELECT status FROM request_events WHERE request_id = ? ORDER BY id DESC LIMIT 1').get(requestId);
  if (last?.status === status) return false;
  await addRequestEvent(db, requestId, status, note, actorType, actorId);
  return true;
}

/** The driver app's breakdown categories: label shown to mechanics and the console category they map to. */
export const BREAKDOWN_CATEGORIES = {
  ENGINE: { label: 'Engine Problem', categoryId: 'engine' },
  BATTERY: { label: 'Battery Problem', categoryId: 'battery' },
  BRAKE: { label: 'Brake Problem', categoryId: 'vehicle_breakdown' },
  CLUTCH: { label: 'Clutch Problem', categoryId: 'vehicle_breakdown' },
  ELECTRICAL: { label: 'Electrical Problem', categoryId: 'vehicle_breakdown' },
  FUEL: { label: 'Fuel Problem', categoryId: 'fuel_emergency' },
  OVERHEATING: { label: 'Vehicle Overheating', categoryId: 'engine' },
  ACCIDENT: { label: 'Accident / Collision', categoryId: 'emergency' },
  OTHER: { label: 'Other Mechanical Issue', categoryId: 'general_roadside' },
};
