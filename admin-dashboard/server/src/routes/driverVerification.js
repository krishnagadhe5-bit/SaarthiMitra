// Driver verification: staff review the driving licence and the truck documents (RC) that
// truck drivers submit from the driver app, and approve or reject each one.
//
// The driver app keeps these inside JSON: the licence and its status in driver_profiles.data
// (kyc, licence, documents) and each truck's RC in driver_trucks.data (rcFileId, verificationStatus).
// Statuses are the app's own: NOT_SUBMITTED, PENDING_VERIFICATION, VERIFIED, REJECTED, RESUBMISSION_REQUIRED.
// Every decision is kept in driver_verification_history and the audit log, and the driver is notified.
import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str, oneOf, intParam, pageParams, likeTerm, maskPhone, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { sendStoredFile } from '../lib/storage.js';
import { notifyApp } from '../lib/mobile.js';
import { istDay } from '../lib/range.js';

const router = Router();

export const TABS = ['pending', 'rejected', 'verified'];
const PENDING = 'PENDING_VERIFICATION';

// SQL pieces over the JSON the driver app stores.
const LICENCE = "(p.data::jsonb #>> '{kyc,status}')";
const truckIn = (status) => `EXISTS (SELECT 1 FROM driver_trucks t WHERE t.user_id = u.id AND (t.data::jsonb ->> 'verificationStatus') = '${status}')`;
const IS_PENDING = `(${LICENCE} = '${PENDING}' OR ${truckIn(PENDING)})`;
const IS_REJECTED = `(${LICENCE} = 'REJECTED' OR ${truckIn('REJECTED')})`;
const IS_VERIFIED = `(${LICENCE} = 'VERIFIED' OR ${truckIn('VERIFIED')})`;
// A driver is in exactly one tab: anything waiting comes first, then anything rejected.
const TAB_SQL = {
  pending: IS_PENDING,
  rejected: `NOT ${IS_PENDING} AND ${IS_REJECTED}`,
  verified: `NOT ${IS_PENDING} AND NOT ${IS_REJECTED} AND ${IS_VERIFIED}`,
};
// When the driver sent the oldest item still waiting (older records have no time: their sign-up time is used).
const SUBMITTED = `COALESCE(p.data::jsonb #>> '{kyc,submittedAt}', u.registered_at)`;

router.get('/summary', requirePermission('users.view'), async (_req, res) => {
  const db = getDb();
  const counts = {};
  for (const tab of TABS) {
    counts[tab] = (await db.prepare(`SELECT COUNT(*) AS n FROM users u JOIN driver_profiles p ON p.user_id = u.id WHERE u.is_demo = 0 AND ${TAB_SQL[tab]}`).get()).n;
  }
  res.json({ counts });
});

router.get('/', requirePermission('users.view'), async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const tab = oneOf(req.query.tab, 'Tab', TABS) ?? 'pending';
  const where = ['u.is_demo = 0', TAB_SQL[tab]];
  const params = [];
  const q = str(req.query.q, 'Search', { max: 100 });
  if (q) {
    const t = likeTerm(q);
    where.push(`(u.name ILIKE ? ESCAPE '\\' OR u.phone ILIKE ? ESCAPE '\\' OR u.vehicle_number ILIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM driver_trucks t WHERE t.user_id = u.id AND t.reg_number ILIKE ? ESCAPE '\\') OR CAST(u.id AS TEXT) = ?)`);
    params.push(t, t, t, t, q);
  }
  const whereSql = where.join(' AND ');
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM users u JOIN driver_profiles p ON p.user_id = u.id WHERE ${whereSql}`).get(...params)).n;
  const rows = await db.prepare(`
    SELECT u.id, u.name, u.phone, u.city, u.registered_at, ${LICENCE} AS licence_status, ${SUBMITTED} AS submitted_at,
           (SELECT COUNT(*) FROM driver_trucks t WHERE t.user_id = u.id) AS truck_count,
           (SELECT COUNT(*) FROM driver_trucks t WHERE t.user_id = u.id AND (t.data::jsonb ->> 'verificationStatus') = '${PENDING}') AS trucks_pending,
           (SELECT COUNT(*) FROM driver_trucks t WHERE t.user_id = u.id AND (t.data::jsonb ->> 'verificationStatus') = 'VERIFIED') AS trucks_verified,
           (SELECT COUNT(*) FROM driver_trucks t WHERE t.user_id = u.id AND (t.data::jsonb ->> 'verificationStatus') = 'REJECTED') AS trucks_rejected
    FROM users u JOIN driver_profiles p ON p.user_id = u.id
    WHERE ${whereSql}
    ORDER BY ${tab === 'pending' ? 'submitted_at ASC' : 'submitted_at DESC'}, u.id
    LIMIT ? OFFSET ?`).all(...params, pageSize, offset);
  res.json({ items: rows.map((r) => ({ ...r, phone: maskPhone(r.phone) })), total, page, pageSize });
});

/** Everything staff need to decide: the driver, the licence with its photos, each truck with its RC. */
router.get('/:userId', requirePermission('users.view'), async (req, res) => {
  const db = getDb();
  const userId = intParam(req.params.userId, 'driver id');
  const u = await db.prepare('SELECT id, name, phone, email, city, status, blocked, registered_at FROM users WHERE id = ? AND is_demo = 0').get(userId);
  const profile = u && await db.prepare('SELECT data FROM driver_profiles WHERE user_id = ?').get(userId);
  if (!profile) throw notFound('Driver');
  const d = JSON.parse(profile.data);
  const files = new Map((await db.prepare("SELECT id, mime_type, created_at FROM app_files WHERE actor_type = 'driver' AND actor_id = ?").all(userId)).map((f) => [f.id, f]));
  const fileOf = (id) => (id && files.has(id) ? { id, mime: files.get(id).mime_type, uploadedAt: files.get(id).created_at } : null);
  const trucks = (await db.prepare('SELECT * FROM driver_trucks WHERE user_id = ? ORDER BY is_primary DESC, created_at').all(userId)).map((t) => {
    const x = JSON.parse(t.data);
    return {
      id: t.id, registrationNumber: t.reg_number, isPrimary: !!t.is_primary, manufacturer: x.manufacturer, model: x.model, truckType: x.truckType,
      axles: x.axles, fuelType: x.fuelType, status: x.verificationStatus ?? 'NOT_SUBMITTED', remarks: x.verificationRemarks ?? null,
      rc: fileOf(x.rcFileId), photo: fileOf(x.photoFileId), addedAt: t.created_at,
    };
  });
  const history = await db.prepare(`SELECT h.id, h.subject, h.truck_reg, h.from_status, h.to_status, h.reason, h.created_at, s.name AS staff_name
    FROM driver_verification_history h LEFT JOIN staff s ON s.id = h.staff_id WHERE h.user_id = ? ORDER BY h.created_at DESC, h.id DESC`).all(userId);
  res.json({
    driver: { ...u, blocked: !!u.blocked, photo: fileOf(d.photoFileId) },
    licence: {
      ...d.licence, status: d.kyc?.status ?? 'NOT_SUBMITTED', remarks: d.kyc?.remarks ?? null, submittedAt: d.kyc?.submittedAt ?? null,
      expired: !!d.licence?.expiryDate && d.licence.expiryDate < new Date().toISOString().slice(0, 10),
      documents: (d.documents ?? []).map((x) => ({ docType: x.docType, file: fileOf(x.id) })).filter((x) => x.file),
    },
    trucks, history,
  });
});

// One of the driver's uploaded files (licence, RC, truck or profile photo). Opening a document is audited.
router.get('/:userId/files/:fileId', requirePermission('users.view', 'drivers.verify'), async (req, res) => {
  const userId = intParam(req.params.userId, 'driver id');
  const fileId = str(req.params.fileId, 'File id', { required: true, max: 80 });
  const f = await getDb().prepare("SELECT file_path, mime_type FROM app_files WHERE id = ? AND actor_type = 'driver' AND actor_id = ?").get(fileId, userId);
  if (!f) throw notFound('File');
  await audit(req, 'driver.document_view', { entityType: 'user', entityId: userId, summary: 'Viewed a driver document', details: { fileId } });
  if (!(await sendStoredFile(res, f.file_path, f.mime_type, 'private, no-store'))) throw notFound('File');
});

/** approve -> VERIFIED, reject -> REJECTED (a reason of at least 10 characters is required). */
function decision(body) {
  const action = oneOf(body?.action, 'Action', ['approve', 'reject'], { required: true });
  const reason = str(body?.reason, 'Reason', { required: action === 'reject', min: action === 'reject' ? 10 : 0, max: 500 }) ?? null;
  return { action, reason, to: action === 'approve' ? 'VERIFIED' : 'REJECTED' };
}

async function record(db, req, userId, subject, truckReg, from, to, reason) {
  await db.prepare(`INSERT INTO driver_verification_history (user_id, subject, truck_reg, from_status, to_status, reason, staff_id, created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(userId, subject, truckReg, from, to, reason, req.staff.id, nowIso());
}

router.post('/:userId/licence', requirePermission('users.view', 'drivers.verify'), async (req, res) => {
  const userId = intParam(req.params.userId, 'driver id');
  const { action, reason, to } = decision(req.body);
  const out = await tx(async (db) => {
    const u = await db.prepare('SELECT id, name FROM users WHERE id = ? AND is_demo = 0').get(userId);
    const row = u && await db.prepare('SELECT data FROM driver_profiles WHERE user_id = ?').get(userId);
    if (!row) throw notFound('Driver');
    const d = JSON.parse(row.data);
    const from = d.kyc?.status ?? 'NOT_SUBMITTED';
    if (from !== PENDING) throw conflict('This licence is not waiting for review. The driver may have changed it; reload the page.');
    if (action === 'approve') {
      if (!d.licence?.number || !d.licence?.expiryDate) throw badRequest('The licence number or expiry date is missing, so it cannot be approved.');
      if (d.licence.expiryDate < istDay(nowIso())) throw badRequest(`This licence expired on ${d.licence.expiryDate}, so it cannot be approved. Reject it and ask the driver for a valid licence.`);
      if (!(d.documents ?? []).some((x) => x.docType === 'LICENCE_FRONT')) throw badRequest('There is no licence photo, so it cannot be approved.');
    }
    const now = nowIso();
    d.kyc = { ...d.kyc, status: to, remarks: action === 'approve' ? (reason ?? 'Approved by the SaarthiMitra team.') : reason, reviewedAt: now };
    await db.prepare('UPDATE driver_profiles SET data = ? WHERE user_id = ?').run(JSON.stringify(d), userId);
    await record(db, req, userId, 'licence', null, from, to, reason);
    await notifyApp(db, 'driver', userId, 'ACCOUNT', action === 'approve' ? 'Licence verified' : 'Licence not approved',
      action === 'approve' ? 'Your driving licence has been verified by SaarthiMitra.' : `Your driving licence was not approved. Reason: ${reason}`);
    await audit(req, `driver.licence_${action}`, { entityType: 'user', entityId: userId, summary: `${action === 'approve' ? 'Approved' : 'Rejected'} the driving licence of ${u.name}`, details: { from, to, reason } });
    return { status: to };
  });
  res.json({ ok: true, ...out });
});

router.post('/:userId/trucks/:truckId', requirePermission('users.view', 'drivers.verify'), async (req, res) => {
  const userId = intParam(req.params.userId, 'driver id');
  const truckId = str(req.params.truckId, 'Truck id', { required: true, max: 60 });
  const { action, reason, to } = decision(req.body);
  const out = await tx(async (db) => {
    const u = await db.prepare('SELECT id, name FROM users WHERE id = ? AND is_demo = 0').get(userId);
    const row = u && await db.prepare('SELECT * FROM driver_trucks WHERE id = ? AND user_id = ?').get(truckId, userId);
    if (!row) throw notFound('Truck');
    const d = JSON.parse(row.data);
    const from = d.verificationStatus ?? 'NOT_SUBMITTED';
    if (from !== PENDING) throw conflict('These truck documents are not waiting for review. The driver may have changed them; reload the page.');
    if (action === 'approve' && !d.rcFileId) throw badRequest('There is no RC document, so this truck cannot be approved.');
    d.verificationStatus = to;
    d.verificationRemarks = reason;
    d.reviewedAt = nowIso();
    await db.prepare('UPDATE driver_trucks SET data = ? WHERE id = ?').run(JSON.stringify(d), row.id);
    await record(db, req, userId, 'truck', row.reg_number, from, to, reason);
    await notifyApp(db, 'driver', userId, 'ACCOUNT', action === 'approve' ? 'Truck verified' : 'Truck documents not approved',
      action === 'approve' ? `The documents of your truck ${row.reg_number} have been verified by SaarthiMitra.`
        : `The documents of your truck ${row.reg_number} were not approved. Reason: ${reason}`);
    await audit(req, `driver.truck_${action}`, { entityType: 'user', entityId: userId, summary: `${action === 'approve' ? 'Approved' : 'Rejected'} the documents of truck ${row.reg_number} (${u.name})`, details: { truckId: row.id, from, to, reason } });
    return { status: to };
  });
  res.json({ ok: true, ...out });
});

export default router;
