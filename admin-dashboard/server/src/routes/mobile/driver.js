// Truck driver app API. Paths and response shapes follow mobile-app/src/driver/api/endpoints.ts.
// Nearby places (mechanics, tyre shops, food, route suggestions) are looked up on the phone and
// are not part of this server.
import { Router } from 'express';
import multer from 'multer';
import { getDb, tx, nowIso } from '../../db/index.js';
import { ACTIVE_STATUSES, EXPIRED_REASON, NO_SHOW_MINUTES } from '../../lib/constants.js';
import { sendStoredFile } from '../../lib/storage.js';
import { pushConfigured } from '../../lib/push.js';
import { devCodesAllowed } from '../../lib/sms.js';
import { track } from '../../lib/analytics.js';
import { randomToken } from '../../lib/security.js';
import { garagesNear } from '../../lib/garages.js';
import { foodNear } from '../../lib/foodPlaces.js';
import { nextNumberedId } from '../../lib/ids.js';
import { retryOnIdClash } from '../../lib/money.js';
import { throttle, otpSendCap } from '../../lib/throttle.js';
import { DELETE_PURPOSE, deletionBlocker, deleteDriverAccount } from '../../lib/accountDeletion.js';
import { emailConfigured } from '../../lib/email.js';
import { createEmailCode, verifyEmailCode, normalizeEmail, demoCodes } from '../../lib/emailCodes.js';
import { demoLoginFor, startDemoLogin, isDemoAttempt, verifyDemoPassword } from '../../lib/demoLogin.js';
import { startSupabaseEmail, confirmedEmailOf, pendingRegistration, finishSupabaseEmail } from '../../lib/supabaseEmail.js';
import { livePosition, bestDistance, distanceKm } from '../../lib/location.js';
import {
  AppError, invalid, notFoundApp, isIndianMobile, storedPhone, phoneDigits, createOtp, verifyOtp, issueSession, rotateSession,
  endSession, appAuth, notifyApp, notifyMechanic, pushNewRequestToMechanics, registerDevice, unregisterDevice, sniffType, storeFile, addRequestMedia, mediaPath, addRequestEvent,
  BREAKDOWN_CATEGORIES, MAX_FILE_BYTES, smsConnected, CANCEL_LOCKED_MESSAGE, MEDIA_SCOPE, contactOpen,
} from '../../lib/mobile.js';
import { linkValid } from '../../lib/signedLinks.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 6 } });

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const optStr = (v, max = 300) => { const s = str(v).slice(0, max); return s || null; };
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const LANGS = ['en', 'hi', 'mr'];

/* ---------------- auth ---------------- */

const SERVICE_RADIUS_KM = 10;
const MAX_SERVICE_RADIUS_KM = 50;

router.get('/auth/config', (_req, res) => {
  res.json({
    emailLogin: emailConfigured() || demoCodes(),
    otpMode: smsConnected() ? 'sms' : devCodesAllowed() ? 'dev (no SMS provider connected)' : 'unavailable',
    devSimulatorEnabled: false,
    serviceRadiusKm: SERVICE_RADIUS_KM, maxServiceRadiusKm: MAX_SERVICE_RADIUS_KM,
    payments: { mode: 'DEMO', upiEnabled: false },
    pushNotifications: pushConfigured(),
    requestsEnabled: true,
  });
});

const findUser = async (db, phone) => await db.prepare('SELECT * FROM users WHERE phone = ? AND is_demo = 0').get(storedPhone(phone));
const ALREADY = () => new AppError(409, 'This mobile number is already registered. Please log in.', 'ALREADY_REGISTERED');

// The older phone login has no way to deliver its code (no SMS provider), so it proves nothing.
// It is OFF unless SM_DRIVER_PHONE_LOGIN=on (dev/testing only).
const phoneLogin = (_req, _res, next) => (process.env.SM_DRIVER_PHONE_LOGIN !== 'on'
  ? next(new AppError(403, 'Please update the app and log in with your email address.', 'PHONE_LOGIN_DISABLED'))
  : next());

const registrationFields = (b) => ({
  fullName: str(b.fullName).slice(0, 100), phone: str(b.phone), email: str(b.email).slice(0, 160), address: str(b.address).slice(0, 300),
  state: str(b.state).slice(0, 80), city: str(b.city).slice(0, 80), preferredLanguage: LANGS.includes(b.preferredLanguage) ? b.preferredLanguage : 'en',
});
function checkRegistration(fields) {
  if (fields.fullName.length < 2) throw invalid('Enter your full name');
  if (!isIndianMobile(fields.phone)) throw invalid('Enter a valid 10-digit mobile number');
  if (fields.email && !isEmail(fields.email)) throw invalid('Enter a valid email or leave it empty');
  if (fields.address.length < 3) throw invalid('Enter your address');
  if (fields.state.length < 2) throw invalid('Choose your state');
  if (fields.city.length < 2) throw invalid('Choose your city');
}

router.post('/auth/register', phoneLogin, async (req, res) => {
  throttle(req, 30);
  otpSendCap(req);
  const fields = registrationFields(req.body ?? {});
  checkRegistration(fields);
  if (await findUser(getDb(), fields.phone)) throw ALREADY();
  res.json(await createOtp('driver', fields.phone, 'REGISTER', fields));
});

router.post('/auth/send-otp', phoneLogin, async (req, res) => {
  throttle(req, 30);
  otpSendCap(req);
  const phone = str(req.body?.phone);
  const purpose = req.body?.purpose === 'REGISTER' ? 'REGISTER' : 'LOGIN';
  if (!isIndianMobile(phone)) throw invalid('Enter a valid 10-digit mobile number');
  const db = getDb();
  const user = await findUser(db, phone);
  if (purpose === 'LOGIN') {
    if (!user) throw new AppError(404, 'No account found for this number. Please register first.', 'USER_NOT_FOUND');
  } else {
    if (user) throw ALREADY();
    const pending = await db.prepare("SELECT payload FROM app_otps WHERE actor_type = 'driver' AND phone = ? AND purpose = 'REGISTER'").get(phone);
    if (!pending?.payload) throw new AppError(400, 'Please fill the registration form again.', 'REGISTRATION_MISSING');
  }
  res.json(await createOtp('driver', phone, purpose));
});

const defaultProfile = (f = {}) => ({
  address: f.address || null, state: f.state || null, emergencyContact: null, preferredLanguage: f.preferredLanguage || 'en',
  photoFileId: null, licence: { number: null, type: null, issuingState: null, expiryDate: null },
  kyc: { status: 'NOT_SUBMITTED', remarks: null }, documents: [], locationSharingConsent: false,
  notificationPrefs: { service: true, announcements: true },
});

router.post('/auth/verify-otp', phoneLogin, async (req, res) => {
  throttle(req, 60);
  const phone = str(req.body?.phone);
  const purpose = req.body?.purpose === 'REGISTER' ? 'REGISTER' : 'LOGIN';
  if (!isIndianMobile(phone)) throw invalid('Enter a valid 10-digit mobile number');
  if (!/^\d{6}$/.test(str(req.body?.otp))) throw invalid('OTP must be 6 digits');

  // Checked outside the transaction below, so a wrong attempt is counted even though the request fails.
  const otp = await verifyOtp('driver', phone, req.body.otp);
  const out = await tx(async (db) => {
    let user = await findUser(db, phone);
    let isNewUser = false;
    if (purpose === 'REGISTER') {
      if (user) throw ALREADY();
      const f = otp.payload;
      if (otp.purpose !== 'REGISTER' || !f) throw new AppError(400, 'Registration data missing. Please register again.', 'REGISTRATION_MISSING');
      const now = nowIso();
      const id = Number((await db.prepare('INSERT INTO users (name, email, phone, city, registered_at, last_active_at) VALUES (?,?,?,?,?,?) RETURNING id')
        .run(f.fullName, f.email || null, storedPhone(phone), f.city, now, now)).lastInsertRowid);
      await db.prepare('INSERT INTO driver_profiles (user_id, data) VALUES (?,?)').run(id, JSON.stringify(defaultProfile(f)));
      user = { id, blocked: 0 };
      isNewUser = true;
    } else if (!user) {
      throw new AppError(404, 'No account found for this number. Please register first.', 'USER_NOT_FOUND');
    }
    if (user.blocked) throw new AppError(403, 'This account is blocked. Contact SaarthiMitra support.', 'ACCOUNT_BLOCKED');
    await db.prepare("DELETE FROM app_otps WHERE actor_type = 'driver' AND phone = ?").run(phone);
    track('driver_app', user.id, isNewUser ? 'sign_up' : 'login', { method: 'otp' });
    return { ...await issueSession('driver', user.id), isNewUser, userId: String(user.id) };
  });
  res.json(out);
});

/* ---------------- email verification codes ---------------- */

const accountsByEmail = (db, email) =>
  db.prepare('SELECT * FROM users WHERE lower(trim(email)) = ? AND is_demo = 0 AND deleted_at IS NULL').all(email);
/**
 * True when an account proved this address with a code. An address only typed into someone's profile does not count,
 * so it can never stop the real owner from registering; their registration takes it over (completeEmailAuth).
 */
const emailClaimed = async (db, email) => (await accountsByEmail(db, email)).some((u) => u.email_verified_at);
const EMAIL_TAKEN = () => new AppError(409, 'This email address already has an account. Please log in.', 'ALREADY_REGISTERED');
const PHONE_TAKEN = () => new AppError(409, 'This mobile number already has an account. If you cannot log in with your email, contact SaarthiMitra support to add it.', 'ALREADY_REGISTERED');

/** The account this address signs in to: the one that verified it, else the only one that saved it. */
async function loginAccount(db, email) {
  const rows = await accountsByEmail(db, email);
  const verified = rows.find((u) => u.email_verified_at);
  if (verified) return verified;
  if (rows.length > 1) throw new AppError(409, 'This email is saved on more than one account. Please contact SaarthiMitra support.', 'EMAIL_SHARED');
  if (!rows.length) {
    throw new AppError(404, 'No account uses this email. New drivers can register. If you already have an account, contact SaarthiMitra support to add your email.', 'USER_NOT_FOUND');
  }
  return rows[0];
}

const emailOf = (req) => {
  const email = normalizeEmail(req.body?.email);
  if (email.length > 160 || !isEmail(email)) throw invalid('Enter a valid email address');
  return email;
};

router.post('/auth/email/register', async (req, res) => {
  throttle(req, 30);
  const fields = registrationFields(req.body ?? {});
  fields.email = normalizeEmail(fields.email);
  if (!isEmail(fields.email)) throw invalid('Enter a valid email address');
  checkRegistration(fields);
  const db = getDb();
  if (await findUser(db, fields.phone)) throw PHONE_TAKEN();
  if (await emailClaimed(db, fields.email)) throw EMAIL_TAKEN();
  // Listed demo emails get the demo password step instead of an emailed code (lib/demoLogin.js).
  res.json(demoLoginFor(fields.email) ? await startDemoLogin(fields.email, 'REGISTER', fields) : await createEmailCode(fields.email, 'REGISTER', fields));
});

router.post('/auth/email/send-code', async (req, res) => {
  throttle(req, 30);
  const email = emailOf(req);
  const purpose = req.body?.purpose === 'REGISTER' ? 'REGISTER' : 'LOGIN';
  const db = getDb();
  if (purpose === 'LOGIN') await loginAccount(db, email);
  else {
    if (await emailClaimed(db, email)) throw EMAIL_TAKEN();
    const pending = await db.prepare("SELECT payload FROM app_email_codes WHERE email = ? AND purpose = 'REGISTER'").get(email);
    if (!pending?.payload) throw new AppError(400, 'Please fill the registration form again.', 'REGISTRATION_MISSING');
  }
  res.json(demoLoginFor(email) ? await startDemoLogin(email, purpose) : await createEmailCode(email, purpose));
});

/**
 * After an email was proven (emailed code, demo password or Supabase code): creates the account for a
 * registration, or finds it for a login, and starts the app session. Run inside a transaction.
 */
async function completeEmailAuth(db, email, purpose, f, method) {
  let user;
  let isNewUser = false;
  if (purpose === 'REGISTER') {
    if (!f) throw new AppError(400, 'Registration data missing. Please register again.', 'REGISTRATION_MISSING');
    if (await findUser(db, f.phone)) throw PHONE_TAKEN();
    if (await emailClaimed(db, email)) throw EMAIL_TAKEN();
    const now = nowIso();
    const id = Number((await db.prepare('INSERT INTO users (name, email, email_verified_at, phone, city, registered_at, last_active_at) VALUES (?,?,?,?,?,?,?) RETURNING id')
      .run(f.fullName, email, now, storedPhone(f.phone), f.city, now, now)).lastInsertRowid);
    await db.prepare('INSERT INTO driver_profiles (user_id, data) VALUES (?,?)').run(id, JSON.stringify(defaultProfile(f)));
    await db.prepare('UPDATE app_email_codes SET payload = NULL WHERE email = ?').run(email);
    // Whoever only typed this address into their profile loses it: the new driver just proved it is theirs.
    await db.prepare('UPDATE users SET email = NULL WHERE lower(trim(email)) = ? AND email_verified_at IS NULL AND id <> ?').run(email, id);
    user = { id, blocked: 0 };
    isNewUser = true;
  } else {
    user = await loginAccount(db, email);
    if (user.blocked) throw new AppError(403, 'This account is blocked. Contact SaarthiMitra support.', 'ACCOUNT_BLOCKED');
    await db.prepare('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?').run(nowIso(), user.id);
  }
  track('driver_app', user.id, isNewUser ? 'sign_up' : 'login', { method });
  return { ...await issueSession('driver', user.id), isNewUser, userId: String(user.id) };
}

router.post('/auth/email/verify', async (req, res) => {
  throttle(req, 60);
  const email = emailOf(req);
  const purpose = req.body?.purpose === 'REGISTER' ? 'REGISTER' : 'LOGIN';
  const demo = await isDemoAttempt(email);
  if (demo ? !str(req.body?.code) || str(req.body.code).length > 100 : !/^\d{6}$/.test(str(req.body?.code))) {
    throw invalid(demo ? 'Enter the demo password' : 'The code must be 6 digits');
  }

  // Outside the transaction, so a wrong attempt is counted even though the request fails.
  const checked = demo ? await verifyDemoPassword(email, purpose, req.body.code) : await verifyEmailCode(email, purpose, req.body.code);
  const out = await tx((db) => completeEmailAuth(db, email, purpose, checked.payload, demo ? 'demo_password' : 'email_code'));
  res.json(out);
});

// Email codes sent and checked by Supabase Auth (lib/supabaseEmail.js). /start checks the form (and keeps a
// registration) before the app asks Supabase for a code; /finish takes the Supabase access token, confirms the
// email with Supabase, then logs in or creates the account exactly like the emailed-code route above.
router.post('/auth/email/supabase/start', async (req, res) => {
  throttle(req, 30);
  const purpose = req.body?.purpose === 'REGISTER' ? 'REGISTER' : 'LOGIN';
  const db = getDb();
  if (purpose === 'REGISTER') {
    const fields = registrationFields(req.body ?? {});
    fields.email = normalizeEmail(fields.email);
    if (!isEmail(fields.email)) throw invalid('Enter a valid email address');
    checkRegistration(fields);
    if (await findUser(db, fields.phone)) throw PHONE_TAKEN();
    if (await emailClaimed(db, fields.email)) throw EMAIL_TAKEN();
    return res.json(demoLoginFor(fields.email) ? await startDemoLogin(fields.email, 'REGISTER', fields) : await startSupabaseEmail(fields.email, 'REGISTER', fields));
  }
  const email = emailOf(req);
  await loginAccount(db, email); // a clear "no account uses this email" before any email is sent
  res.json(demoLoginFor(email) ? await startDemoLogin(email, 'LOGIN') : await startSupabaseEmail(email, 'LOGIN'));
});

router.post('/auth/email/supabase/finish', async (req, res) => {
  throttle(req, 60);
  const purpose = req.body?.purpose === 'REGISTER' ? 'REGISTER' : 'LOGIN';
  const email = await confirmedEmailOf(req.body?.accessToken);
  const f = purpose === 'REGISTER' ? await pendingRegistration(email) : null;
  const out = await tx(async (db) => {
    const result = await completeEmailAuth(db, email, purpose, f, 'supabase_email');
    await finishSupabaseEmail(db, email);
    return result;
  });
  res.json(out);
});

router.post('/auth/refresh', async (req, res) => {
  const tokens = await rotateSession(req.body?.refreshToken);
  res.json(tokens);
});

router.post('/auth/logout', async (req, res) => {
  await endSession(req);
  res.json({ ok: true });
});

/* ---------------- signed-in driver ---------------- */

const auth = [appAuth('driver'), async (req, _res, next) => {
  const u = await getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.actorId);
  if (!u || u.deleted_at) return next(new AppError(401, 'Your session has expired. Please log in again.', 'SESSION_EXPIRED'));
  if (u.blocked) return next(new AppError(403, 'This account is blocked. Contact SaarthiMitra support.', 'ACCOUNT_BLOCKED'));
  req.user = u;
  next();
}];

async function loadData(db, userId) {
  const row = await db.prepare('SELECT data FROM driver_profiles WHERE user_id = ?').get(userId);
  if (row) return JSON.parse(row.data);
  const data = defaultProfile();
  await db.prepare('INSERT INTO driver_profiles (user_id, data) VALUES (?,?)').run(userId, JSON.stringify(data));
  return data;
}
const saveData = async (db, userId, data) => await db.prepare('UPDATE driver_profiles SET data = ? WHERE user_id = ?').run(JSON.stringify(data), userId);
const filePath = (id) => (id ? `/api/v1/files/${id}` : null);

async function profileOf(db, userId) {
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  const d = await loadData(db, userId);
  return {
    id: String(u.id), countryCode: '+91', phone: phoneDigits(u.phone), memberSince: u.registered_at, fullName: u.name, email: u.email ?? null,
    address: d.address, city: u.city ?? null, state: d.state, emergencyContact: d.emergencyContact, preferredLanguage: d.preferredLanguage,
    photoUrl: filePath(d.photoFileId), licence: d.licence, kyc: d.kyc,
    documents: d.documents.map((x) => ({ id: x.id, docType: x.docType, status: x.status, remarks: null, url: filePath(x.id), createdAt: x.createdAt })),
    locationSharingConsent: d.locationSharingConsent, notificationPrefs: d.notificationPrefs,
    truckCount: (await db.prepare('SELECT COUNT(*) AS n FROM driver_trucks WHERE user_id = ?').get(userId)).n,
  };
}

router.get('/drivers/me', auth, async (req, res) => res.json(await profileOf(getDb(), req.user.id)));

/** True for an existing calendar day written YYYY-MM-DD (2026-99-99 and 2026-02-30 are not). */
const realDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

router.put('/drivers/me', auth, async (req, res) => {
  const b = req.body ?? {};
  const l = b.licence ?? {};
  if (b.fullName !== undefined && str(b.fullName).length < 2) throw invalid('Enter your full name');
  if (str(b.email) && !isEmail(str(b.email))) throw invalid('Enter a valid email or leave it empty');
  if (str(b.emergencyContact) && !/^\+?\d{10,14}$/.test(str(b.emergencyContact))) throw invalid('Enter a valid emergency contact number');
  if (str(l.number) && !/^[A-Z0-9 -]{8,20}$/.test(str(l.number).toUpperCase())) throw invalid('Enter a valid driving licence number');
  if (str(l.expiryDate) && !realDate(str(l.expiryDate))) throw invalid('Enter a real expiry date (YYYY-MM-DD)');

  const out = await tx(async (db) => {
    const id = req.user.id;
    const d = await loadData(db, id);
    const pick = (v, cur, max) => (v === undefined ? cur : optStr(v, max));
    // The email is what the driver logs in with, so a verified one cannot be swapped for an unproven one.
    const newEmail = b.email === undefined ? null : normalizeEmail(b.email);
    if (newEmail !== null && newEmail !== normalizeEmail(req.user.email)) {
      if (req.user.email_verified_at) throw invalid('This email is used to log in and cannot be changed here. Contact SaarthiMitra support.');
      if (newEmail && (await accountsByEmail(db, newEmail)).some((u) => u.id !== id)) throw invalid('This email is already used by another account.');
    }
    await db.prepare('UPDATE users SET name = ?, email = ?, city = ? WHERE id = ?').run(
      b.fullName !== undefined ? str(b.fullName).slice(0, 100) : req.user.name,
      pick(b.email, req.user.email, 160), pick(b.city, req.user.city, 80), id);
    d.address = pick(b.address, d.address);
    d.state = pick(b.state, d.state, 80);
    d.emergencyContact = pick(b.emergencyContact, d.emergencyContact, 16);
    if (LANGS.includes(b.preferredLanguage)) d.preferredLanguage = b.preferredLanguage;
    if (b.licence) {
      const before = JSON.stringify(d.licence);
      d.licence = {
        number: l.number === undefined ? d.licence.number : (optStr(l.number, 20)?.toUpperCase() ?? null),
        type: pick(l.type, d.licence.type, 40), issuingState: pick(l.issuingState, d.licence.issuingState, 80),
        expiryDate: pick(l.expiryDate, d.licence.expiryDate, 10),
      };
      if (JSON.stringify(d.licence) !== before && d.kyc.status !== 'NOT_SUBMITTED') {
        d.kyc = { status: 'RESUBMISSION_REQUIRED', remarks: 'Licence details changed – please submit again.' };
      }
    }
    if (typeof b.locationSharingConsent === 'boolean') d.locationSharingConsent = b.locationSharingConsent;
    if (b.notificationPrefs && typeof b.notificationPrefs === 'object') {
      for (const k of ['service', 'announcements']) if (typeof b.notificationPrefs[k] === 'boolean') d.notificationPrefs[k] = b.notificationPrefs[k];
    }
    await saveData(db, id, d);
    return profileOf(db, id);
  });
  res.json(out);
});

/* ---------------- delete account ---------------- */
// Three steps, all on the signed-in driver's own account (the id comes from the session, never the request):
//   1. POST /drivers/me/deletion/otp      fresh code to the verified email, else the number (also reports anything blocking deletion)
//   2. POST /drivers/me/deletion/verify   checks that OTP
//   3. POST /drivers/me/deletion/confirm  { confirm: true } deletes (anonymises) the account and ends every session

router.post('/drivers/me/deletion/otp', auth, async (req, res) => {
  throttle(req, 10);
  const blocker = await deletionBlocker(getDb(), req.user.id);
  if (blocker) throw new AppError(409, blocker.message, blocker.code);
  res.json(req.user.email_verified_at
    ? await createEmailCode(normalizeEmail(req.user.email), DELETE_PURPOSE)
    : await createOtp('driver', phoneDigits(req.user.phone), DELETE_PURPOSE));
});

router.post('/drivers/me/deletion/verify', auth, async (req, res) => {
  throttle(req, 30);
  const phone = phoneDigits(req.user.phone);
  if (!/^\d{6}$/.test(str(req.body?.otp))) throw invalid('OTP must be 6 digits');
  if (req.user.email_verified_at) {
    await verifyEmailCode(normalizeEmail(req.user.email), DELETE_PURPOSE, req.body.otp);
    return res.json({ verified: true, validForSeconds: 600 });
  }
  const pending = await getDb().prepare("SELECT purpose FROM app_otps WHERE actor_type = 'driver' AND phone = ?").get(phone);
  if (pending?.purpose !== DELETE_PURPOSE) throw new AppError(400, 'Please request a new OTP.', 'OTP_MISSING');
  await verifyOtp('driver', phone, req.body.otp);
  res.json({ verified: true, validForSeconds: 600 });
});

router.post('/drivers/me/deletion/confirm', auth, async (req, res) => {
  throttle(req, 10);
  if (req.body?.confirm !== true) throw invalid('Please confirm that you want to delete your account.');
  const out = await deleteDriverAccount(req.user.id, phoneDigits(req.user.phone));
  res.json({ status: 'DELETED', processed: true, alreadyDeleted: !!out.already });
});

/** Stores one uploaded image as a private file of this driver and returns its id. */
async function savePrivateImage(db, userId, file, opts) {
  if (!file) throw new AppError(400, 'Please choose a file', 'FILE_REQUIRED');
  const type = sniffType(file.buffer, opts);
  if (!type) throw invalid('Please upload a JPG or PNG photo.');
  const id = randomToken(24);
  await db.prepare('INSERT INTO app_files (id, actor_type, actor_id, file_path, mime_type, created_at) VALUES (?,?,?,?,?,?)')
    .run(id, 'driver', userId, await storeFile(`drivers/${userId}`, file.buffer, type), type.mime, nowIso());
  return id;
}

router.post('/drivers/photo', auth, upload.single('file'), async (req, res) => {
  const out = await tx(async (db) => {
    const d = await loadData(db, req.user.id);
    d.photoFileId = await savePrivateImage(db, req.user.id, req.file);
    await saveData(db, req.user.id, d);
    return profileOf(db, req.user.id);
  });
  res.json(out);
});

router.post('/drivers/documents', auth, upload.single('file'), async (req, res) => {
  const docType = req.body?.docType;
  if (docType !== 'LICENCE_FRONT' && docType !== 'LICENCE_BACK') throw invalid('Invalid document type');
  const out = await tx(async (db) => {
    const d = await loadData(db, req.user.id);
    const id = await savePrivateImage(db, req.user.id, req.file, { allowPdf: true });
    d.documents = [{ id, docType, status: 'UPLOADED', createdAt: nowIso() }, ...d.documents.filter((x) => x.docType !== docType)];
    // A new licence photo after submitting means the earlier review no longer covers it.
    if (d.kyc.status !== 'NOT_SUBMITTED' && d.kyc.status !== 'RESUBMISSION_REQUIRED') {
      d.kyc = { status: 'RESUBMISSION_REQUIRED', remarks: 'Licence photo changed – please submit again.' };
    }
    await saveData(db, req.user.id, d);
    return profileOf(db, req.user.id);
  });
  res.json(out);
});

router.post('/drivers/kyc/submit', auth, async (req, res) => {
  const out = await tx(async (db) => {
    const d = await loadData(db, req.user.id);
    if (!d.licence.number || !d.licence.type || !d.licence.expiryDate) throw new AppError(400, 'Please add your licence number, type and expiry date first.', 'INCOMPLETE');
    if (!d.documents.some((x) => x.docType === 'LICENCE_FRONT')) throw new AppError(400, 'Please upload the front photo of your licence first.', 'INCOMPLETE');
    if (d.kyc.status === 'PENDING_VERIFICATION') return profileOf(db, req.user.id); // already waiting: keep its place in the queue
    // Staff review it in the admin console (Driver Verification); nothing is approved automatically.
    d.kyc = { status: 'PENDING_VERIFICATION', remarks: 'Received by SaarthiMitra. Our team will review your licence.', submittedAt: nowIso() };
    await saveData(db, req.user.id, d);
    return profileOf(db, req.user.id);
  });
  res.json(out);
});

// A driver's own uploaded file. Only the owner can open it.
router.get('/files/:id', auth, async (req, res) => {
  const f = await getDb().prepare("SELECT * FROM app_files WHERE id = ? AND actor_type = 'driver' AND actor_id = ?").get(req.params.id, req.user.id);
  if (!f || !(await sendStoredFile(res, f.file_path, f.mime_type))) throw notFoundApp('File');
});

// Request photos. Opened only with the signed, expiring link that the request responses carry (the apps load photos as
// plain image URLs, so no token header is possible). The link is made only for the driver who raised the request and for
// the assigned mechanic or an in-range mechanic looking at the open request.
router.get('/media/:id', async (req, res) => {
  const id = str(req.params.id).slice(0, 80);
  if (!linkValid(MEDIA_SCOPE, id, req.query.e, req.query.s)) throw new AppError(403, 'This photo link has expired. Open the request again.', 'LINK_EXPIRED');
  const f = await getDb().prepare('SELECT * FROM request_media WHERE id = ?').get(id);
  if (!f || !(await sendStoredFile(res, f.file_path, f.mime_type))) throw notFoundApp('Photo');
});

/* ---------------- trucks ---------------- */

const REG_RE = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2})$/;
const normReg = (s) => str(s).toUpperCase().replace(/[\s-]/g, '');
const badReg = () => invalid('Enter a valid registration number, e.g. MH12AB1234');

function asTyre(v) {
  if (!v || typeof v !== 'object' || !str(v.tyreSize)) return null;
  return {
    tyreSize: str(v.tyreSize).slice(0, 40), tyreType: optStr(v.tyreType, 40), tubeType: optStr(v.tubeType, 40),
    tyreCount: Number.isInteger(v.tyreCount) && v.tyreCount > 0 && v.tyreCount <= 40 ? v.tyreCount : null,
    specifications: optStr(v.specifications), spareAvailable: !!v.spareAvailable,
  };
}
function asDimensions(v) {
  if (v == null || typeof v !== 'object') return null;
  const within = (x, max) => { const n = num(x); if (n != null && (n <= 0 || n > max)) throw invalid('Check the truck size and weight values.'); return n; };
  return {
    heightM: within(v.heightM, 6), widthM: within(v.widthM, 4), lengthM: within(v.lengthM, 30), grossWeightT: within(v.grossWeightT, 80),
    weightPerAxleT: within(v.weightPerAxleT, 20), trailerCount: Number.isInteger(v.trailerCount) && v.trailerCount >= 0 && v.trailerCount <= 3 ? v.trailerCount : 0,
  };
}

const truckRows = async (db, userId) => await db.prepare('SELECT * FROM driver_trucks WHERE user_id = ? ORDER BY created_at').all(userId);
function truckOf(row) {
  const d = JSON.parse(row.data);
  return {
    id: row.id, registrationNumber: row.reg_number, model: d.model, manufacturer: d.manufacturer, truckType: d.truckType, axles: d.axles,
    fuelType: d.fuelType, photoUrl: filePath(d.photoFileId), rcUrl: filePath(d.rcFileId), verificationStatus: d.verificationStatus,
    verificationRemarks: d.verificationRemarks ?? null,
    isPrimary: !!row.is_primary, tyre: d.tyre, dimensions: d.dimensions, createdAt: row.created_at,
  };
}
async function loadTruck(db, userId, id) {
  const row = await db.prepare('SELECT * FROM driver_trucks WHERE id = ? AND user_id = ?').get(id, userId);
  if (!row) throw notFoundApp('Truck');
  return row;
}
/** The console's customer record shows the primary truck. */
async function syncVehicle(db, userId) {
  const row = await db.prepare('SELECT * FROM driver_trucks WHERE user_id = ? ORDER BY is_primary DESC, created_at LIMIT 1').get(userId);
  const d = row ? JSON.parse(row.data) : null;
  await db.prepare('UPDATE users SET vehicle_type = ?, vehicle_number = ?, vehicle_model = ? WHERE id = ?').run(
    row ? 'Truck' : null, row?.reg_number ?? null, d ? [d.manufacturer, d.model].filter(Boolean).join(' ') || null : null, userId);
}

router.get('/trucks', auth, async (req, res) => res.json((await truckRows(getDb(), req.user.id)).map(truckOf)));
router.get('/trucks/:id', auth, async (req, res) => res.json(truckOf(await loadTruck(getDb(), req.user.id, req.params.id))));

router.post('/trucks', auth, async (req, res) => {
  const b = req.body ?? {};
  const reg = normReg(b.registrationNumber);
  if (!REG_RE.test(reg)) throw badReg();
  const out = await tx(async (db) => {
    const userId = req.user.id;
    const existing = await truckRows(db, userId);
    if (existing.some((t) => t.reg_number === reg)) throw new AppError(409, 'This truck is already added.', 'DUPLICATE_TRUCK');
    if (existing.length >= 50) throw invalid('Too many trucks on this account.');
    const isPrimary = existing.length === 0 || !!b.isPrimary;
    if (isPrimary) await db.prepare('UPDATE driver_trucks SET is_primary = 0 WHERE user_id = ?').run(userId);
    const id = `trk_${randomToken(9)}`;
    const data = {
      model: optStr(b.model, 80), manufacturer: optStr(b.manufacturer, 80), truckType: optStr(b.truckType, 40), axles: num(b.axles),
      fuelType: optStr(b.fuelType, 40), photoFileId: null, rcFileId: null, verificationStatus: 'NOT_SUBMITTED', tyre: asTyre(b.tyre), dimensions: asDimensions(b.dimensions),
    };
    await db.prepare('INSERT INTO driver_trucks (id, user_id, reg_number, is_primary, data, created_at) VALUES (?,?,?,?,?,?)')
      .run(id, userId, reg, isPrimary ? 1 : 0, JSON.stringify(data), nowIso());
    await syncVehicle(db, userId);
    return truckOf(await loadTruck(db, userId, id));
  });
  res.json(out);
});

router.put('/trucks/:id', auth, async (req, res) => {
  const b = req.body ?? {};
  const out = await tx(async (db) => {
    const userId = req.user.id;
    const row = await loadTruck(db, userId, req.params.id);
    const d = JSON.parse(row.data);
    let reg = row.reg_number;
    if (b.registrationNumber !== undefined) {
      reg = normReg(b.registrationNumber);
      if (!REG_RE.test(reg)) throw badReg();
      if (await db.prepare('SELECT 1 FROM driver_trucks WHERE user_id = ? AND reg_number = ? AND id <> ?').get(userId, reg, row.id)) {
        throw new AppError(409, 'Another truck has this registration number.', 'DUPLICATE_TRUCK');
      }
    }
    // A verified or rejected truck whose registration number changes goes back for review.
    if (reg !== row.reg_number && ['VERIFIED', 'REJECTED'].includes(d.verificationStatus)) {
      d.verificationStatus = d.rcFileId ? 'PENDING_VERIFICATION' : 'NOT_SUBMITTED';
      d.verificationRemarks = null;
    }
    if (b.model !== undefined) d.model = optStr(b.model, 80);
    if (b.manufacturer !== undefined) d.manufacturer = optStr(b.manufacturer, 80);
    if (b.truckType !== undefined) d.truckType = optStr(b.truckType, 40);
    if (b.fuelType !== undefined) d.fuelType = optStr(b.fuelType, 40);
    if (b.axles !== undefined) d.axles = num(b.axles);
    if (b.tyre !== undefined) d.tyre = asTyre(b.tyre);
    if (b.dimensions !== undefined) d.dimensions = asDimensions(b.dimensions);
    if (b.isPrimary === true) await db.prepare('UPDATE driver_trucks SET is_primary = 0 WHERE user_id = ?').run(userId);
    await db.prepare('UPDATE driver_trucks SET reg_number = ?, data = ?, is_primary = ? WHERE id = ?')
      .run(reg, JSON.stringify(d), b.isPrimary === true ? 1 : row.is_primary, row.id);
    await syncVehicle(db, userId);
    return truckOf(await loadTruck(db, userId, row.id));
  });
  res.json(out);
});

router.post('/trucks/:id/documents', auth, upload.single('file'), async (req, res) => {
  const docType = req.body?.docType;
  if (docType !== 'TRUCK_PHOTO' && docType !== 'RC') throw invalid('Invalid document type');
  const out = await tx(async (db) => {
    const row = await loadTruck(db, req.user.id, req.params.id);
    const d = JSON.parse(row.data);
    const id = await savePrivateImage(db, req.user.id, req.file, { allowPdf: docType === 'RC' });
    if (docType === 'TRUCK_PHOTO') d.photoFileId = id;
    else { d.rcFileId = id; d.verificationStatus = 'PENDING_VERIFICATION'; d.verificationRemarks = null; }
    await db.prepare('UPDATE driver_trucks SET data = ? WHERE id = ?').run(JSON.stringify(d), row.id);
    return truckOf(await loadTruck(db, req.user.id, row.id));
  });
  res.json(out);
});

/* ---------------- requests ---------------- */

// Console status -> what the driver app shows.
const DRIVER_STATUS = {
  pending: ['SEARCHING_FOR_MECHANIC', 'Sent to nearby mechanics – waiting for one to accept'],
  accepted: ['SEARCHING_FOR_MECHANIC', 'Received by SaarthiMitra – finding a mechanic'],
  mechanic_assigned: ['MECHANIC_ACCEPTED', 'A mechanic has taken your request'],
  on_the_way: ['MECHANIC_ON_THE_WAY', 'The mechanic is on the way'],
  arrived: ['MECHANIC_ARRIVED', 'The mechanic has arrived'],
  in_progress: ['SERVICE_IN_PROGRESS', 'Repair in progress'],
  completed: ['SERVICE_COMPLETED', 'Service completed'],
  cancelled: ['CANCELLED', 'Request cancelled'],
};
const EVENT_LABEL = {
  pending: ['REQUESTED', 'Request received by SaarthiMitra'],
  accepted: ['SEARCHING_FOR_MECHANIC', 'SaarthiMitra is finding a mechanic'],
  mechanic_assigned: ['MECHANIC_ACCEPTED', 'Mechanic assigned'],
  on_the_way: ['MECHANIC_ON_THE_WAY', 'Mechanic is on the way'],
  arrived: ['MECHANIC_ARRIVED', 'Mechanic arrived'],
  in_progress: ['SERVICE_IN_PROGRESS', 'Repair in progress'],
  completed: ['SERVICE_COMPLETED', 'Service completed'],
  cancelled: ['CANCELLED', 'Request cancelled'],
};
// Tyre requests. No tyre shops are on SaarthiMitra yet, so nothing is sent to a shop: the request goes to
// the SaarthiMitra team, who can assign a mechanic from the console. The statuses are the ones the app's
// tyre screen knows, and never claim that a shop was notified.
const TYRE_STATUS = {
  pending: ['REQUESTED', 'Sent to nearby mechanics – waiting for one to accept'],
  accepted: ['REQUESTED', 'Received by SaarthiMitra – the team is arranging help'],
  mechanic_assigned: ['FITTING_ASSIGNED', 'A mechanic has been assigned'],
  on_the_way: ['FITTING_ASSIGNED', 'The mechanic is on the way'],
  arrived: ['FITTING_ASSIGNED', 'The mechanic has arrived'],
  in_progress: ['SERVICE_IN_PROGRESS', 'Work in progress'],
  completed: ['SERVICE_COMPLETED', 'Service completed'],
  cancelled: ['CANCELLED', 'Request cancelled'],
};
const TYRE_EVENT = { ...EVENT_LABEL, accepted: ['REQUESTED', 'SaarthiMitra is arranging help'], mechanic_assigned: ['FITTING_ASSIGNED', 'Mechanic assigned'],
  on_the_way: ['FITTING_ASSIGNED', 'Mechanic is on the way'], arrived: ['FITTING_ASSIGNED', 'Mechanic arrived'] };
const TYRE_POSITIONS = {
  FRONT_LEFT: 'Front left', FRONT_RIGHT: 'Front right', REAR_LEFT_OUTER: 'Rear left (outer)', REAR_LEFT_INNER: 'Rear left (inner)',
  REAR_RIGHT_OUTER: 'Rear right (outer)', REAR_RIGHT_INNER: 'Rear right (inner)', TRAILER: 'Trailer axle', OTHER: 'Other',
};
// The driver may cancel until the mechanic is close: see CANCEL_LOCK_KM. Arrival always ends it.
const CANCELLABLE = ['pending', 'accepted', 'mechanic_assigned', 'on_the_way'];
const cancelLocked = (r, app) => !!app?.cancel_locked_at || ['arrived', 'in_progress'].includes(r.status);
/**
 * "The mechanic did not come": the driver may cancel an accepted request (even one that is locked, or marked
 * arrived without the phone ever being near) when NO_SHOW_MINUTES have passed since the mechanic accepted, and the
 * mechanic has neither a proximity-checked arrival nor a fresh position within 2 km of the breakdown.
 */
function isNoShow(r, app, events, mechanic) {
  if (!r.mechanic_id || !['mechanic_assigned', 'on_the_way', 'arrived'].includes(r.status)) return false;
  const timeline = app?.timeline ? JSON.parse(app.timeline) : [];
  if (timeline.some((t) => t.status === 'arrived' && t.verified)) return false;
  const live = mechanic ? livePosition(mechanic) : null;
  if (live?.fresh && r.lat != null && distanceKm(live.lat, live.lng, r.lat, r.lng) <= 2) return false;
  const accepted = [...events].reverse().find((e) => e.status === 'mechanic_assigned')?.created_at ?? r.updated_at;
  return Date.now() - Date.parse(accepted) >= NO_SHOW_MINUTES * 60000;
}
const ACTOR = { customer: 'DRIVER', mechanic: 'PROVIDER', staff: 'SYSTEM', system: 'SYSTEM' };

async function providerOf(db, m, showPhone = true) {
  const rating = await db.prepare('SELECT ROUND(AVG(rating), 1) AS avg, COUNT(*) AS n FROM reviews WHERE mechanic_id = ? AND flagged = 0').get(m.id);
  const skills = (await db.prepare(`SELECT c.name FROM mechanic_categories mc JOIN service_categories c ON c.id = mc.category_id
                             WHERE mc.mechanic_id = ? ORDER BY c.sort_order`).all(m.id)).map((c) => c.name);
  return {
    id: String(m.id), type: 'MECHANIC', name: m.business_name ? `${m.name} (${m.business_name})` : m.name, phone: showPhone ? phoneDigits(m.phone) : '',
    address: [m.area, m.city].filter(Boolean).join(', ') || null, skills, specialization: null, experienceYears: m.experience_years ?? null,
    serviceArea: m.area ?? null, brands: [], tyreSizes: [], verificationStatus: 'VERIFIED', isAvailable: m.availability === 'online',
    ratingAvg: rating.avg ?? null, ratingCount: rating.n, isSample: false, source: 'SAARTHIMITRA',
  };
}

async function requestOf(db, r) {
  const app = await db.prepare('SELECT * FROM request_app WHERE request_id = ?').get(r.id);
  const isTyre = app?.type === 'TYRE';
  const [status, shownLabel] = (isTyre ? TYRE_STATUS : DRIVER_STATUS)[r.status];
  // "Sent to nearby mechanics" only when at least one was told about it.
  const statusLabel = r.status === 'pending' && !app?.mechanics_notified
    ? 'No mechanic is available nearby right now. SaarthiMitra staff can see your request and will try to arrange help.' : shownLabel;
  const tyre = isTyre && app.tyre ? JSON.parse(app.tyre) : null;
  const loc = app?.location ? JSON.parse(app.location) : {};
  const events = await db.prepare('SELECT status, note, actor_type, created_at FROM request_events WHERE request_id = ? ORDER BY created_at, id').all(r.id);
  let assignment = null;
  const assigned = r.mechanic_id ? await db.prepare('SELECT * FROM mechanics WHERE id = ?').get(r.mechanic_id) : null;
  if (r.mechanic_id && r.status !== 'cancelled') {
    const m = assigned;
    const live = livePosition(m);
    assignment = {
      id: `${r.id}-${m.id}`, status: 'ACCEPTED', distanceKm: bestDistance(m, r.lat, r.lng).km, etaMinutes: null,
      sharedLocation: live?.fresh ? { lat: live.lat, lng: live.lng, at: live.updatedAt } : null, provider: await providerOf(db, m, contactOpen(r)),
    };
  }
  const completion = app?.completion ? JSON.parse(app.completion) : null;
  const review = await db.prepare('SELECT rating, comment FROM reviews WHERE request_id = ?').get(r.id);
  // A successful payment, or else the latest refunded one (so a refund shows as refunded, not as "never paid").
  const paid = await db.prepare("SELECT id, status, amount_paise, method, received_at FROM transactions WHERE request_id = ? AND status IN ('success','refunded') ORDER BY (status = 'success') DESC, received_at DESC LIMIT 1").get(r.id);
  return {
    id: r.id, publicId: r.id, type: app?.type ?? 'BREAKDOWN', status, statusLabel,
    isTerminal: r.status === 'completed' || r.status === 'cancelled', canCancel: CANCELLABLE.includes(r.status) && !cancelLocked(r, app),
    cancelLocked: cancelLocked(r, app), canRetrySearch: false, canCancelNoShow: isNoShow(r, app, events, assigned),
    expired: r.status === 'cancelled' && r.cancel_reason === EXPIRED_REASON, mechanicsNotified: app?.mechanics_notified ?? 0,
    description: r.description ?? null, submittedVia: 'APP', createdAt: r.created_at, updatedAt: r.updated_at, completedAt: r.completed_at ?? null,
    driverConfirmedAt: app?.driver_confirmed_at ?? null, cancelReason: r.cancel_reason ?? null,
    location: r.lat == null ? null : { lat: r.lat, lng: r.lng, address: r.address ?? null, city: r.city ?? null, state: loc.state ?? null, source: loc.source ?? 'GPS' },
    truck: app?.truck ? JSON.parse(app.truck) : null,
    breakdown: isTyre ? null : { category: app?.category ?? 'OTHER' },
    // Once a mechanic is assigned the app's tyre timeline needs its "fitting" step, whatever the driver first chose.
    tyre: tyre ? { ...tyre, needsFitting: tyre.needsFitting || !!assignment, selectedResponseId: null } : null,
    assignment, shopResponses: [],
    history: events.map((e) => {
      const [s, label] = (isTyre ? TYRE_EVENT : EVENT_LABEL)[e.status] ?? [e.status, e.status];
      // Staff notes are internal and are not shown to the driver.
      return { status: s, label, note: e.actor_type === 'staff' ? null : (e.note ?? null), actorType: ACTOR[e.actor_type] ?? 'SYSTEM', at: e.created_at };
    }),
    media: (await db.prepare("SELECT id, mime_type, description FROM request_media WHERE request_id = ? AND kind = 'request' ORDER BY created_at").all(r.id))
      .map((m) => ({ id: m.id, mimeType: m.mime_type, description: m.description ?? null, url: mediaPath(m.id) })),
    cost: completion ? { amount: completion.amount, currency: 'INR' } : null,
    // No online payment exists: the driver pays the mechanic directly, and staff may record that payment in the console.
    paymentStatus: r.status !== 'completed' || !completion ? 'NOT_APPLICABLE' : paid ? (paid.status === 'refunded' ? 'REFUNDED' : 'PAID') : 'Pay the mechanic directly',
    payment: paid
      ? { mode: paid.method.toUpperCase(), status: paid.status === 'refunded' ? 'REFUNDED' : 'PAID', amount: paid.amount_paise / 100, transactionRef: paid.id, at: paid.received_at, isDemo: false }
      : null,
    rating: review?.rating ?? null, feedback: review?.comment ?? null,
  };
}

async function loadRequest(db, userId, id) {
  const r = await db.prepare('SELECT * FROM requests WHERE id = ? AND user_id = ?').get(id, userId);
  if (!r) throw notFoundApp('Request');
  return r;
}

function locationOf(v) {
  const lat = num(v?.lat);
  const lng = num(v?.lng);
  if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw invalid('Your location is needed to send the request.');
  // 0,0 is in the sea off Africa: it is what a phone reports when it has no position yet.
  if (lat === 0 && lng === 0) throw invalid('Your location could not be read yet. Wait a moment for GPS, then try again.');
  return {
    lat, lng, address: optStr(v.address), city: optStr(v.city, 80),
    extra: { state: optStr(v.state, 80), source: v.source === 'MANUAL' ? 'MANUAL' : 'GPS', accuracy: num(v.accuracy) },
  };
}

/**
 * Stores a request raised from the driver app. The app retries unsent requests, so the same
 * clientRequestId always returns the same request. A driver has at most one open request of each type.
 */
async function createRequest(req, res, { type, category, categoryId, priority, description, tyre, received, notice }) {
  const b = req.body ?? {};
  const clientRequestId = str(b.clientRequestId);
  if (clientRequestId.length < 8 || clientRequestId.length > 80) throw invalid('Request reference is missing.');
  const loc = locationOf(b.location);

  const out = await retryOnIdClash(() => tx(async (db) => {
    const u = req.user;
    // One request per driver at a time: a second tap, or the app's own retry, waits here and then finds the first one.
    if (!await db.prepare('SELECT id FROM users WHERE id = ? FOR UPDATE').get(u.id)) throw new AppError(401, 'Your session has expired. Please log in again.', 'SESSION_EXPIRED');
    const dup = await db.prepare('SELECT request_id FROM request_app WHERE user_id = ? AND client_request_id = ?').get(u.id, clientRequestId);
    if (dup) return requestOf(db, await loadRequest(db, u.id, dup.request_id));
    if (u.status !== 'active') throw new AppError(403, 'This account is inactive. Contact SaarthiMitra support.', 'ACCOUNT_INACTIVE');
    const open = await db.prepare(`SELECT r.id FROM requests r JOIN request_app a ON a.request_id = r.id
                             WHERE r.user_id = ? AND a.type = ? AND r.status IN ${ACTIVE_STATUSES}`).get(u.id, type);
    if (open) {
      throw new AppError(409, `You already have an active ${type === 'TYRE' ? 'tyre request' : 'SOS'} (${open.id}). Open it from My Services.`, 'ACTIVE_REQUEST_EXISTS', { requestId: open.id });
    }

    const truckRow = b.truckId ? await db.prepare('SELECT * FROM driver_trucks WHERE id = ? AND user_id = ?').get(str(b.truckId), u.id) : null;
    const truck = truckRow ? truckOf(truckRow) : null;
    const id = await nextNumberedId(db, 'requests');
    const now = nowIso();
    await db.prepare(`INSERT INTO requests (id, user_id, category_id, vehicle_type, vehicle_number, vehicle_model, description,
                  address, city, lat, lng, status, priority, created_at, updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending',?,?,?)`)
      .run(id, u.id, categoryId, truck ? 'Truck' : null, truck?.registrationNumber ?? null,
        truck ? [truck.manufacturer, truck.model].filter(Boolean).join(' ') || null : null, description,
        loc.address ?? `Location shared (${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)})`, loc.city ?? null, loc.lat, loc.lng, priority, now, now);
    await db.prepare('INSERT INTO request_app (request_id, user_id, client_request_id, type, category, tyre, truck, location) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, u.id, clientRequestId, type, category, tyre ? JSON.stringify(tyre) : null,
        truck ? JSON.stringify({ id: truck.id, registrationNumber: truck.registrationNumber, model: truck.model, manufacturer: truck.manufacturer, truckType: truck.truckType }) : null,
        JSON.stringify(loc.extra));
    await addRequestEvent(db, id, 'pending', received, 'customer', u.id);
    await notifyApp(db, 'driver', u.id, 'REQUEST', notice[0], notice[1].replace('{id}', id), id);
    track('driver_app', u.id, 'service_request_created', { request_type: type, category, priority });
    // Tyre requests are offered to nearby mechanics just like breakdown SOS; staff can still assign one.
    const notified = await pushNewRequestToMechanics(db, { id, lat: loc.lat, lng: loc.lng, city: loc.city, problem: category }, type === 'TYRE' ? 'Tyre burst / replacement' : BREAKDOWN_CATEGORIES[category]?.label ?? 'Breakdown');
    await db.prepare('UPDATE request_app SET mechanics_notified = ? WHERE request_id = ?').run(notified, id);
    return requestOf(db, await loadRequest(db, u.id, id));
  }));
  res.json(out);
}

router.post('/requests/breakdown', auth, async (req, res) => {
  // Own keys only: a name like "constructor" must not match something every object has.
  const category = Object.hasOwn(BREAKDOWN_CATEGORIES, req.body?.category ?? '') ? BREAKDOWN_CATEGORIES[req.body.category] : null;
  if (!category) throw invalid('Choose the type of problem');
  await createRequest(req, res, {
    type: 'BREAKDOWN', category: req.body.category, categoryId: category.categoryId, priority: req.body.category === 'ACCIDENT' ? 'emergency' : 'high',
    description: optStr(req.body.description, 1000), received: 'SOS raised from the driver app',
    notice: ['SOS received', 'Your request {id} was received and sent to available mechanics nearby.'],
  });
});

router.post('/requests/tyre', auth, async (req, res) => {
  const b = req.body ?? {};
  const tyreSize = str(b.tyreSize).slice(0, 40);
  if (tyreSize.length < 3) throw invalid('Enter the tyre size (written on the tyre side)');
  const count = (v, name) => { if (!Number.isInteger(v) || v < 0 || v > 40) throw invalid(`${name} is not valid.`); return v; };
  const quantityRequired = count(b.quantityRequired, 'Number of tyres');
  if (quantityRequired < 1) throw invalid('At least 1 tyre');
  const shop = b.preferredShop && typeof b.preferredShop === 'object'
    ? { name: str(b.preferredShop.name).slice(0, 120), phone: optStr(b.preferredShop.phone, 20), address: optStr(b.preferredShop.address) } : null;
  const tyre = {
    tyreSize, brandPreference: optStr(b.brandPreference, 80), tyreType: optStr(b.tyreType, 40), tubeType: optStr(b.tubeType, 40),
    quantityRequired, damagedCount: count(b.damagedCount ?? 0, 'Number of damaged tyres'),
    positions: (Array.isArray(b.positions) ? b.positions : []).filter((p) => TYRE_POSITIONS[p]), otherSpecs: optStr(b.otherSpecs), needsFitting: !!b.needsFitting,
  };
  // What staff read in the console: the whole request in one paragraph.
  const lines = [
    `Tyre request: ${tyre.quantityRequired} x ${tyre.tyreSize}${[tyre.tyreType, tyre.tubeType].filter(Boolean).length ? ` (${[tyre.tyreType, tyre.tubeType].filter(Boolean).join(', ').toLowerCase()})` : ''}; ${tyre.damagedCount} damaged.`,
    tyre.positions.length ? `Position: ${tyre.positions.map((p) => TYRE_POSITIONS[p]).join(', ')}.` : null,
    tyre.brandPreference ? `Brand preference: ${tyre.brandPreference}.` : null,
    tyre.otherSpecs ? `Other details: ${tyre.otherSpecs}.` : null,
    tyre.needsFitting ? 'Needs a mechanic to fit the tyre.' : 'Tyre only, no fitting help needed.',
    shop?.name ? `Shop the driver prefers (not contacted): ${shop.name}${shop.phone ? `, ${shop.phone}` : ''}${shop.address ? `, ${shop.address}` : ''}.` : null,
    optStr(b.description, 1000) ? `Driver's note: ${optStr(b.description, 1000)}` : null,
  ];
  await createRequest(req, res, {
    type: 'TYRE', category: 'TYRE', categoryId: 'flat_tyre', priority: 'high', description: lines.filter(Boolean).join(' '), tyre,
    received: 'Tyre request raised from the driver app',
    notice: ['Tyre request received', 'Your tyre request {id} was received and sent to available mechanics nearby. Tyre shops are not connected yet.'],
  });
});

/** Where a "near me" search is centred and how far it reaches. */
function searchArea(req, what) {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw invalid(`Your location is needed to find ${what} near you.`);
  return { center: { lat, lng }, radiusKm: Math.min(Math.max(Number(req.query.radiusKm) || SERVICE_RADIUS_KM, 1), MAX_SERVICE_RADIUS_KM) };
}

// Garages SaarthiMitra surveyed (lib/garages.js).
router.get('/garages/nearby', auth, async (req, res) => {
  const { center, radiusKm } = searchArea(req, 'garages');
  const items = await garagesNear(getDb(), center, radiusKm);
  res.json({
    radiusKm,
    items: items.map((g) => ({
      id: g.registered ? `sm-mech-${g.id}` : `sm-garage-${g.id}`, name: g.name, phone: g.registered ? phoneDigits(g.phone) : g.phone, address: g.address, city: g.city, repairs: g.repairs,
      location: g.lat == null ? null : { lat: Number(g.lat), lng: Number(g.lng) }, distanceKm: g.distanceKm == null ? null : Math.round(g.distanceKm * 10) / 10,
      comesTo: g.comesTo, mechanicName: g.comesTo || g.registered ? g.owner_name : null, // who the driver will be talking to
      // Registered in the mechanic app and approved by SaarthiMitra; `available` is their Available switch.
      ...(g.registered ? { registered: true, available: g.available } : {}),
    })),
  });
});

// Dhabas and other food places (lib/foodPlaces.js).
router.get('/food-places/nearby', auth, async (req, res) => {
  const { center, radiusKm } = searchArea(req, 'food places');
  const { items, truncated } = await foodNear(getDb(), center, radiusKm, { category: str(req.query.category), query: str(req.query.q) });
  res.json({
    radiusKm, truncated,
    items: items.map((p) => ({
      id: `sm-food-${p.id}`, name: p.name, kind: p.kind, phone: p.phone, address: p.address ?? p.city,
      location: { lat: Number(p.lat), lng: Number(p.lng) }, distanceKm: Math.round(p.distanceKm * 10) / 10,
    })),
  });
});

// "Request this mechanic" lists places from OpenStreetMap, which are not on SaarthiMitra.
router.post('/mechanic-requests', auth, (req) => {
  if (String(req.body?.mechanicId ?? '').startsWith('sm-mech-')) {
    throw new AppError(400, 'Use Emergency SOS to ask for help. It reaches this mechanic and the other registered mechanics near you, and the first one free accepts.', 'USE_SOS');
  }
  throw new AppError(400, 'This mechanic is not on SaarthiMitra yet, so the request cannot be sent to them. Call them, or use Emergency SOS to reach registered mechanics.', 'NOT_ON_PLATFORM');
});

router.get('/requests/active', auth, async (req, res) => {
  const db = getDb();
  const rows = await db.prepare(`SELECT * FROM requests WHERE user_id = ? AND status IN ${ACTIVE_STATUSES} ORDER BY created_at DESC`).all(req.user.id);
  const waiting = await db.prepare(`SELECT r.* FROM requests r JOIN request_app a ON a.request_id = r.id
    WHERE r.user_id = ? AND r.status = 'completed' AND a.driver_confirmed_at IS NULL ORDER BY r.completed_at DESC LIMIT 5`).all(req.user.id);
  res.json({ active: await Promise.all(rows.map(async (r) => await requestOf(db, r))), awaitingAction: await Promise.all(waiting.map(async (r) => await requestOf(db, r))) });
});

router.get('/requests/:id', auth, async (req, res) => {
  const db = getDb();
  res.json(await requestOf(db, await loadRequest(db, req.user.id, req.params.id)));
});

router.post('/requests/:id/cancel', auth, async (req, res) => {
  const said = optStr(req.body?.reason, 300);
  const out = await tx(async (db) => {
    const r = await loadRequest(db, req.user.id, req.params.id);
    const app = await db.prepare('SELECT * FROM request_app WHERE request_id = ?').get(r.id);
    const events = await db.prepare('SELECT status, created_at FROM request_events WHERE request_id = ? ORDER BY created_at, id').all(r.id);
    const noShow = isNoShow(r, app, events, r.mechanic_id ? await db.prepare('SELECT * FROM mechanics WHERE id = ?').get(r.mechanic_id) : null);
    if (!noShow) {
      if (cancelLocked(r, app)) throw new AppError(409, CANCEL_LOCKED_MESSAGE, 'CANCEL_LOCKED');
      if (!CANCELLABLE.includes(r.status)) throw new AppError(409, 'This request can no longer be cancelled.', 'NOT_CANCELLABLE');
    }
    const reason = noShow ? 'mechanic_no_show' : said ?? 'Cancelled by driver';
    const now = nowIso();
    await db.prepare(`UPDATE requests SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, cancelled_by = 'customer', updated_at = ? WHERE id = ?`)
      .run(now, reason, now, r.id);
    await addRequestEvent(db, r.id, 'cancelled', noShow
      ? `Cancelled by the driver because the mechanic did not arrive (mechanic_no_show).${said ? ` Driver's note: ${said}` : ''}`
      : `Cancelled by the driver. Reason: ${reason}`, 'customer', req.user.id);
    if (r.mechanic_id) {
      await notifyMechanic(db, r.mechanic_id, 'cancelled', noShow
        ? `The driver cancelled request ${r.id} because you did not reach the breakdown in time.`
        : `The driver cancelled request ${r.id}.`, r.id);
    }
    track('driver_app', req.user.id, 'service_request_cancelled', { had_mechanic: r.mechanic_id ? 'yes' : 'no', ...(noShow ? { no_show: 'yes' } : {}) });
    return requestOf(db, await loadRequest(db, req.user.id, r.id));
  });
  res.json(out);
});

router.post('/requests/:id/retry-search', auth, async (req, res) => {
  const db = getDb();
  res.json(await requestOf(db, await loadRequest(db, req.user.id, req.params.id)));
});

router.post('/requests/:id/media', auth, upload.array('files', 5), async (req, res) => {
  let descriptions = [];
  try { descriptions = JSON.parse(req.body?.descriptions ?? '[]'); } catch { /* optional */ }
  const out = await tx(async (db) => {
    const r = await loadRequest(db, req.user.id, req.params.id);
    if (req.user.status !== 'active') throw new AppError(403, 'This account is inactive. Contact SaarthiMitra support.', 'ACCOUNT_INACTIVE');
    if (r.status === 'cancelled') throw new AppError(409, 'This request was cancelled, so photos can no longer be added to it.', 'REQUEST_CLOSED');
    const have =(await db.prepare("SELECT COUNT(*) AS n FROM request_media WHERE request_id = ? AND kind = 'request'").get(r.id)).n;
    const files = req.files ?? [];
    if (!files.length) throw new AppError(400, 'Please choose a photo', 'FILE_REQUIRED');
    if (have + files.length > 8) throw invalid('A request can have at most 8 photos.');
    for (const [i, f] of files.entries()) {
      const type = sniffType(f.buffer);
      if (!type) throw invalid('Please upload JPG or PNG photos.');
      await addRequestMedia(db, r.id, 'request', f.buffer, type, optStr(descriptions[i], 200));
    }
    return requestOf(db, await loadRequest(db, req.user.id, r.id));
  });
  res.json(out);
});

router.post('/requests/:id/confirm-completion', auth, async (req, res) => {
  const out = await tx(async (db) => {
    const r = await loadRequest(db, req.user.id, req.params.id);
    if (r.status !== 'completed') throw new AppError(409, 'The mechanic has not marked this service as completed yet.', 'NOT_COMPLETED');
    await db.prepare('UPDATE request_app SET driver_confirmed_at = COALESCE(driver_confirmed_at, ?) WHERE request_id = ?').run(nowIso(), r.id);
    return requestOf(db, await loadRequest(db, req.user.id, r.id));
  });
  res.json(out);
});

const notConnected = (message) => () => { throw new AppError(400, message, 'NOT_CONNECTED'); };
router.post('/requests/:id/payment', auth, notConnected('Online payment is not connected. Please pay the mechanic directly.'));
router.post('/requests/:id/shop-selection', auth, notConnected('Tyre shops are not connected to SaarthiMitra yet.'));
router.patch('/requests/:id/fitting', auth, notConnected('Tyre shops are not connected to SaarthiMitra yet.'));
router.get('/requests/:id/messages', auth, async (req, res) => { await loadRequest(getDb(), req.user.id, req.params.id); res.json([]); });
router.post('/requests/:id/messages', auth, notConnected('Messages are not connected yet. Please call the mechanic.'));

/* ---------------- history, feedback, reports ---------------- */

router.get('/services/history', auth, async (req, res) => {
  const db = getDb();
  // The tabs of My Services: active, pending (no mechanic yet), completed, cancelled, all.
  const filter = {
    active: `AND status IN ${ACTIVE_STATUSES}`, pending: "AND status IN ('pending','accepted')",
    completed: "AND status = 'completed'", cancelled: "AND status = 'cancelled'",
  }[req.query.bucket] ?? '';
  const rows = await db.prepare(`SELECT * FROM requests WHERE user_id = ? ${filter} ORDER BY created_at DESC LIMIT 100`).all(req.user.id);
  res.json(await Promise.all(rows.map(async (row) => {
    const r = await requestOf(db, row);
    return {
      id: r.id, publicId: r.publicId, type: r.type, status: r.status, statusLabel: r.statusLabel, createdAt: r.createdAt,
      category: r.tyre ? `Tyre ${r.tyre.tyreSize}` : BREAKDOWN_CATEGORIES[r.breakdown.category]?.label ?? null, location: r.location,
      providerName: r.assignment?.provider?.name ?? null, paymentStatus: r.paymentStatus, cost: r.cost,
    };
  })));
});

router.get('/payments/history', auth, async (req, res) => {
  const rows = await getDb().prepare("SELECT * FROM transactions WHERE user_id = ? AND status = 'success' ORDER BY received_at DESC LIMIT 100").all(req.user.id);
  res.json(rows.map((t) => ({
    id: t.id, requestId: t.request_id, publicId: t.request_id, amount: t.amount_paise / 100, currency: 'INR', mode: t.method.toUpperCase(),
    isDemo: false, status: 'PAID', transactionRef: t.id, at: t.received_at,
  })));
});

// The driver app's complaint types -> the console's complaint categories.
const COMPLAINT_CATEGORY = { INCORRECT_INFO: 'general', MISCONDUCT: 'mechanic_issue', POOR_SERVICE: 'service_quality', FRAUD: 'general', OTHER: 'general' };
const COMPLAINT_LABEL = { INCORRECT_INFO: 'Incorrect service information', MISCONDUCT: 'Misconduct', POOR_SERVICE: 'Poor service', FRAUD: 'Fraudulent activity', OTHER: 'Other problem' };

async function createComplaint(db, userId, requestId, category, description) {
  const key = COMPLAINT_CATEGORY[category] ? category : 'OTHER';
  const r = requestId ? await db.prepare('SELECT id, mechanic_id FROM requests WHERE id = ? AND user_id = ?').get(requestId, userId) : null;
  const id = await nextNumberedId(db, 'support_tickets');
  const now = nowIso();
  await db.prepare(`INSERT INTO support_tickets (id, type, category, subject, description, user_id, request_id, mechanic_id, priority, channel, created_at, updated_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, 'complaint', COMPLAINT_CATEGORY[key], `${COMPLAINT_LABEL[key]}${r ? ` (${r.id})` : ''}`, description, userId, r?.id ?? null, r?.mechanic_id ?? null,
      key === 'FRAUD' || key === 'MISCONDUCT' ? 'high' : 'normal', 'app', now, now);
  await db.prepare('INSERT INTO ticket_activity (ticket_id, kind, body, created_at) VALUES (?,?,?,?)').run(id, 'created', 'Raised by the driver from the app', now);
  return id;
}

router.post('/services/:id/feedback', auth, async (req, res) => {
  const stars = req.body?.stars;
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw invalid('Choose a rating from 1 to 5 stars');
  const comment = optStr(req.body?.comment, 1000);
  const complaint = req.body?.complaint;
  if (complaint && str(complaint.description).length < 10) throw invalid('Please describe the problem (at least 10 characters)');
  const out = await retryOnIdClash(() => tx(async (db) => {
    const r = await loadRequest(db, req.user.id, req.params.id);
    if (r.status !== 'completed' || !r.mechanic_id) throw new AppError(409, 'You can rate a service after it is completed.', 'NOT_COMPLETED');
    if (await db.prepare('SELECT 1 FROM reviews WHERE request_id = ?').get(r.id)) throw new AppError(409, 'You have already rated this service.', 'ALREADY_RATED');
    await db.prepare('INSERT INTO reviews (request_id, user_id, mechanic_id, rating, comment, created_at) VALUES (?,?,?,?,?,?)')
      .run(r.id, req.user.id, r.mechanic_id, stars, comment, nowIso());
    if (complaint) await createComplaint(db, req.user.id, r.id, complaint.category, str(complaint.description).slice(0, 4000));
    await notifyMechanic(db, r.mechanic_id, 'paid', `${req.user.name} rated job ${r.id} ${stars}/5.`, r.id);
    return requestOf(db, await loadRequest(db, req.user.id, r.id));
  }));
  res.json(out);
});

router.post('/reports', auth, async (req, res) => {
  const description = str(req.body?.description);
  if (description.length < 10) throw invalid('Please describe the problem (at least 10 characters)');
  const id = await retryOnIdClash(() => tx(async (db) => await createComplaint(db, req.user.id, optStr(req.body?.requestId, 40), str(req.body?.category), description.slice(0, 4000))));
  res.json({ id, status: 'RECEIVED' });
});

/* ---------------- notifications ---------------- */

// This phone's push token (Firebase Cloud Messaging). The app sends it after sign-in and whenever it changes,
// and removes it before signing out.
router.post('/push/register', auth, async (req, res) => res.json(await registerDevice('driver', req.user.id, req.body)));
router.post('/push/unregister', auth, async (req, res) => res.json(await unregisterDevice('driver', req.user.id, req.body)));

router.get('/notifications', auth, async (req, res) => {
  const rows = await getDb().prepare("SELECT * FROM app_notifications WHERE actor_type = 'driver' AND actor_id = ? ORDER BY created_at DESC, id DESC LIMIT 50").all(req.user.id);
  res.json({
    unread: rows.filter((n) => !n.is_read).length,
    items: rows.map((n) => ({ id: String(n.id), type: n.kind, title: n.title, body: n.body, requestId: n.request_id ?? null, isRead: !!n.is_read, createdAt: n.created_at })),
  });
});
router.patch('/notifications/:id/read', auth, async (req, res) => {
  const done = await getDb().prepare("UPDATE app_notifications SET is_read = 1 WHERE id = ? AND actor_type = 'driver' AND actor_id = ?").run(Number(req.params.id) || 0, req.user.id);
  if (!done.changes) throw notFoundApp('Notification');
  res.json({ ok: true });
});
router.post('/notifications/read-all', auth, async (req, res) => {
  await getDb().prepare("UPDATE app_notifications SET is_read = 1 WHERE actor_type = 'driver' AND actor_id = ?").run(req.user.id);
  res.json({ ok: true });
});

export default router;
