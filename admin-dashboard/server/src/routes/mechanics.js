import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import {
  str, oneOf, intParam, pageParams, likeTerm, maskPhone, maskEmail, notFound, conflict, badRequest, HttpError,
} from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { ACTIVE_STATUSES } from '../lib/constants.js';
import { sendStoredFile, removeStoredFiles } from '../lib/storage.js';
import { applyPending, revertPending } from '../lib/profileChange.js';
import { notifyMechanic } from '../lib/mobile.js';

const router = Router();

export const VERIFICATION = ['pending', 'under_review', 'verified', 'rejected', 'suspended'];
// The mechanic app collects one identity document; trade certificates and garage photos are optional.
const REQUIRED_DOCS = ['id_proof'];

// action -> { from: allowed source statuses, to, permission, reasonRequired }
const TRANSITIONS = {
  start_review: { from: ['pending'], to: 'under_review', perm: 'mechanics.verify', reason: false, verb: 'Started review of' },
  approve: { from: ['pending', 'under_review'], to: 'verified', perm: 'mechanics.verify', reason: false, verb: 'Approved' },
  reject: { from: ['pending', 'under_review'], to: 'rejected', perm: 'mechanics.verify', reason: true, verb: 'Rejected' },
  suspend: { from: ['verified'], to: 'suspended', perm: 'mechanics.manage', reason: true, verb: 'Suspended' },
  reactivate: { from: ['suspended'], to: 'verified', perm: 'mechanics.manage', reason: true, verb: 'Reactivated' },
};

async function categoriesByMechanic(db, ids) {
  if (!ids.length) return new Map();
  const rows = await db.prepare(`
    SELECT mc.mechanic_id, c.id, c.name FROM mechanic_categories mc
    JOIN service_categories c ON c.id = mc.category_id
    WHERE mc.mechanic_id IN (${ids.map(() => '?').join(',')}) ORDER BY c.sort_order`).all(...ids);
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.mechanic_id)) map.set(r.mechanic_id, []);
    map.get(r.mechanic_id).push({ id: r.id, name: r.name });
  }
  return map;
}

router.get('/', requirePermission('mechanics.view'), async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const where = [];
  const params = [];

  const q = str(req.query.q, 'Search', { max: 100 });
  if (q) {
    const t = likeTerm(q);
    where.push(`(m.name ILIKE ? ESCAPE '\\' OR m.business_name ILIKE ? ESCAPE '\\' OR m.phone ILIKE ? ESCAPE '\\' OR m.area ILIKE ? ESCAPE '\\' OR CAST(m.id AS TEXT) = ?)`);
    params.push(t, t, t, t, q);
  }
  const statusList = typeof req.query.verification === 'string'
    ? req.query.verification.split(',').filter(Boolean) : [];
  statusList.forEach((s) => oneOf(s, 'Verification status', VERIFICATION));
  if (statusList.length) {
    where.push(`m.verification_status IN (${statusList.map(() => '?').join(',')})`);
    params.push(...statusList);
  }
  if (req.query.profileChange === '1') where.push('m.pending_change IS NOT NULL');
  const availability = oneOf(req.query.availability, 'Availability', ['online', 'offline']);
  if (availability) { where.push('m.availability = ?'); params.push(availability); }
  const city = str(req.query.city, 'City', { max: 80 });
  if (city) { where.push('m.city = ?'); params.push(city); }
  const category = str(req.query.category, 'Category', { max: 60 });
  if (category) {
    where.push('EXISTS (SELECT 1 FROM mechanic_categories mc WHERE mc.mechanic_id = m.id AND mc.category_id = ?)');
    params.push(category);
  }

  const sort = oneOf(req.query.sort, 'Sort', ['newest', 'oldest', 'name', 'rating', 'jobs']) ?? 'newest';
  const order = {
    newest: 'm.applied_at DESC',
    oldest: 'm.applied_at ASC',
    name: 'lower(m.name) ASC',
    rating: 'rating_avg DESC NULLS LAST, rating_count DESC',
    jobs: 'completed_jobs DESC',
  }[sort];

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM mechanics m ${whereSql}`).get(...params)).n;
  const rows = await db.prepare(`
    SELECT m.id, m.name, m.business_name, m.phone, m.email, m.city, m.area, m.verification_status,
           m.availability, (m.pending_change IS NOT NULL) AS profile_change_pending, m.applied_at, m.verified_at, m.experience_years, m.is_demo,
           (SELECT ROUND(AVG(rating), 2) FROM reviews rv WHERE rv.mechanic_id = m.id AND rv.flagged = 0) AS rating_avg,
           (SELECT COUNT(*) FROM reviews rv WHERE rv.mechanic_id = m.id AND rv.flagged = 0) AS rating_count,
           (SELECT COUNT(*) FROM requests r WHERE r.mechanic_id = m.id AND r.status = 'completed') AS completed_jobs,
           (SELECT COUNT(*) FROM requests r WHERE r.mechanic_id = m.id AND r.status IN ${ACTIVE_STATUSES}) AS active_jobs,
           (SELECT COUNT(*) FROM mechanic_documents d WHERE d.mechanic_id = m.id) AS document_count
    FROM mechanics m ${whereSql}
    ORDER BY ${order}
    LIMIT ? OFFSET ?`).all(...params, pageSize, offset);

  const cats = await categoriesByMechanic(db, rows.map((r) => r.id));
  const cities = (await db.prepare('SELECT DISTINCT city FROM mechanics ORDER BY city').all()).map((r) => r.city);
  res.json({
    items: rows.map((m) => ({
      ...m, phone: maskPhone(m.phone), email: maskEmail(m.email), categories: cats.get(m.id) ?? [],
    })),
    total, page, pageSize,
    filters: { cities },
  });
});

router.get('/verification-summary', requirePermission('mechanics.view'), async (_req, res) => {
  const rows = await getDb().prepare('SELECT verification_status AS s, COUNT(*) AS n FROM mechanics GROUP BY verification_status').all();
  const counts = Object.fromEntries(VERIFICATION.map((s) => [s, 0]));
  rows.forEach((r) => { counts[r.s] = r.n; });
  res.json({ counts });
});

router.get('/:id', requirePermission('mechanics.view'), async (req, res) => {
  const db = getDb();
  const id = intParam(req.params.id, 'mechanic id');
  const mech = await db.prepare('SELECT * FROM mechanics WHERE id = ?').get(id);
  if (!mech) throw notFound('Mechanic');

  const categories = (await categoriesByMechanic(db, [id])).get(id) ?? [];
  const documents = (await db.prepare(`SELECT id, doc_type, file_name, mime_type, uploaded_at, file_path IS NOT NULL AS has_file
    FROM mechanic_documents WHERE mechanic_id = ? ORDER BY uploaded_at`).all(id))
    .map((d) => ({ ...d, has_file: !!d.has_file }));
  const history = await db.prepare(`
    SELECT h.id, h.from_status, h.to_status, h.reason, h.created_at, s.name AS staff_name
    FROM mechanic_status_history h LEFT JOIN staff s ON s.id = h.staff_id
    WHERE h.mechanic_id = ? ORDER BY h.created_at DESC, h.id DESC`).all(id);
  const rating = await db.prepare(`
    SELECT ROUND(AVG(rating), 2) AS avg, COUNT(*) AS count,
           COUNT(*) FILTER (WHERE rating = 5) AS r5, COUNT(*) FILTER (WHERE rating = 4) AS r4, COUNT(*) FILTER (WHERE rating = 3) AS r3, COUNT(*) FILTER (WHERE rating = 2) AS r2, COUNT(*) FILTER (WHERE rating = 1) AS r1
    FROM reviews WHERE mechanic_id = ? AND flagged = 0`).get(id);
  const reviews = await db.prepare(`
    SELECT rv.id, rv.rating, rv.comment, rv.created_at, rv.request_id, rv.flagged, u.name AS customer_name
    FROM reviews rv LEFT JOIN users u ON u.id = rv.user_id
    WHERE rv.mechanic_id = ? ORDER BY rv.created_at DESC LIMIT 20`).all(id);
  const stats = await db.prepare(`
    SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'completed') AS completed, COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
           COUNT(*) FILTER (WHERE status IN ${ACTIVE_STATUSES}) AS active
    FROM requests WHERE mechanic_id = ?`).get(id);
  const requests = await db.prepare(`
    SELECT r.id, r.status, r.created_at, r.completed_at, r.city, c.name AS category
    FROM requests r JOIN service_categories c ON c.id = r.category_id
    WHERE r.mechanic_id = ? ORDER BY r.created_at DESC LIMIT 50`).all(id);

  res.json({
    mechanic: { ...mech, location_sharing: !!mech.location_sharing, pending_change: undefined },
    pendingChange: mech.pending_change ? { ...JSON.parse(mech.pending_change), at: mech.pending_change_at } : null,
    categories, documents, history, reviews,
    rating: {
      avg: rating.avg, count: rating.count,
      distribution: [5, 4, 3, 2, 1].map((s) => ({ stars: s, count: rating[`r${s}`] ?? 0 })),
    },
    stats: {
      total: stats.total ?? 0, completed: stats.completed ?? 0, cancelled: stats.cancelled ?? 0, active: stats.active ?? 0,
    },
    requests,
    requiredDocuments: REQUIRED_DOCS,
  });
});

router.post('/:id/verification', (req, res, next) => {
  const t = TRANSITIONS[req.body?.action];
  if (!t) return next(badRequest(`Action must be one of: ${Object.keys(TRANSITIONS).join(', ')}.`));
  requirePermission(t.perm)(req, res, next);
}, async (req, res) => {
  const id = intParam(req.params.id, 'mechanic id');
  const action = req.body.action;
  const t = TRANSITIONS[action];
  const reason = str(req.body?.reason, 'Reason', { required: t.reason, min: t.reason ? 10 : 0, max: 1000 });

  const out = await tx(async (db) => {
    const mech = await db.prepare('SELECT id, name, verification_status FROM mechanics WHERE id = ?').get(id);
    if (!mech) throw notFound('Mechanic');
    if (!t.from.includes(mech.verification_status)) {
      throw conflict(`Cannot ${action.replace('_', ' ')} a mechanic whose status is "${mech.verification_status.replace('_', ' ')}".`);
    }
    if (action === 'approve') {
      const have = new Set((await db.prepare('SELECT doc_type FROM mechanic_documents WHERE mechanic_id = ?').all(id)).map((d) => d.doc_type));
      const missing = REQUIRED_DOCS.filter((d) => !have.has(d));
      if (missing.length) {
        throw conflict(`Cannot approve: required documents missing (${missing.map((m) => m.replace('_', ' ')).join(', ')}).`);
      }
    }
    if (action === 'suspend') {
      const active = (await db.prepare(`SELECT COUNT(*) AS n FROM requests WHERE mechanic_id = ? AND status IN ${ACTIVE_STATUSES}`).get(id)).n;
      if (active) throw conflict(`This mechanic has ${active} active request${active > 1 ? 's' : ''}. Reassign ${active > 1 ? 'them' : 'it'} before suspending.`);
    }

    const now = nowIso();
    await db.prepare(`UPDATE mechanics SET verification_status = ?, status_reason = ?,
                verified_at = CASE WHEN ? = 'verified' AND verified_at IS NULL THEN ? ELSE verified_at END,
                availability = CASE WHEN ? = 'suspended' THEN 'offline' ELSE availability END
                WHERE id = ?`).run(t.to, reason ?? null, t.to, now, t.to, id);
    await db.prepare(`INSERT INTO mechanic_status_history (mechanic_id, from_status, to_status, reason, staff_id, created_at)
                VALUES (?,?,?,?,?,?)`).run(id, mech.verification_status, t.to, reason ?? null, req.staff.id, now);
    const appNotice = {
      approve: 'Congratulations! Your profile is approved. You can now receive requests.',
      reject: 'Your verification was rejected. See the note for the reason.',
      suspend: 'Your account was suspended. See the note for the reason.',
      reactivate: 'Your account is active again. You can receive requests.',
    }[action];
    if (appNotice) await notifyMechanic(db, id, 'account', appNotice);
    await audit(req, `mechanic.${action}`, {
      entityType: 'mechanic', entityId: id,
      summary: `${t.verb} mechanic ${mech.name}`,
      details: { from: mech.verification_status, to: t.to, reason },
    });
    return { status: t.to };
  });
  res.json({ ok: true, ...out });
});

// Name, garage, city or ID changed in the app after approval: staff apply it (the verified details change) or
// turn it down (the app's details go back to the verified ones). Either way the mechanic is told.
router.post('/:id/profile-change', requirePermission('mechanics.verify'), async (req, res) => {
  const id = intParam(req.params.id, 'mechanic id');
  const action = oneOf(req.body?.action, 'Action', ['approve', 'reject'], { required: true });
  const out = await tx(async (db) => {
    const m = await db.prepare('SELECT * FROM mechanics WHERE id = ?').get(id);
    if (!m) throw notFound('Mechanic');
    const acc = await db.prepare('SELECT * FROM mechanic_accounts WHERE mechanic_id = ?').get(id);
    if (!m.pending_change || !acc) throw conflict('This mechanic has no profile change waiting.');
    const data = JSON.parse(acc.data);
    const done = action === 'approve' ? await applyPending(db, acc, data, m) : await revertPending(db, acc, data, m);
    await notifyMechanic(db, id, 'account', action === 'approve'
      ? 'Your profile changes were approved. They are now shown to drivers.'
      : 'Your profile changes were not approved. Your verified details stay as they were.');
    await audit(req, `mechanic.profile_change_${action}`, {
      entityType: 'mechanic', entityId: id, summary: `${action === 'approve' ? 'Approved' : 'Turned down'} profile change of mechanic ${m.name}`,
      details: done.applied ?? done.reverted,
    });
    return done.gone;
  });
  await removeStoredFiles(out); // only after the change is committed
  res.json({ ok: true });
});

// The new ID the mechanic sent, for staff to look at before approving a change.
router.get('/:id/pending-id-file', requirePermission('mechanics.verify'), async (req, res) => {
  const id = intParam(req.params.id, 'mechanic id');
  const acc = await getDb().prepare('SELECT a.data FROM mechanic_accounts a JOIN mechanics m ON m.id = a.mechanic_id WHERE m.id = ? AND m.pending_change IS NOT NULL').get(id);
  const ref = acc ? JSON.parse(acc.data).documents?.idProof?.file : null;
  const f = typeof ref === 'string' ? await getDb().prepare("SELECT file_path, mime_type FROM app_files WHERE id = ? AND actor_type = 'mechanic'").get(ref.replace(/^file:/, '')) : null;
  if (!f || !(await sendStoredFile(res, f.file_path, f.mime_type, 'private, no-store'))) throw notFound('Pending ID');
  await audit(req, 'mechanic.document_view', { entityType: 'mechanic', entityId: id, summary: 'Viewed a new ID waiting for approval', details: {} });
});

// Serve a submitted document. Only rows with a stored file can be opened;
// metadata-only rows (such as demo data) return a clear 404.
router.get('/:id/documents/:docId/file', requirePermission('mechanics.verify'), async (req, res) => {
  const id = intParam(req.params.id, 'mechanic id');
  const docId = intParam(req.params.docId, 'document id');
  const doc = await getDb().prepare('SELECT * FROM mechanic_documents WHERE id = ? AND mechanic_id = ?').get(docId, id);
  if (!doc) throw notFound('Document');
  if (!doc.file_path) throw new HttpError(404, 'No file is stored for this document (metadata only).', 'no_file');
  if (!(await sendStoredFile(res, doc.file_path, doc.mime_type, 'private, no-store'))) throw new HttpError(404, 'Document file is missing from storage.', 'no_file');
  await audit(req, 'mechanic.document_view', {
    entityType: 'mechanic', entityId: id, summary: `Viewed document "${doc.file_name}"`, details: { docId },
  });
});

export default router;
