// Mechanic app API. One route per function of mobile-app/src/mechanic/lib/api.ts.
// Rules enforced here: every call is scoped to the signed-in mechanic; only mechanics that staff
// approved can go Available or see and accept requests; a request is accepted by exactly one
// mechanic; a job can be read and updated only by the mechanic it is assigned to.
import express, { Router } from 'express';
import { getDb, tx, nowIso } from '../../db/index.js';
import { ACTIVE_STATUSES } from '../../lib/constants.js';
import { removeStoredFiles } from '../../lib/storage.js';
import { throttle } from '../../lib/throttle.js';
import { track } from '../../lib/analytics.js';
import { distanceKm, livePosition } from '../../lib/location.js';
import {
  AppError, invalid, isIndianMobile, storedPhone, phoneDigits, createOtp, verifyOtp, consumeVerifiedOtp, smsConnected, devOtpAllowed, issueSession, endSession,
  appAuth, notifyApp, decodeDataUrl, storeFile, addRequestMedia, mediaPath, addRequestEvent, BREAKDOWN_CATEGORIES, CANCEL_LOCK_KM,
  registerDevice, unregisterDevice,
} from '../../lib/mobile.js';

const router = Router();
// Onboarding and completion reports carry photos, so signed-in mechanics may send large bodies.
const small = express.json({ limit: '2mb' });
const large = express.json({ limit: '25mb' });

const fail = (status, message, code = 'ERROR') => new AppError(status, message, code);
const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/* ---------------- account shape ---------------- */

const SKILLS = ['engine', 'tyre', 'brake', 'electrical', 'clutch', 'suspension', 'cooling', 'fuel', 'general', 'other'];
// The app's skills -> the console's service categories.
const SKILL_CATEGORY = {
  engine: 'engine', tyre: 'flat_tyre', brake: 'vehicle_breakdown', electrical: 'battery', clutch: 'vehicle_breakdown',
  suspension: 'vehicle_breakdown', cooling: 'engine', fuel: 'fuel_emergency', general: 'general_roadside', other: 'general_roadside',
};

const emptyData = (personal) => ({
  personal,
  garage: { type: 'own', name: '', address: '', city: '', district: '', state: '', pin: '', photos: [], phone: '', staffCount: '' },
  skills: { selected: [], experience: {}, vehicleTypes: [], tools: '', roadside: true, hasServiceVehicle: false },
  availability: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], from: '08:00', to: '20:00', emergency247: false, serviceAreas: '', maxDistanceKm: 30, available: false },
  documents: { idType: '', certificates: [] },
  bank: { holder: '', upi: '' },
  settings: { notifyPush: true, notifySms: true, notifyEmail: false, notifySound: true },
});

// A UPI ID (VPA) is name@handle: letters, digits, dot, dash or underscore, then the bank handle.
const UPI_ID = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

const photo = (v) => (typeof v === 'string' && v.length < 1_500_000 && /^data:image\/(jpeg|png|webp);base64,/.test(v) ? v : undefined);
const docFile = (v) => (v && typeof v === 'object' && typeof v.data === 'string' && v.data.length < 8_000_000 && /^data:(image\/(jpeg|png|webp)|application\/pdf);base64,/.test(v.data)
  ? { name: str(v.name, 120) || 'document', data: v.data } : undefined);
const latLng = (v) => (v && typeof v.lat === 'number' && typeof v.lng === 'number' && Math.abs(v.lat) <= 90 && Math.abs(v.lng) <= 180 ? { lat: v.lat, lng: v.lng } : undefined);

// Each section is rebuilt field by field, so nothing unexpected from the phone is stored.
const clean = {
  personal: (p, mobile) => ({
    fullName: str(p.fullName, 100), photo: photo(p.photo), mobile, email: str(p.email, 160), language: str(p.language, 40),
    experienceYears: str(p.experienceYears, 4), bio: str(p.bio, 300),
  }),
  garage: (g) => ({
    type: ['own', 'works_at', 'independent'].includes(g.type) ? g.type : 'own', name: str(g.name, 120), address: str(g.address, 300), city: str(g.city, 80),
    district: str(g.district, 80), state: str(g.state, 80), pin: str(g.pin, 6), location: latLng(g.location),
    photos: (Array.isArray(g.photos) ? g.photos : []).map(photo).filter(Boolean).slice(0, 6), phone: str(g.phone, 10), staffCount: str(g.staffCount, 4),
  }),
  skills: (s) => ({
    selected: (Array.isArray(s.selected) ? s.selected : []).filter((x) => SKILLS.includes(x)),
    experience: Object.fromEntries(Object.entries(s.experience ?? {}).filter(([k]) => SKILLS.includes(k)).map(([k, v]) => [k, str(v, 40)])),
    vehicleTypes: (Array.isArray(s.vehicleTypes) ? s.vehicleTypes : []).map((x) => str(x, 60)).filter(Boolean).slice(0, 20),
    tools: str(s.tools, 500), roadside: !!s.roadside, hasServiceVehicle: !!s.hasServiceVehicle,
  }),
  availability: (a) => ({
    days: (Array.isArray(a.days) ? a.days : []).filter((d) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].includes(d)),
    from: /^\d{2}:\d{2}$/.test(a.from) ? a.from : '', to: /^\d{2}:\d{2}$/.test(a.to) ? a.to : '', emergency247: !!a.emergency247,
    serviceAreas: str(a.serviceAreas, 300), maxDistanceKm: Number.isFinite(a.maxDistanceKm) ? Math.round(a.maxDistanceKm) : 30, available: false,
  }),
  documents: (d) => ({
    idType: str(d.idType, 60), idProof: docFile(d.idProof),
    certificates: (Array.isArray(d.certificates) ? d.certificates : []).map(docFile).filter(Boolean).slice(0, 5),
  }),
  bank: (b) => {
    const upi = str(b.upi, 100);
    if (upi && !UPI_ID.test(upi)) throw invalid('Enter a valid UPI ID like name@bank, or leave it empty.');
    return { holder: str(b.holder, 100), upi };
  },
  settings: (s) => ({ notifyPush: !!s.notifyPush, notifySms: !!s.notifySms, notifyEmail: !!s.notifyEmail, notifySound: !!s.notifySound }),
};

/** Numbers of the onboarding steps that are still incomplete (same checks as the app's validation.ts). */
function failingSteps(d) {
  const mobile = (v) => isIndianMobile(v);
  const failing = [];
  const p = d.personal;
  if (p.fullName.length < 3 || !p.photo || !p.language || (p.experienceYears && !(Number(p.experienceYears) >= 0 && Number(p.experienceYears) <= 60))) failing.push(1);
  const g = d.garage;
  const garageOk = g.type === 'independent'
    ? g.city && g.state && mobile(g.phone)
    : g.name.length >= 2 && g.address.length >= 5 && g.city && g.district && g.state && /^[1-9]\d{5}$/.test(g.pin) && g.location && g.photos.length >= 1 && mobile(g.phone);
  if (!garageOk) failing.push(2);
  if (!d.skills.selected.length || !d.skills.vehicleTypes.length) failing.push(3);
  const a = d.availability;
  if ((!a.emergency247 && (!a.days.length || !a.from || !a.to || a.from >= a.to)) || a.serviceAreas.length < 2 || !(a.maxDistanceKm >= 1 && a.maxDistanceKm <= 200)) failing.push(4);
  if (!d.documents.idType || !d.documents.idProof) failing.push(5);
  return failing;
}

const APP_STATUS = { pending: 'verification_pending', under_review: 'verification_pending', verified: 'approved', rejected: 'rejected', suspended: 'rejected' };

/** The account as the app's MechanicView. */
async function viewOf(db, acc) {
  const data = JSON.parse(acc.data);
  const m = acc.mechanic_id ? await db.prepare('SELECT * FROM mechanics WHERE id = ?').get(acc.mechanic_id) : null;
  const status = m ? APP_STATUS[m.verification_status] : 'profile_incomplete';
  data.availability.available = status === 'approved' && m.availability === 'online';
  return {
    id: String(acc.id), mobile: acc.mobile, ...data, status,
    statusNote: m ? (m.verification_status === 'suspended' ? `Account suspended. ${m.status_reason ?? ''}`.trim() : m.status_reason ?? undefined) : undefined,
    progress: acc.progress, createdAt: acc.created_at, submittedAt: acc.submitted_at ?? undefined,
  };
}

/* ---------------- sign in ---------------- */

router.post('/mechanic/otp/send', small, async (req, res) => {
  throttle(req, 30);
  const mobile = str(req.body?.mobile, 10);
  if (!isIndianMobile(mobile)) throw invalid('Enter a valid 10-digit mobile number');
  if (!smsConnected() && !devOtpAllowed()) throw new AppError(503, 'Mobile login codes cannot be sent right now (SMS is not set up). Please contact SaarthiMitra support.', 'SMS_UNAVAILABLE');
  const otp = await createOtp('mechanic', mobile, 'VERIFY');
  // No SMS provider is connected: the code is returned only with the dev-only SM_DEV_RETURN_OTP flag (see lib/mobile.js).
  res.json(otp.devOtp ? { demoCode: otp.devOtp } : {});
});

router.post('/mechanic/otp/verify', small, async (req, res) => {
  throttle(req, 60);
  const mobile = str(req.body?.mobile, 10);
  if (!isIndianMobile(mobile)) throw invalid('Enter a valid 10-digit mobile number');
  await verifyOtp('mechanic', mobile, req.body?.code);
  res.json({ ok: true });
});

router.post('/mechanic/register', small, async (req, res) => {
  const mobile = str(req.body?.personal?.mobile, 10);
  if (!isIndianMobile(mobile)) throw invalid('Enter a valid 10-digit mobile number');
  const out = await tx(async (db) => {
    if (await db.prepare('SELECT 1 FROM mechanic_accounts WHERE mobile = ?').get(mobile)) throw fail(409, 'This mobile number is already registered. Please log in.', 'ALREADY_REGISTERED');
    if (!await consumeVerifiedOtp('mechanic', mobile)) throw fail(400, 'Verify your mobile number with OTP first.', 'OTP_REQUIRED');
    const data = emptyData(clean.personal(req.body.personal, mobile));
    const id = Number((await db.prepare('INSERT INTO mechanic_accounts (mobile, data, progress, created_at) VALUES (?,?,1,?) RETURNING id')
      .run(mobile, JSON.stringify(data), nowIso())).lastInsertRowid);
    const acc = await db.prepare('SELECT * FROM mechanic_accounts WHERE id = ?').get(id);
    track('mechanic_app', id, 'sign_up', { method: 'otp' });
    return { token: (await issueSession('mechanic', id)).accessToken, mechanic: await viewOf(db, acc) };
  });
  res.status(201).json(out);
});

router.post('/mechanic/login', small, async (req, res) => {
  const mobile = str(req.body?.mobile, 10);
  if (!isIndianMobile(mobile)) throw invalid('Enter a valid 10-digit mobile number');
  const out = await tx(async (db) => {
    const acc = await db.prepare('SELECT * FROM mechanic_accounts WHERE mobile = ?').get(mobile);
    if (!acc) throw fail(404, 'No account uses this mobile number. Please register first.', 'USER_NOT_FOUND');
    if (!await consumeVerifiedOtp('mechanic', mobile)) throw fail(400, 'Verify your mobile number with the OTP first.', 'OTP_REQUIRED');
    track('mechanic_app', acc.id, 'login', { method: 'otp' });
    return { token: (await issueSession('mechanic', acc.id)).accessToken, mechanic: await viewOf(db, acc) };
  });
  res.json(out);
});

router.post('/mechanic/logout', async (req, res) => {
  await endSession(req);
  res.json({ ok: true });
});

/* ---------------- signed-in mechanic ---------------- */

const auth = [appAuth('mechanic'), async (req, _res, next) => {
  const acc = await getDb().prepare('SELECT * FROM mechanic_accounts WHERE id = ?').get(req.actorId);
  if (!acc) return next(fail(401, 'Please log in again.', 'SESSION_EXPIRED'));
  req.acc = acc;
  next();
}, large];

const reloadAcc = async (db, id) => await db.prepare('SELECT * FROM mechanic_accounts WHERE id = ?').get(id);
const mechanicRow = async (db, acc) => (acc.mechanic_id ? await db.prepare('SELECT * FROM mechanics WHERE id = ?').get(acc.mechanic_id) : null);

/** The approved `mechanics` row of this account, or throws. */
async function approved(db, acc) {
  const m = await mechanicRow(db, acc);
  if (m?.verification_status !== 'verified') throw fail(403, 'Your account is not approved yet, so you cannot receive or accept live requests.', 'NOT_APPROVED');
  return m;
}

router.get('/mechanic/me', auth, async (req, res) => res.json(await viewOf(getDb(), req.acc)));

router.patch('/mechanic/me', auth, async (req, res) => {
  let replaced = [];
  const patch = req.body?.patch ?? {};
  const step = Number.isInteger(req.body?.completedStep) ? Math.min(Math.max(req.body.completedStep, 1), 6) : null;
  const out = await tx(async (db) => {
    const acc = req.acc;
    const data = JSON.parse(acc.data);
    const before = JSON.parse(acc.data);
    const m = await mechanicRow(db, acc);
    for (const key of ['garage', 'skills', 'availability', 'documents', 'bank', 'settings']) {
      if (patch[key] && typeof patch[key] === 'object') data[key] = clean[key](patch[key]);
    }
    if (patch.personal && typeof patch.personal === 'object') data.personal = clean.personal(patch.personal, acc.mobile); // the mobile changes only through OTP
    if (m && !data.documents.idProof) data.documents.idProof = before.documents?.idProof; // the old ID file is kept when the phone sends none
    const progress = step && !m ? Math.max(acc.progress, step) : acc.progress;
    await db.prepare('UPDATE mechanic_accounts SET data = ?, progress = ? WHERE id = ?').run(JSON.stringify(data), progress, acc.id);
    if (m && m.verification_status !== 'suspended') {
      // A changed ID goes back to staff for review.
      const idChanged = !!data.documents.idProof && (data.documents.idType !== before.documents?.idType || data.documents.idProof.data !== before.documents?.idProof?.data);
      if (idChanged && m.verification_status === 'verified' && await db.prepare(`SELECT 1 FROM requests WHERE mechanic_id = ? AND status IN ${ACTIVE_STATUSES}`).get(m.id)) {
        throw fail(409, 'Finish your current job before changing your ID. A changed ID is sent for review again.', 'BUSY');
      }
      const g = data.garage;
      // Staff and drivers read these from the verified record, so edits made in the app follow it.
      await db.prepare('UPDATE mechanics SET name = ?, email = ?, business_name = ?, city = ?, experience_years = ?, service_radius_km = ? WHERE id = ?')
        .run(data.personal.fullName || m.name, data.personal.email || null, g.type === 'independent' ? null : g.name || m.business_name, g.city || m.city,
          data.personal.experienceYears ? Number(data.personal.experienceYears) : m.experience_years,
          data.availability.maxDistanceKm >= 1 && data.availability.maxDistanceKm <= 200 ? data.availability.maxDistanceKm : m.service_radius_km, m.id);
      if (idChanged) {
        const f = decodeDataUrl(data.documents.idProof.data, { allowPdf: true });
        if (!f) throw invalid('The ID document could not be read. Please add it again.');
        const now = nowIso();
        const old = await db.prepare("SELECT file_path FROM mechanic_documents WHERE mechanic_id = ? AND doc_type = 'id_proof'").all(m.id);
        await db.prepare("DELETE FROM mechanic_documents WHERE mechanic_id = ? AND doc_type = 'id_proof'").run(m.id);
        await db.prepare('INSERT INTO mechanic_documents (mechanic_id, doc_type, file_name, file_path, mime_type, uploaded_at) VALUES (?,?,?,?,?,?)')
          .run(m.id, 'id_proof', `${data.documents.idType} - ${data.documents.idProof.name}`.slice(0, 150), await storeFile(`mechanic-${m.id}`, f.bytes, f), f.mime, now);
        replaced = old.map((o) => o.file_path);
        if (m.verification_status === 'verified') {
          await db.prepare("UPDATE mechanics SET verification_status = 'pending', status_reason = NULL, availability = 'offline', location_sharing = 0 WHERE id = ?").run(m.id);
          await db.prepare("INSERT INTO mechanic_status_history (mechanic_id, from_status, to_status, reason, created_at) VALUES (?,?,'pending',?,?)")
            .run(m.id, 'verified', 'ID changed from the mechanic app; review it again', now);
          await notifyApp(db, 'mechanic', acc.id, 'account', 'SaarthiMitra', 'You changed your ID. Our team will review it again before you can receive requests.');
        }
      }
    }
    return viewOf(db, await reloadAcc(db, acc.id));
  });
  await removeStoredFiles(replaced); // only after the new ID is committed
  res.json(out);
});

function position(body) {
  const p = latLng(body);
  return p ?? null;
}
/**
 * Stores the position the mechanic's phone reported. When that puts the mechanic within
 * CANCEL_LOCK_KM of the driver they are on the way to, the driver's cancel option is locked.
 */
async function sharePosition(mechanicId, pos) {
  if (!pos) return;
  await tx(async (db) => {
    const now = nowIso();
    await db.prepare('UPDATE mechanics SET location_sharing = 1, live_lat = ?, live_lng = ?, location_updated_at = ? WHERE id = ?').run(pos.lat, pos.lng, now, mechanicId);
    const job = await db.prepare(`SELECT r.id, r.status, r.user_id, r.lat, r.lng FROM requests r JOIN request_app a ON a.request_id = r.id
      WHERE r.mechanic_id = ? AND r.status IN ('mechanic_assigned','on_the_way') AND a.cancel_locked_at IS NULL AND r.lat IS NOT NULL`).get(mechanicId);
    if (!job || distanceKm(pos.lat, pos.lng, job.lat, job.lng) > CANCEL_LOCK_KM) return;
    await db.prepare('UPDATE request_app SET cancel_locked_at = ? WHERE request_id = ?').run(now, job.id);
    await addRequestEvent(db, job.id, job.status, `The mechanic is within ${CANCEL_LOCK_KM} km of the driver. The driver can no longer cancel this request.`, 'mechanic', mechanicId);
    await notifyApp(db, 'driver', job.user_id, 'REQUEST', 'Mechanic is nearby', `Your mechanic is less than ${CANCEL_LOCK_KM} km away for request ${job.id}.`, job.id);
  });
}

router.post('/mechanic/availability', auth, async (req, res) => {
  if (typeof req.body?.available !== 'boolean') throw invalid('available must be true or false.');
  const out = await tx(async (db) => {
    const m = await approved(db, req.acc);
    await db.prepare('UPDATE mechanics SET availability = ? WHERE id = ?').run(req.body.available ? 'online' : 'offline', m.id);
    if (req.body.available) await sharePosition(m.id, position(req.body));
    // Going offline ends location sharing: the last position is no longer shown as live. (A job in
    // progress keeps reporting from its own screen, which switches sharing back on.)
    else await db.prepare('UPDATE mechanics SET location_sharing = 0 WHERE id = ?').run(m.id);
    return viewOf(db, req.acc);
  });
  res.json(out);
});

// The phone's position while the mechanic is Available, so staff and the request list work from where
// the mechanic really is. Refused when the mechanic is offline: an offline mechanic is not tracked.
router.post('/mechanic/position', auth, async (req, res) => {
  const pos = position(req.body);
  if (!pos) throw invalid('A position is required.');
  const m = await approved(getDb(), req.acc);
  if (m.availability !== 'online') throw fail(409, 'Location is shared only while you are Available.', 'UNAVAILABLE');
  await sharePosition(m.id, pos);
  res.json({ ok: true });
});

router.post('/mechanic/submit', auth, async (req, res) => {
  const out = await tx(async (db) => {
    const acc = req.acc;
    const d = JSON.parse(acc.data);
    const failing = failingSteps(d);
    if (failing.length) throw fail(400, `Some sections are incomplete: step ${failing.join(', ')}. Please fix them first.`, 'INCOMPLETE');
    const existing = await mechanicRow(db, acc);
    if (existing?.verification_status === 'verified') throw fail(409, 'Your profile is already approved.', 'ALREADY_APPROVED');
    if (existing?.verification_status === 'suspended') throw fail(403, 'This account is suspended. Contact SaarthiMitra support.', 'SUSPENDED');

    const now = nowIso();
    const g = d.garage;
    const fields = [
      d.personal.fullName, d.personal.email || null, storedPhone(acc.mobile), g.type === 'independent' ? null : g.name, g.city,
      g.address || d.availability.serviceAreas, d.availability.maxDistanceKm,
      g.location?.lat ?? null, g.location?.lng ?? null, d.personal.experienceYears ? Number(d.personal.experienceYears) : null,
    ];
    let mechanicId;
    if (existing) {
      mechanicId = existing.id;
      await db.prepare(`UPDATE mechanics SET name = ?, email = ?, phone = ?, business_name = ?, city = ?, area = ?, service_radius_km = ?, lat = ?, lng = ?,
                  experience_years = ?, verification_status = 'pending', status_reason = NULL WHERE id = ?`).run(...fields, mechanicId);
    } else {
      mechanicId = Number((await db.prepare(`INSERT INTO mechanics (name, email, phone, business_name, city, area, service_radius_km, lat, lng, experience_years, applied_at)
                                      VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id`).run(...fields, now)).lastInsertRowid);
    }
    await db.prepare(`INSERT INTO mechanic_status_history (mechanic_id, from_status, to_status, reason, created_at) VALUES (?,?,'pending',?,?)`)
      .run(mechanicId, existing?.verification_status ?? null, existing ? 'Registration submitted again from the mechanic app' : 'Registration submitted from the mechanic app', now);

    await db.prepare('DELETE FROM mechanic_categories WHERE mechanic_id = ?').run(mechanicId);
    for (const c of new Set(d.skills.selected.map((s) => SKILL_CATEGORY[s]))) {
      await db.prepare('INSERT INTO mechanic_categories (mechanic_id, category_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(mechanicId, c);
    }

    // The documents staff review are stored as files; older copies from a previous submission are replaced.
    const old = await db.prepare('SELECT file_path FROM mechanic_documents WHERE mechanic_id = ?').all(mechanicId);
    await db.prepare('DELETE FROM mechanic_documents WHERE mechanic_id = ?').run(mechanicId);
    const addDoc = async (docType, name, dataUrl) => {
      const f = decodeDataUrl(dataUrl, { allowPdf: true });
      if (!f) throw invalid('One of the uploaded documents could not be read. Please add it again.');
      await db.prepare('INSERT INTO mechanic_documents (mechanic_id, doc_type, file_name, file_path, mime_type, uploaded_at) VALUES (?,?,?,?,?,?)')
        .run(mechanicId, docType, name, await storeFile(`mechanic-${mechanicId}`, f.bytes, f), f.mime, now);
    };
    await addDoc('id_proof', `${d.documents.idType} - ${d.documents.idProof.name}`.slice(0, 150), d.documents.idProof.data);
    for (const c of d.documents.certificates) await addDoc('certification', c.name, c.data);
    for (const [i, p] of g.photos.entries()) await addDoc('workshop_photo', `Garage photo ${i + 1}.jpg`, p);

    await db.prepare('UPDATE mechanic_accounts SET mechanic_id = ?, progress = 6, submitted_at = ? WHERE id = ?').run(mechanicId, now, acc.id);
    await notifyApp(db, 'mechanic', acc.id, 'account', 'SaarthiMitra', 'Your registration was submitted. Our team will review your documents.');
    track('mechanic_app', acc.id, 'mechanic_registration_submitted', { resubmitted: existing ? 'yes' : 'no' });
    return { view: await viewOf(db, await reloadAcc(db, acc.id)), replaced: old.map((o) => o.file_path) };
  });
  await removeStoredFiles(out.replaced); // only after the new documents are committed
  res.json(out.view);
});

/* ---------------- requests and jobs ---------------- */

// The app's job steps and the console status each one means.
const ORDER = ['accepted', 'travelling', 'arrived', 'inspecting', 'repairing', 'waiting_parts', 'completed'];
const CONSOLE_STATUS = {
  accepted: 'mechanic_assigned', travelling: 'on_the_way', arrived: 'arrived', inspecting: 'in_progress', repairing: 'in_progress',
  waiting_parts: 'in_progress', completed: 'completed',
};
const DEFAULT_STEP = { mechanic_assigned: 'accepted', on_the_way: 'travelling', arrived: 'arrived', in_progress: 'repairing', completed: 'completed' };
const STEP_NOTE = {
  travelling: 'Travelling to the breakdown', arrived: 'Arrived at the breakdown', inspecting: 'Inspection started', repairing: 'Repair in progress',
  waiting_parts: 'Waiting for spare parts',
};

const appRow = async (db, id) => await db.prepare('SELECT * FROM request_app WHERE request_id = ?').get(id);
/** The job step, following the console when staff moved the request themselves. */
const stepOf = (r, app) => (app?.job_status && CONSOLE_STATUS[app.job_status] === r.status ? app.job_status : DEFAULT_STEP[r.status]);

/** Where distances to requests are measured from: the garage pin, else the last position the phone shared. */
function originOf(m) {
  if (m.lat != null && m.lng != null) return { lat: m.lat, lng: m.lng };
  const live = livePosition(m);
  return live ? { lat: live.lat, lng: live.lng } : null;
}

async function requestView(db, req, r, m) {
  const app = await appRow(db, r.id);
  const mine = r.mechanic_id === m.id;
  const u = await db.prepare('SELECT name, phone FROM users WHERE id = ?').get(r.user_id);
  const truck = app?.truck ? JSON.parse(app.truck) : null;
  const base = `${req.protocol}://${req.get('host')}`;
  const origin = originOf(m);
  const step = mine ? stepOf(r, app) : undefined;
  let timeline = app ? JSON.parse(app.timeline) : [];
  if (mine && !timeline.some((t) => t.status === 'accepted')) {
    const assigned = await db.prepare("SELECT created_at FROM request_events WHERE request_id = ? AND status = 'mechanic_assigned' ORDER BY id DESC LIMIT 1").get(r.id);
    timeline = [{ status: 'accepted', at: assigned?.created_at ?? r.updated_at }, ...timeline];
  }
  const review = await db.prepare('SELECT rating, comment FROM reviews WHERE request_id = ?').get(r.id);
  const paid = await db.prepare("SELECT amount_paise, received_at FROM transactions WHERE request_id = ? AND status = 'success'").get(r.id);
  const completion = app?.completion ? JSON.parse(app.completion) : undefined;
  if (completion) {
    completion.photos = (await db.prepare("SELECT id FROM request_media WHERE request_id = ? AND kind = 'completion' ORDER BY created_at").all(r.id)).map((x) => base + mediaPath(x.id));
  }
  const category = await db.prepare('SELECT name FROM service_categories WHERE id = ?').get(r.category_id);
  return {
    id: r.id, isDemo: false,
    // Contact details are shared only with the mechanic who took the job.
    driver: { name: u.name, phone: mine ? phoneDigits(u.phone) : '' },
    truck: { registration: r.vehicle_number ?? truck?.registrationNumber ?? '', model: r.vehicle_model ?? '' },
    breakdownType: app?.type === 'TYRE' ? 'Tyre burst / replacement' : BREAKDOWN_CATEGORIES[app?.category]?.label ?? category?.name ?? 'Breakdown',
    location: { lat: r.lat, lng: r.lng, address: r.address ?? [r.city].filter(Boolean).join(', ') },
    description: r.description ?? '',
    photos: (await db.prepare("SELECT id FROM request_media WHERE request_id = ? AND kind = 'request' ORDER BY created_at").all(r.id)).map((x) => base + mediaPath(x.id)),
    createdAt: r.created_at,
    status: r.status === 'completed' ? 'completed' : r.status === 'cancelled' ? 'cancelled' : mine ? 'accepted' : 'open',
    mechanicId: mine ? String((await db.prepare('SELECT id FROM mechanic_accounts WHERE mechanic_id = ?').get(m.id))?.id ?? '') : undefined,
    jobStatus: step, timeline: mine ? timeline : [],
    neededParts: mine ? app?.needed_parts ?? undefined : undefined,
    completion: mine ? completion : undefined,
    invoice: mine && app?.invoice_number ? { number: app.invoice_number, createdAt: app.invoice_at } : undefined,
    payment: r.status !== 'completed' ? { status: 'not_due' }
      : paid ? { status: 'paid', amount: paid.amount_paise / 100, paidAt: paid.received_at, rating: review?.rating, feedback: review?.comment ?? undefined }
        : { status: 'awaiting_driver', rating: review?.rating, feedback: review?.comment ?? undefined },
    distanceKm: origin && r.lat != null ? distanceKm(origin.lat, origin.lng, r.lat, r.lng) : 0,
  };
}

// Open to any approved mechanic within range: breakdown SOS and tyre requests alike.
const OPEN_SQL = `is_demo = 0 AND mechanic_id IS NULL AND status IN ('pending','accepted') AND lat IS NOT NULL`;

router.get('/mechanic/requests', auth, async (req, res) => {
  const db = getDb();
  const m = await mechanicRow(db, req.acc);
  if (m?.verification_status !== 'verified') return res.json({ state: 'blocked', reason: 'not_approved', requests: [] });
  if (m.availability !== 'online') return res.json({ state: 'blocked', reason: 'unavailable', requests: [] });
  // The app sends the phone's position when location is already allowed; it keeps live tracking current.
  const pos = latLng({ lat: Number(req.query.lat), lng: Number(req.query.lng) });
  if (pos && req.query.lat !== undefined) await sharePosition(m.id, pos);
  const me = await db.prepare('SELECT * FROM mechanics WHERE id = ?').get(m.id);
  const hasOrigin = !!originOf(me);
  const requests = (await Promise.all((await db.prepare(`SELECT * FROM requests WHERE ${OPEN_SQL} ORDER BY created_at DESC LIMIT 100`).all())
    .map(async (r) => await requestView(db, req, r, me))))
    .filter((r) => !hasOrigin || r.distanceKm <= me.service_radius_km)
    .sort((a, b) => a.distanceKm - b.distanceKm);
  res.json({ state: 'ok', requests });
});

router.get('/mechanic/requests/:id', auth, async (req, res) => {
  const db = getDb();
  const m = await mechanicRow(db, req.acc);
  const r = m ? await db.prepare('SELECT * FROM requests WHERE id = ? AND is_demo = 0').get(req.params.id) : null;
  const open = r && !r.mechanic_id && ['pending', 'accepted'].includes(r.status);
  if (!r || (open ? m.verification_status !== 'verified' : r.mechanic_id !== m.id)) return res.json(null);
  res.json(await requestView(db, req, r, m));
});

router.post('/mechanic/requests/:id/accept', auth, async (req, res) => {
  const out = await tx(async (db) => {
    const m = await approved(db, req.acc);
    if (m.availability !== 'online') throw fail(409, 'Switch to Available before accepting requests.', 'UNAVAILABLE');
    const busy = await db.prepare(`SELECT id FROM requests WHERE mechanic_id = ? AND status IN ${ACTIVE_STATUSES}`).get(m.id);
    if (busy) throw fail(409, `Finish your current job (${busy.id}) before accepting another.`, 'BUSY');
    const now = nowIso();
    const done = await db.prepare(`UPDATE requests SET mechanic_id = ?, status = 'mechanic_assigned', updated_at = ? WHERE id = ? AND ${OPEN_SQL}`).run(m.id, now, req.params.id);
    if (!done.changes) {
      if (!await db.prepare('SELECT 1 FROM requests WHERE id = ? AND is_demo = 0').get(req.params.id)) throw fail(404, 'This request no longer exists.', 'NOT_FOUND');
      throw fail(409, 'Sorry, another mechanic already accepted this request.', 'REQUEST_TAKEN');
    }
    const r = await db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
    await db.prepare("UPDATE request_app SET job_status = 'accepted', timeline = ? WHERE request_id = ?").run(JSON.stringify([{ status: 'accepted', at: now }]), r.id);
    await addRequestEvent(db, r.id, 'mechanic_assigned', `Accepted by ${m.name} from the mechanic app`, 'mechanic', m.id);
    await notifyApp(db, 'mechanic', req.acc.id, 'accepted', 'SaarthiMitra', `You accepted request ${r.id}. The driver has been informed.`, r.id);
    track('mechanic_app', req.acc.id, 'service_request_accepted');
    await notifyApp(db, 'driver', r.user_id, 'REQUEST', 'Mechanic on your request', `${m.name} accepted your request ${r.id}.`, r.id);
    return requestView(db, req, r, m);
  });
  res.json(out);
});

router.get('/mechanic/jobs', auth, async (req, res) => {
  const db = getDb();
  const m = await mechanicRow(db, req.acc);
  if (!m) return res.json([]);
  const history = req.query.kind === 'history';
  const rows = await db.prepare(`SELECT * FROM requests WHERE mechanic_id = ? AND ${history ? "status = 'completed'" : `status IN ${ACTIVE_STATUSES}`}
                           ORDER BY created_at DESC LIMIT 100`).all(m.id);
  res.json(await Promise.all(rows.map(async (r) => await requestView(db, req, r, m))));
});

router.get('/mechanic/jobs/:id', auth, async (req, res) => {
  const db = getDb();
  const m = await mechanicRow(db, req.acc);
  const r = m ? await db.prepare('SELECT * FROM requests WHERE id = ? AND mechanic_id = ?').get(req.params.id, m.id) : null;
  res.json(r ? await requestView(db, req, r, m) : null);
});

/** The signed-in mechanic's open job with this id, or throws. The row is locked so two simultaneous
 *  updates (e.g. repeated GPS "arrived" pings) cannot both pass the "only moves forward" check and
 *  write the same timeline step twice. */
async function myOpenJob(db, m, id) {
  await db.prepare('SELECT id FROM requests WHERE id = ? FOR UPDATE').get(id);
  const r = await db.prepare('SELECT * FROM requests WHERE id = ? AND mechanic_id = ?').get(id, m.id);
  if (!r) throw fail(403, 'This job is not assigned to you.', 'NOT_YOURS');
  if (!DEFAULT_STEP[r.status] || r.status === 'completed') throw fail(409, 'This job is already closed.', 'CLOSED');
  return r;
}

/** Records a step in the app's timeline and, when it changes the console status, in the request history. */
async function moveJob(db, m, r, app, steps, by) {
  const now = nowIso();
  const timeline = app ? JSON.parse(app.timeline) : [];
  for (const s of steps) timeline.push({ status: s, at: now, ...(by ? { by } : {}) });
  const last = steps[steps.length - 1];
  await db.prepare('UPDATE request_app SET job_status = ?, timeline = ? WHERE request_id = ?').run(last, JSON.stringify(timeline), r.id);
  await db.prepare('UPDATE requests SET status = ?, updated_at = ? WHERE id = ?').run(CONSOLE_STATUS[last], now, r.id);
  for (const s of steps) {
    await addRequestEvent(db, r.id, CONSOLE_STATUS[s], `${STEP_NOTE[s]}${by === 'gps' ? " (from the phone's location)" : ''}`, 'mechanic', m.id);
  }
  if (last === 'travelling') await notifyApp(db, 'driver', r.user_id, 'REQUEST', 'Mechanic on the way', `${m.name} is on the way for request ${r.id}.`, r.id);
  if (last === 'arrived') await notifyApp(db, 'driver', r.user_id, 'REQUEST', 'Mechanic arrived', `${m.name} has arrived for request ${r.id}.`, r.id);
}

router.post('/mechanic/jobs/:id/status', auth, async (req, res) => {
  const next = req.body?.next;
  if (!ORDER.includes(next)) throw invalid('Unknown job step.');
  if (next === 'completed') throw fail(400, 'Use the completion form to finish the repair.', 'USE_COMPLETION');
  const out = await tx(async (db) => {
    const m = await approved(db, req.acc);
    const r = await myOpenJob(db, m, req.params.id);
    const app = await appRow(db, r.id);
    const cur = stepOf(r, app);
    const allowed = (ORDER.indexOf(next) === ORDER.indexOf(cur) + 1 && next !== 'waiting_parts')
      || (cur === 'repairing' && next === 'waiting_parts') || (cur === 'waiting_parts' && next === 'repairing') || (cur === 'inspecting' && next === 'waiting_parts');
    if (!allowed) throw fail(409, 'That step is not available yet.', 'STEP_NOT_AVAILABLE');
    await moveJob(db, m, r, app, [next]);
    return requestView(db, req, await db.prepare('SELECT * FROM requests WHERE id = ?').get(r.id), m);
  });
  res.json(out);
});

// The phone's position while the mechanic is on the way to a job. Body: { lat, lng }.
router.post('/mechanic/jobs/:id/position', auth, async (req, res) => {
  const pos = position(req.body);
  if (!pos) throw invalid('A position is required.');
  const m = await approved(getDb(), req.acc);
  await myOpenJob(getDb(), m, req.params.id);
  await sharePosition(m.id, pos);
  res.json({ ok: true });
});

// Travelling / arrived, from the phone's location ("gps") or the mechanic's own tap ("manual"). Only moves forward.
router.post('/mechanic/jobs/:id/trip', auth, async (req, res) => {
  const { to, by } = req.body ?? {};
  if (!['travelling', 'arrived'].includes(to) || !['gps', 'manual'].includes(by)) throw invalid('Unknown trip update.');
  const out = await tx(async (db) => {
    const m = await approved(db, req.acc);
    const r = await myOpenJob(db, m, req.params.id);
    const app = await appRow(db, r.id);
    await sharePosition(m.id, position(req.body));
    const cur = stepOf(r, app);
    if (ORDER.indexOf(cur) < ORDER.indexOf(to)) {
      await moveJob(db, m, r, app, to === 'arrived' && cur === 'accepted' ? ['travelling', 'arrived'] : [to], by);
    }
    return requestView(db, req, await db.prepare('SELECT * FROM requests WHERE id = ?').get(r.id), m);
  });
  res.json(out);
});

router.put('/mechanic/jobs/:id/parts', auth, async (req, res) => {
  await tx(async (db) => {
    const m = await approved(db, req.acc);
    const r = await myOpenJob(db, m, req.params.id);
    await db.prepare('UPDATE request_app SET needed_parts = ? WHERE request_id = ?').run(str(req.body?.text, 300), r.id);
  });
  res.json({ ok: true });
});

const money = (n) => Math.round(n * 100) / 100;

router.post('/mechanic/jobs/:id/complete', auth, async (req, res) => {
  const b = req.body ?? {};
  const issues = (Array.isArray(b.issues) ? b.issues : []).map((s) => str(s, 80)).filter(Boolean).slice(0, 10);
  if (!issues.length) throw invalid('Select at least one repair issue.');
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 30).map((l) => ({ name: str(l?.name, 80), qty: Number(l?.qty), unitPrice: Number(l?.unitPrice) }));
  if (items.some((l) => !l.name || !(l.qty > 0) || l.qty > 9999 || !(l.unitPrice >= 0) || l.unitPrice > 1000000)) throw invalid('Check the item names, quantities and prices.');
  const labour = Number(b.labour);
  if (!(labour >= 0) || labour > 1000000) throw invalid('Enter a valid labour charge.');
  const amount = money(items.reduce((s, l) => s + money(l.qty * l.unitPrice), 0) + labour); // totals are never taken from the phone
  if (!(amount > 0)) throw invalid('Add at least one item or a labour charge.');
  const photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, 6).map((p) => decodeDataUrl(p));
  if (photos.some((p) => !p)) throw invalid('One of the photos could not be read. Please add it again.');

  const out = await tx(async (db) => {
    const m = await approved(db, req.acc);
    const r = await myOpenJob(db, m, req.params.id);
    const app = await appRow(db, r.id);
    if (!['arrived', 'inspecting', 'repairing', 'waiting_parts'].includes(stepOf(r, app))) throw fail(409, 'Reach the breakdown location before completing the job.', 'NOT_ARRIVED');
    const now = nowIso();
    const completedAt = Number.isFinite(Date.parse(b.completedAt)) && Date.parse(b.completedAt) <= Date.now() + 5 * 60000 ? new Date(b.completedAt).toISOString() : now;
    const completion = {
      issues, otherIssue: str(b.otherIssue, 300) || undefined, description: issues.join(', '), partsUsed: str(b.partsUsed, 300),
      items, labour: money(labour), amount, completedAt, photos: [],
    };
    const timeline = app ? JSON.parse(app.timeline) : [];
    timeline.push({ status: 'completed', at: now });
    if (app) {
      await db.prepare("UPDATE request_app SET job_status = 'completed', timeline = ?, completion = ? WHERE request_id = ?").run(JSON.stringify(timeline), JSON.stringify(completion), r.id);
    }
    await db.prepare("UPDATE requests SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?").run(now, now, r.id);
    for (const p of photos) await addRequestMedia(db, r.id, 'completion', p.bytes, p);
    await addRequestEvent(db, r.id, 'completed', `Completion report: ${completion.description}. Amount charged: Rs ${amount}`, 'mechanic', m.id);
    track('mechanic_app', req.acc.id, 'service_request_completed', { request_type: app?.type ?? 'BREAKDOWN' });
    await notifyApp(db, 'mechanic', req.acc.id, 'completed', 'SaarthiMitra', `Job ${r.id} marked completed. The driver was asked to confirm and rate you.`, r.id);
    await notifyApp(db, 'driver', r.user_id, 'REQUEST', 'Service completed', `${m.name} completed request ${r.id}. Amount: Rs ${amount}. Pay the mechanic directly, then confirm and rate the service.`, r.id);
    return requestView(db, req, await db.prepare('SELECT * FROM requests WHERE id = ?').get(r.id), m);
  });
  res.json(out);
});

// Receipt numbers are issued once per job: INV-YYYYMMDD-0001...
router.post('/mechanic/jobs/:id/invoice', auth, async (req, res) => {
  const out = await tx(async (db) => {
    const m = await mechanicRow(db, req.acc);
    const r = m ? await db.prepare('SELECT * FROM requests WHERE id = ? AND mechanic_id = ?').get(req.params.id, m.id) : null;
    if (!r) throw fail(403, 'This job is not assigned to you.', 'NOT_YOURS');
    const app = await appRow(db, r.id);
    if (r.status !== 'completed' || !app?.completion) throw fail(409, 'Submit the completion report first.', 'NOT_COMPLETED');
    if (!app.invoice_number) {
      const now = new Date();
      const prefix = `INV-${now.toISOString().slice(0, 10).replace(/-/g, '')}-`;
      const last = (await db.prepare('SELECT invoice_number FROM request_app WHERE invoice_number LIKE ? ORDER BY invoice_number DESC LIMIT 1').get(`${prefix}%`))?.invoice_number;
      const number = `${prefix}${String((last ? Number(last.slice(prefix.length)) : 0) + 1).padStart(4, '0')}`;
      await db.prepare('UPDATE request_app SET invoice_number = ?, invoice_at = ? WHERE request_id = ?').run(number, now.toISOString(), r.id);
    }
    return requestView(db, req, r, m);
  });
  res.json(out);
});

/* ---------------- notifications ---------------- */

// This phone's push token (Firebase Cloud Messaging). Sent after sign-in and whenever it changes;
// removed before signing out and when the mechanic turns App notifications off.
router.post('/mechanic/push/register', auth, async (req, res) => res.json(await registerDevice('mechanic', req.acc.id, req.body)));
router.post('/mechanic/push/unregister', auth, async (req, res) => res.json(await unregisterDevice('mechanic', req.acc.id, req.body)));

router.get('/mechanic/notices', auth, async (req, res) => {
  const rows = await getDb().prepare("SELECT * FROM app_notifications WHERE actor_type = 'mechanic' AND actor_id = ? ORDER BY created_at DESC, id DESC LIMIT 30").all(req.acc.id);
  res.json(rows.map((n) => ({ id: String(n.id), mechanicId: String(req.acc.id), text: n.body, kind: n.kind, at: n.created_at, read: !!n.is_read })));
});
router.post('/mechanic/notices/read', auth, async (req, res) => {
  await getDb().prepare("UPDATE app_notifications SET is_read = 1 WHERE actor_type = 'mechanic' AND actor_id = ?").run(req.acc.id);
  res.json({ ok: true });
});

export default router;
