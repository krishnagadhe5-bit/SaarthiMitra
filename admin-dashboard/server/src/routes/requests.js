import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import {
  str, oneOf, pageParams, likeTerm, maskPhone, maskEmail, notFound, conflict, badRequest, intParam,
} from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { toPaise, MAX_JOB_RUPEES } from '../lib/money.js';
import { ACTIVE_STATUSES, UNASSIGNED_ALERT_MINUTES } from '../lib/constants.js';
import { sendStoredFile } from '../lib/storage.js';
import { distanceKm, livePosition, bestDistance } from '../lib/location.js';
import { notifyApp, notifyMechanic } from '../lib/mobile.js';

const router = Router();

export const REQUEST_STATUSES = ['pending', 'accepted', 'mechanic_assigned', 'on_the_way', 'arrived', 'in_progress', 'completed', 'cancelled'];
const ACTIVE = ['pending', 'accepted', 'mechanic_assigned', 'on_the_way', 'arrived', 'in_progress'];
const GROUPS = { active: ACTIVE, completed: ['completed'], cancelled: ['cancelled'] };

// Manual progress updates staff may make (normally these arrive from the mechanic app).
const NEXT_STATUS = {
  pending: ['accepted'],
  mechanic_assigned: ['on_the_way'],
  on_the_way: ['arrived'],
  arrived: ['in_progress'],
  in_progress: ['completed'],
};
const ASSIGNABLE = ['pending', 'accepted'];
const REASSIGNABLE = ['mechanic_assigned', 'on_the_way', 'arrived'];

const LABEL = {
  pending: 'Pending', accepted: 'Accepted', mechanic_assigned: 'Mechanic Assigned', on_the_way: 'On the Way',
  arrived: 'Arrived', in_progress: 'Service in Progress', completed: 'Completed', cancelled: 'Cancelled',
};

export { distanceKm };

function isoDate(v, name) {
  if (!v) return undefined;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) {
    throw badRequest(`${name} must be a date (YYYY-MM-DD).`);
  }
  return v;
}

router.get('/', requirePermission('requests.view'), async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const where = [];
  const params = [];

  const q = str(req.query.q, 'Search', { max: 100 });
  if (q) {
    const t = likeTerm(q);
    where.push(`(r.id ILIKE ? ESCAPE '\\' OR u.name ILIKE ? ESCAPE '\\' OR r.vehicle_number ILIKE ? ESCAPE '\\' OR m.name ILIKE ? ESCAPE '\\' OR r.address ILIKE ? ESCAPE '\\')`);
    params.push(t, t, t, t, t);
  }
  const group = oneOf(req.query.group, 'Group', ['all', 'active', 'completed', 'cancelled']) ?? 'all';
  const status = oneOf(req.query.status, 'Status', REQUEST_STATUSES);
  if (status) { where.push('r.status = ?'); params.push(status); }
  else if (group !== 'all') {
    where.push(`r.status IN (${GROUPS[group].map(() => '?').join(',')})`);
    params.push(...GROUPS[group]);
  }
  const category = str(req.query.category, 'Category', { max: 60 });
  if (category) { where.push('r.category_id = ?'); params.push(category); }
  const city = str(req.query.city, 'City', { max: 80 });
  if (city) { where.push('r.city = ?'); params.push(city); }
  const priority = oneOf(req.query.priority, 'Priority', ['normal', 'high', 'emergency']);
  if (priority) { where.push('r.priority = ?'); params.push(priority); }
  const from = isoDate(req.query.from, 'From');
  if (from) { where.push('r.created_at >= ?'); params.push(new Date(Date.parse(`${from}T00:00:00Z`) - 330 * 60000).toISOString()); } // India day: starts 18:30 UTC the day before
  const to = isoDate(req.query.to, 'To');
  if (to) { where.push('r.created_at < ?'); params.push(new Date(Date.parse(`${to}T00:00:00Z`) + 86400000 - 330 * 60000).toISOString()); }
  const unassigned = req.query.unassigned === '1';
  if (unassigned) where.push('r.mechanic_id IS NULL');
  // "Waiting too long": still no mechanic after UNASSIGNED_ALERT_MINUTES.
  const alertBefore = new Date(Date.now() - UNASSIGNED_ALERT_MINUTES * 60_000).toISOString();
  if (req.query.waiting === '1') { where.push(`r.mechanic_id IS NULL AND r.status IN ('pending','accepted') AND r.created_at < ?`); params.push(alertBefore); }

  const sort = oneOf(req.query.sort, 'Sort', ['newest', 'oldest', 'updated']) ?? 'newest';
  const order = { newest: 'r.created_at DESC', oldest: 'r.created_at ASC', updated: 'r.updated_at DESC' }[sort];

  const from_ = `FROM requests r JOIN users u ON u.id = r.user_id
    JOIN service_categories c ON c.id = r.category_id
    LEFT JOIN mechanics m ON m.id = r.mechanic_id`;
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // The four reads are independent: run them together (each used to wait for the one before it).
  const [totalRow, rows, counts, cityRows] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS n ${from_} ${whereSql}`).get(...params),
    db.prepare(`
    SELECT r.id, r.status, r.priority, r.created_at, r.updated_at, r.completed_at, r.cancelled_at,
           r.city, r.address, r.vehicle_type, r.vehicle_number, r.vehicle_model, r.is_demo,
           c.id AS category_id, c.name AS category,
           u.id AS user_id, u.name AS customer_name,
           m.id AS mechanic_id, m.name AS mechanic_name
    ${from_} ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, pageSize, offset),
    db.prepare(`SELECT
      COUNT(*) AS all_, COUNT(*) FILTER (WHERE status IN ${ACTIVE_STATUSES}) AS active,
      COUNT(*) FILTER (WHERE status = 'completed') AS completed, COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled FROM requests`).get(),
    db.prepare('SELECT DISTINCT city FROM requests WHERE city IS NOT NULL ORDER BY city').all(),
  ]);
  const total = totalRow.n;
  const items = rows.map((r) => ({ ...r, waiting_long: !r.mechanic_id && ['pending', 'accepted'].includes(r.status) && r.created_at < alertBefore }));
  const cities = cityRows.map((r) => r.city);

  res.json({
    items, total, page, pageSize,
    counts: { all: counts.all_ ?? 0, active: counts.active ?? 0, completed: counts.completed ?? 0, cancelled: counts.cancelled ?? 0 },
    filters: { cities }, unassignedAlertMinutes: UNASSIGNED_ALERT_MINUTES,
  });
});

async function loadRequest(db, id) {
  const r = await db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
  if (!r) throw notFound('Request');
  return r;
}

router.get('/:id', requirePermission('requests.view'), async (req, res) => {
  const db = getDb();
  const id = str(req.params.id, 'Request id', { required: true, max: 40 });
  const r = await loadRequest(db, id);
  const category = await db.prepare('SELECT id, name, is_emergency FROM service_categories WHERE id = ?').get(r.category_id);
  const u = await db.prepare('SELECT id, name, phone, email, city, status, blocked FROM users WHERE id = ?').get(r.user_id);
  // Staff without customer access see masked contact details.
  const canSeeContact = req.staff.permissions.includes('users.view');
  const customer = {
    ...u, blocked: !!u.blocked,
    phone: canSeeContact ? u.phone : maskPhone(u.phone),
    email: canSeeContact ? u.email : maskEmail(u.email),
    contact_masked: !canSeeContact,
  };
  const mechanic = r.mechanic_id
    ? await db.prepare('SELECT id, name, phone, business_name, city, area, lat, lng, live_lat, live_lng, availability, verification_status, location_sharing, location_updated_at FROM mechanics WHERE id = ?').get(r.mechanic_id)
    : null;
  if (mechanic) {
    const live = livePosition(mechanic);
    mechanic.location_sharing = !!mechanic.location_sharing;
    // Distance only from a shared live position; stale positions are reported as such.
    mechanic.live = live ? { fresh: live.fresh, updated_at: live.updatedAt, distance_km: distanceKm(r.lat, r.lng, live.lat, live.lng) } : null;
    delete mechanic.lat; delete mechanic.lng; delete mechanic.live_lat; delete mechanic.live_lng;
  }
  const events = await db.prepare(`
    SELECT e.id, e.status, e.note, e.actor_type, e.created_at,
      CASE e.actor_type WHEN 'staff' THEN s.name WHEN 'mechanic' THEN m.name WHEN 'customer' THEN u.name ELSE 'System' END AS actor_name
    FROM request_events e
    LEFT JOIN staff s ON e.actor_type = 'staff' AND s.id = e.actor_id
    LEFT JOIN mechanics m ON e.actor_type = 'mechanic' AND m.id = e.actor_id
    LEFT JOIN users u ON e.actor_type = 'customer' AND u.id = e.actor_id
    WHERE e.request_id = ? ORDER BY e.created_at ASC, e.id ASC`).all(id);
  const review = await db.prepare('SELECT id, rating, comment, created_at, flagged FROM reviews WHERE request_id = ?').get(id) ?? null;
  // Photos sent from the apps: the driver's photos of the problem and the mechanic's photos of the finished work.
  const photos = await db.prepare('SELECT id, kind, description, created_at FROM request_media WHERE request_id = ? ORDER BY created_at, id').all(id);

  res.json({
    request: r, category, customer, mechanic, events, review, photos,
    allowed: {
      assign: ASSIGNABLE.includes(r.status),
      reassign: REASSIGNABLE.includes(r.status),
      cancel: ACTIVE.includes(r.status),
      nextStatuses: (NEXT_STATUS[r.status] ?? []).filter((s) => !(['on_the_way'].includes(s) && !r.mechanic_id)),
      // Completing from the console needs the final amount unless the mechanic already sent a completion report.
      needsFinalAmount: !(await db.prepare('SELECT completion FROM request_app WHERE request_id = ?').get(id))?.completion,
    },
  });
});

// Mechanics who could take this request, with eligibility reasons and distance.
router.get('/:id/candidates', requirePermission('requests.manage'), async (req, res) => {
  const db = getDb();
  const r = await loadRequest(db, str(req.params.id, 'Request id', { required: true, max: 40 }));
  const rows = await db.prepare(`
    SELECT m.id, m.name, m.business_name, m.city, m.area, m.availability, m.lat, m.lng, m.service_radius_km,
      m.location_sharing, m.live_lat, m.live_lng, m.location_updated_at,
      EXISTS (SELECT 1 FROM mechanic_categories mc WHERE mc.mechanic_id = m.id AND mc.category_id = ?) AS has_category,
      (SELECT COUNT(*) FROM requests x WHERE x.mechanic_id = m.id AND x.status IN ${ACTIVE_STATUSES}) AS active_jobs,
      (SELECT ROUND(AVG(rating),1) FROM reviews rv WHERE rv.mechanic_id = m.id AND rv.flagged = 0) AS rating_avg
    FROM mechanics m WHERE m.verification_status = 'verified'`).all(r.category_id);

  const items = rows
    .filter((m) => m.id !== r.mechanic_id)
    .map((m) => {
      // Fresh live position when shared, otherwise the registered base location.
      const { km: distance, basis } = bestDistance(m, r.lat, r.lng);
      const issues = [];
      if (m.availability !== 'online') issues.push('Offline');
      if (m.active_jobs > 0) issues.push('On another job');
      return {
        id: m.id, name: m.name, business_name: m.business_name, city: m.city, area: m.area,
        availability: m.availability, active_jobs: m.active_jobs, rating_avg: m.rating_avg,
        has_category: !!m.has_category, distance_km: distance, distance_basis: basis,
        within_radius: distance != null && distance <= m.service_radius_km,
        eligible: issues.length === 0, issues,
      };
    })
    .sort((a, b) => (b.eligible - a.eligible) || (b.has_category - a.has_category)
      || ((a.distance_km ?? 1e9) - (b.distance_km ?? 1e9)))
  ;
  res.json({ items: items.slice(0, 30), eligibleCount: items.filter((c) => c.eligible).length, verifiedCount: items.length });
});

// One photo of a request, for staff who may view the request.
router.get('/:id/photos/:photoId', requirePermission('requests.view'), async (req, res) => {
  const id = str(req.params.id, 'Request id', { required: true, max: 40 });
  const photoId = str(req.params.photoId, 'Photo id', { required: true, max: 80 });
  const photo = await getDb().prepare('SELECT file_path, mime_type FROM request_media WHERE id = ? AND request_id = ?').get(photoId, id);
  if (!photo || !(await sendStoredFile(res, photo.file_path, photo.mime_type))) throw notFound('Photo');
});

async function addEvent(db, requestId, status, note, staffId) {
  await db.prepare(`INSERT INTO request_events (request_id, status, note, actor_type, actor_id, created_at)
              VALUES (?,?,?,?,?,?)`).run(requestId, status, note ?? null, 'staff', staffId, nowIso());
}

router.post('/:id/assign', requirePermission('requests.manage'), async (req, res) => {
  const id = str(req.params.id, 'Request id', { required: true, max: 40 });
  const mechanicId = intParam(req.body?.mechanicId, 'mechanic');
  const note = str(req.body?.note, 'Note', { max: 500 });

  const out = await tx(async (db) => {
    // Locked in the same order as a mechanic's own accept (mechanic, then request), so neither overwrites the other.
    await db.prepare('SELECT id FROM mechanics WHERE id = ? FOR UPDATE').get(mechanicId);
    await db.prepare('SELECT id FROM requests WHERE id = ? FOR UPDATE').get(id);
    const r = await loadRequest(db, id);
    const isReassign = REASSIGNABLE.includes(r.status);
    if (!isReassign && !ASSIGNABLE.includes(r.status)) {
      throw conflict(`A request that is "${LABEL[r.status]}" cannot be assigned.`);
    }
    if (isReassign && (!note || note.length < 5)) throw badRequest('A reason (at least 5 characters) is required to reassign.');
    if (r.mechanic_id === mechanicId) throw conflict('This mechanic is already assigned to the request.');

    const m = await db.prepare('SELECT id, name, verification_status, availability FROM mechanics WHERE id = ?').get(mechanicId);
    if (!m) throw notFound('Mechanic');
    if (m.verification_status !== 'verified') throw conflict(`${m.name} is not a verified mechanic.`);
    if (m.availability !== 'online') throw conflict(`${m.name} is offline and cannot be assigned.`);
    const busy = (await db.prepare(`SELECT COUNT(*) AS n FROM requests WHERE mechanic_id = ? AND status IN ${ACTIVE_STATUSES}`).get(mechanicId)).n;
    if (busy) throw conflict(`${m.name} is already handling another active request.`);

    const prev = r.mechanic_id ? await db.prepare('SELECT name FROM mechanics WHERE id = ?').get(r.mechanic_id) : null;
    await db.prepare("UPDATE requests SET mechanic_id = ?, status = 'mechanic_assigned', updated_at = ? WHERE id = ?")
      .run(mechanicId, nowIso(), id);
    const eventNote = isReassign
      ? `Reassigned from ${prev?.name ?? 'previous mechanic'} to ${m.name}. Reason: ${note}`
      : `Assigned to ${m.name}${note ? `. ${note}` : ''}`;
    await addEvent(db, id, 'mechanic_assigned', eventNote, req.staff.id);
    // Keep the apps in step: the job starts afresh for the new mechanic, and everyone involved is told.
    await db.prepare("UPDATE request_app SET job_status = 'accepted', timeline = '[]', cancel_locked_at = NULL WHERE request_id = ?").run(id);
    await notifyMechanic(db, mechanicId, 'accepted', `SaarthiMitra assigned request ${id} to you. Open Jobs to see it.`, id);
    if (r.mechanic_id) await notifyMechanic(db, r.mechanic_id, 'info', `Request ${id} was reassigned to another mechanic.`, id);
    if (!r.is_demo) await notifyApp(db, 'driver', r.user_id, 'REQUEST', 'Mechanic assigned', `${m.name} was assigned to your request ${id}.`, id);
    await audit(req, isReassign ? 'request.reassign' : 'request.assign', {
      entityType: 'request', entityId: id,
      summary: `${isReassign ? 'Reassigned' : 'Assigned'} request ${id} to ${m.name}`,
      details: { mechanicId, previousMechanicId: r.mechanic_id, note },
    });
    return { status: 'mechanic_assigned', mechanicId };
  });
  res.json({ ok: true, ...out });
});

/**
 * Completing a job from the console must leave an amount behind, because the driver app shows it and finance records
 * the payment against it. If the mechanic already sent a completion report it is kept as it is (the final amount cannot
 * be changed here). Otherwise staff must enter the final amount, and a minimal report marked "entered by staff" is stored.
 */
async function staffCompletion(db, r, finalAmount, note, staffId) {
  const app = await db.prepare('SELECT request_id, completion, timeline FROM request_app WHERE request_id = ?').get(r.id);
  if (app?.completion) {
    if (finalAmount != null) throw conflict('The mechanic already submitted a completion report with its own amount, which cannot be changed here.');
    return;
  }
  if (finalAmount == null) {
    throw conflict('This job has no completion report from the mechanic. Enter the final amount charged to complete it from the console.');
  }
  const amount = finalAmount / 100;
  if (amount > MAX_JOB_RUPEES) throw badRequest(`The final amount is more than the Rs ${MAX_JOB_RUPEES} limit for one job.`);
  const now = nowIso();
  const completion = {
    issues: [], description: 'Completed from the console by SaarthiMitra staff', partsUsed: '', items: [], labour: amount, amount,
    completedAt: now, photos: [], enteredByStaff: true, enteredByStaffId: staffId, staffNote: note,
  };
  if (app) {
    const timeline = JSON.parse(app.timeline || '[]');
    timeline.push({ status: 'completed', at: now });
    await db.prepare("UPDATE request_app SET job_status = 'completed', timeline = ?, completion = ? WHERE request_id = ?")
      .run(JSON.stringify(timeline), JSON.stringify(completion), r.id);
  } else {
    // A request raised in the console has no app row yet: the app views and finance read the completion from it.
    await db.prepare(`INSERT INTO request_app (request_id, user_id, client_request_id, type, category, job_status, timeline, completion)
      VALUES (?,?,?,?,?,?,?,?)`).run(r.id, r.user_id, `staff-${r.id}`, 'BREAKDOWN', 'OTHER', 'completed', JSON.stringify([{ status: 'completed', at: now }]), JSON.stringify(completion));
  }
  if (r.mechanic_id) await notifyMechanic(db, r.mechanic_id, 'completed', `Request ${r.id} was marked completed by SaarthiMitra with an amount of Rs ${amount}.`, r.id);
  if (!r.is_demo) await notifyApp(db, 'driver', r.user_id, 'REQUEST', 'Service completed', `Request ${r.id} was completed. Amount: Rs ${amount}. Pay the mechanic directly, then confirm and rate the service.`, r.id);
}

// What the driver is told when staff move a job forward in the console.
const STAFF_STEP_NOTICE = {
  accepted: ['Request received', 'SaarthiMitra is arranging help for request {id}.'],
  on_the_way: ['Mechanic on the way', 'The mechanic is on the way for request {id}.'],
  arrived: ['Mechanic arrived', 'The mechanic has arrived for request {id}.'],
  in_progress: ['Repair in progress', 'The repair for request {id} has started.'],
  completed: ['Service completed', 'Request {id} is completed. Pay the mechanic directly, then confirm and rate the service.'],
};

router.post('/:id/status', requirePermission('requests.manage'), async (req, res) => {
  const id = str(req.params.id, 'Request id', { required: true, max: 40 });
  const status = oneOf(req.body?.status, 'Status', REQUEST_STATUSES, { required: true });
  const note = str(req.body?.note, 'Note', { required: true, min: 5, max: 500 });
  const finalAmount = req.body?.finalAmount == null || req.body.finalAmount === '' ? null : toPaise(req.body.finalAmount, 'Final amount');

  await tx(async (db) => {
    const r = await loadRequest(db, id);
    if (!(NEXT_STATUS[r.status] ?? []).includes(status)) {
      throw conflict(`Cannot move a request from "${LABEL[r.status]}" to "${LABEL[status]}".`);
    }
    if (['on_the_way', 'arrived', 'in_progress', 'completed'].includes(status) && !r.mechanic_id) {
      throw conflict('Assign a mechanic first.');
    }
    if (status === 'completed') await staffCompletion(db, r, finalAmount, note, req.staff.id);
    else if (finalAmount != null) throw badRequest('A final amount is only entered when completing a request.');
    const now = nowIso();
    await db.prepare(`UPDATE requests SET status = ?, updated_at = ?,
                completed_at = CASE WHEN ? = 'completed' THEN ? ELSE completed_at END WHERE id = ?`)
      .run(status, now, status, now, id);
    await addEvent(db, id, status, `Manual update by staff: ${note}`, req.staff.id);
    const told = STAFF_STEP_NOTICE[status];
    if (told && !r.is_demo) await notifyApp(db, 'driver', r.user_id, 'REQUEST', told[0], told[1].replace('{id}', id), id);
    await audit(req, 'request.status', {
      entityType: 'request', entityId: id,
      summary: `Updated request ${id}: ${LABEL[r.status]} → ${LABEL[status]}`,
      details: { from: r.status, to: status, note },
    });
  });
  res.json({ ok: true, status });
});

router.post('/:id/cancel', requirePermission('requests.manage'), async (req, res) => {
  const id = str(req.params.id, 'Request id', { required: true, max: 40 });
  const reason = str(req.body?.reason, 'Reason', { required: true, min: 10, max: 500 });

  await tx(async (db) => {
    const r = await loadRequest(db, id);
    if (!ACTIVE.includes(r.status)) throw conflict(`A request that is "${LABEL[r.status]}" cannot be cancelled.`);
    const now = nowIso();
    await db.prepare(`UPDATE requests SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, cancelled_by = 'staff',
                updated_at = ? WHERE id = ?`).run(now, reason, now, id);
    await addEvent(db, id, 'cancelled', `Cancelled by staff. Reason: ${reason}`, req.staff.id);
    if (r.mechanic_id) await notifyMechanic(db, r.mechanic_id, 'cancelled', `Request ${id} was cancelled by SaarthiMitra.`, id);
    if (!r.is_demo) await notifyApp(db, 'driver', r.user_id, 'REQUEST', 'Request cancelled', `Your request ${id} was cancelled by SaarthiMitra. Reason: ${reason}`, id);
    await audit(req, 'request.cancel', {
      entityType: 'request', entityId: id, summary: `Cancelled request ${id}`, details: { from: r.status, reason },
    });
  });
  res.json({ ok: true, status: 'cancelled' });
});

export default router;
