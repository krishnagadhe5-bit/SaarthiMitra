import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import {
  str, oneOf, intParam, pageParams, likeTerm, maskPhone, maskEmail, notFound, conflict, badRequest,
} from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { notifyApp } from '../lib/mobile.js';
import { can } from '../lib/rbac.js';

const router = Router();

export const CATEGORIES = {
  complaint: {
    mechanic_issue: 'Mechanic-related issue', service_delay: 'Service delay', payment: 'Payment issue',
    service_quality: 'Service quality', general: 'General complaint',
  },
  support: {
    account: 'Account & login', app_issue: 'App problem', request_help: 'Help with a request',
    feedback: 'Feedback or suggestion', other: 'Other',
  },
};
export const TICKET_STATUSES = ['open', 'in_progress', 'waiting', 'resolved', 'closed'];
const OPEN_SET = ['open', 'in_progress', 'waiting'];
const LABEL = { open: 'Open', in_progress: 'In Progress', waiting: 'Waiting for Response', resolved: 'Resolved', closed: 'Closed' };
const TRANSITIONS = {
  open: ['in_progress', 'waiting', 'resolved', 'closed'],
  in_progress: ['waiting', 'resolved', 'closed'],
  waiting: ['in_progress', 'resolved', 'closed'],
  resolved: ['closed', 'in_progress'],
  closed: ['in_progress'],
};
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

async function addActivity(db, ticketId, kind, body, staffId) {
  await db.prepare('INSERT INTO ticket_activity (ticket_id, kind, body, staff_id, created_at) VALUES (?,?,?,?,?)')
    .run(ticketId, kind, body ?? null, staffId ?? null, nowIso());
}
async function touch(db, id) { await db.prepare('UPDATE support_tickets SET updated_at = ? WHERE id = ?').run(nowIso(), id); }
async function loadTicket(db, id) {
  const t = await db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id);
  if (!t) throw notFound('Ticket');
  return t;
}
const ticketId = (req) => str(req.params.id, 'Ticket id', { required: true, max: 40 });

router.get('/meta', requirePermission('support.view'), async (_req, res) => {
  const assignees = (await getDb().prepare("SELECT id, name, role FROM staff WHERE status = 'active' ORDER BY name").all())
    .filter((s) => can(s.role, 'support.view'));
  res.json({ categories: CATEGORIES, statuses: LABEL, assignees });
});

router.get('/tickets', requirePermission('support.view'), async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const where = [];
  const params = [];
  const type = oneOf(req.query.type, 'Type', ['complaint', 'support']);
  if (type) { where.push('t.type = ?'); params.push(type); }
  const q = str(req.query.q, 'Search', { max: 100 });
  if (q) {
    const l = likeTerm(q);
    where.push(`(t.id ILIKE ? ESCAPE '\\' OR t.subject ILIKE ? ESCAPE '\\' OR u.name ILIKE ? ESCAPE '\\' OR u.phone ILIKE ? ESCAPE '\\' OR t.request_id ILIKE ? ESCAPE '\\')`);
    params.push(l, l, l, l, l);
  }
  const status = oneOf(req.query.status, 'Status', [...TICKET_STATUSES, 'unresolved']);
  if (status === 'unresolved') where.push(`t.status IN ('open','in_progress','waiting')`);
  else if (status) { where.push('t.status = ?'); params.push(status); }
  const category = str(req.query.category, 'Category', { max: 40 });
  if (category) { where.push('t.category = ?'); params.push(category); }
  const priority = oneOf(req.query.priority, 'Priority', PRIORITIES);
  if (priority) { where.push('t.priority = ?'); params.push(priority); }
  const assigned = str(req.query.assigned, 'Assigned', { max: 20 });
  if (assigned === 'me') { where.push('t.assigned_to = ?'); params.push(req.staff.id); }
  else if (assigned === 'unassigned') where.push('t.assigned_to IS NULL');
  else if (assigned) { where.push('t.assigned_to = ?'); params.push(intParam(assigned, 'assignee')); }
  if (req.query.userId) { where.push('t.user_id = ?'); params.push(intParam(req.query.userId, 'user')); }
  if (req.query.requestId) { where.push('t.request_id = ?'); params.push(str(req.query.requestId, 'Request', { max: 40 })); }

  const sort = oneOf(req.query.sort, 'Sort', ['newest', 'oldest', 'updated', 'priority']) ?? 'newest';
  const order = {
    newest: 't.created_at DESC', oldest: 't.created_at ASC', updated: 't.updated_at DESC',
    priority: "CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, t.created_at ASC",
  }[sort];
  const from = 'FROM support_tickets t JOIN users u ON u.id = t.user_id LEFT JOIN staff s ON s.id = t.assigned_to';
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.prepare(`SELECT COUNT(*) AS n ${from} ${whereSql}`).get(...params)).n;
  const items = await db.prepare(`
    SELECT t.id, t.type, t.category, t.subject, t.status, t.priority, t.channel, t.request_id, t.created_at, t.updated_at,
           t.resolved_at, t.is_demo, u.id AS user_id, u.name AS customer_name, s.id AS assignee_id, s.name AS assignee_name
    ${from} ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, pageSize, offset);

  const countRows = await db.prepare(`SELECT status, COUNT(*) AS n FROM support_tickets ${type ? 'WHERE type = ?' : ''} GROUP BY status`)
    .all(...(type ? [type] : []));
  const counts = Object.fromEntries(TICKET_STATUSES.map((s) => [s, 0]));
  countRows.forEach((r) => { counts[r.status] = r.n; });
  counts.unresolved = counts.open + counts.in_progress + counts.waiting;
  res.json({ items, total, page, pageSize, counts });
});

router.get('/tickets/:id', requirePermission('support.view'), async (req, res) => {
  const db = getDb();
  const t = await loadTicket(db, ticketId(req));
  const u = await db.prepare('SELECT id, name, phone, email, city, status, blocked FROM users WHERE id = ?').get(t.user_id);
  const seeContact = req.staff.permissions.includes('users.view');
  const customer = {
    ...u, blocked: !!u.blocked, contact_masked: !seeContact,
    phone: seeContact ? u.phone : maskPhone(u.phone), email: seeContact ? u.email : maskEmail(u.email),
  };
  const request = t.request_id && req.staff.permissions.includes('requests.view')
    ? await db.prepare(`SELECT r.id, r.status, r.created_at, r.city, c.name AS category, m.name AS mechanic_name, m.id AS mechanic_id
        FROM requests r JOIN service_categories c ON c.id = r.category_id LEFT JOIN mechanics m ON m.id = r.mechanic_id
        WHERE r.id = ?`).get(t.request_id) ?? null
    : null;
  const mechanic = t.mechanic_id ? await db.prepare('SELECT id, name, business_name, verification_status FROM mechanics WHERE id = ?').get(t.mechanic_id) : null;
  const activity = await db.prepare(`SELECT a.id, a.kind, a.body, a.created_at, s.name AS staff_name
    FROM ticket_activity a LEFT JOIN staff s ON s.id = a.staff_id WHERE a.ticket_id = ? ORDER BY a.created_at ASC, a.id ASC`).all(t.id);
  const assignee = t.assigned_to ? await db.prepare('SELECT id, name FROM staff WHERE id = ?').get(t.assigned_to) : null;
  res.json({
    ticket: { ...t, category_label: CATEGORIES[t.type]?.[t.category] ?? t.category },
    customer, request, mechanic, activity, assignee,
    allowed: { transitions: TRANSITIONS[t.status] ?? [] },
  });
});

router.post('/tickets', requirePermission('support.manage'), async (req, res) => {
  const b = req.body ?? {};
  const type = oneOf(b.type, 'Type', ['complaint', 'support'], { required: true });
  const category = oneOf(b.category, 'Category', Object.keys(CATEGORIES[type]), { required: true });
  const subject = str(b.subject, 'Subject', { required: true, min: 5, max: 140 });
  const description = str(b.description, 'Description', { required: true, min: 10, max: 4000 });
  const priority = oneOf(b.priority, 'Priority', PRIORITIES) ?? 'normal';
  const channel = oneOf(b.channel, 'Channel', ['phone', 'email', 'staff']) ?? 'phone';
  const userId = intParam(b.userId, 'customer');
  const requestId = str(b.requestId, 'Request', { max: 40 });

  const id = await tx(async (db) => {
    const customer = await db.prepare('SELECT is_demo FROM users WHERE id = ?').get(userId);
    if (!customer) throw notFound('Customer');
    let mechanicId = null;
    if (requestId) {
      const r = await db.prepare('SELECT user_id, mechanic_id FROM requests WHERE id = ?').get(requestId);
      if (!r) throw notFound('Request');
      if (r.user_id !== userId) throw badRequest('That request belongs to a different customer.');
      mechanicId = r.mechanic_id;
    }
    const last = (await db.prepare("SELECT id FROM support_tickets ORDER BY id DESC LIMIT 1").get())?.id;
    const next = `SM-T-${String((last ? Number(last.slice(5)) : 0) + 1).padStart(6, '0')}`;
    const now = nowIso();
    await db.prepare(`INSERT INTO support_tickets (id, type, category, subject, description, user_id, request_id, mechanic_id,
      priority, channel, created_by, created_at, updated_at, is_demo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      // A ticket about a demo customer is demo data too, so demo resets stay consistent.
      .run(next, type, category, subject, description, userId, requestId ?? null, mechanicId, priority, channel, req.staff.id, now, now, customer.is_demo);
    await addActivity(db, next, 'created', `Logged by staff via ${channel}`, req.staff.id);
    await audit(req, 'ticket.create', { entityType: 'ticket', entityId: next, summary: `Created ${type} ${next}: ${subject}` });
    return next;
  });
  res.status(201).json({ ok: true, id });
});

router.post('/tickets/:id/assign', requirePermission('support.manage'), async (req, res) => {
  const id = ticketId(req);
  const staffId = req.body?.staffId == null ? null : intParam(req.body.staffId, 'staff member');
  await tx(async (db) => {
    const t = await loadTicket(db, id);
    if (t.assigned_to === staffId) throw conflict('Ticket already has that assignee.');
    let name = 'Unassigned';
    if (staffId) {
      const s = await db.prepare("SELECT id, name, role FROM staff WHERE id = ? AND status = 'active'").get(staffId);
      if (!s) throw notFound('Active staff member');
      if (!can(s.role, 'support.view')) throw badRequest(`${s.name}'s role can't work on support tickets.`);
      name = s.name;
    }
    await db.prepare('UPDATE support_tickets SET assigned_to = ? WHERE id = ?').run(staffId, id);
    await touch(db, id);
    await addActivity(db, id, 'assignment', staffId ? `Assigned to ${name}` : 'Unassigned', req.staff.id);
    await audit(req, 'ticket.assign', { entityType: 'ticket', entityId: id, summary: `${staffId ? `Assigned ${id} to ${name}` : `Unassigned ${id}`}` });
  });
  res.json({ ok: true });
});

router.post('/tickets/:id/notes', requirePermission('support.manage'), async (req, res) => {
  const id = ticketId(req);
  const body = str(req.body?.body, 'Note', { required: true, min: 2, max: 4000 });
  await tx(async (db) => {
    await loadTicket(db, id);
    await addActivity(db, id, 'note', body, req.staff.id);
    await touch(db, id);
    await audit(req, 'ticket.note', { entityType: 'ticket', entityId: id, summary: `Added internal note to ${id}` });
  });
  res.status(201).json({ ok: true });
});

router.post('/tickets/:id/status', requirePermission('support.manage'), async (req, res) => {
  const id = ticketId(req);
  const status = oneOf(req.body?.status, 'Status', TICKET_STATUSES, { required: true });
  const note = str(req.body?.note, 'Note', { max: 4000 });
  await tx(async (db) => {
    const t = await loadTicket(db, id);
    if (!(TRANSITIONS[t.status] ?? []).includes(status)) {
      throw conflict(`Can't move a ticket from "${LABEL[t.status]}" to "${LABEL[status]}".`);
    }
    if (status === 'resolved' && (!note || note.length < 10)) throw badRequest('Describe the resolution (at least 10 characters).');
    const reopening = ['resolved', 'closed'].includes(t.status);
    if ((reopening || (status === 'closed' && t.status !== 'resolved')) && (!note || note.length < 5)) {
      throw badRequest(reopening ? 'Give a reason for reopening (at least 5 characters).' : 'Give a reason for closing without resolution (at least 5 characters).');
    }
    const now = nowIso();
    await db.prepare(`UPDATE support_tickets SET status = ?, updated_at = ?,
      resolution = CASE WHEN ? = 'resolved' THEN ? ELSE resolution END,
      resolved_at = CASE WHEN ? = 'resolved' THEN ? WHEN ? = 'in_progress' THEN NULL ELSE resolved_at END
      WHERE id = ?`).run(status, now, status, note ?? null, status, now, status, id);
    await addActivity(db, id, 'status', `${LABEL[t.status]} → ${LABEL[status]}${note ? `: ${note}` : ''}`, req.staff.id);
    // The driver app has no ticket screen, so tell the driver through its notification list (the resolution note stays internal).
    if (status === 'resolved' && !t.is_demo) await notifyApp(db, 'driver', t.user_id, 'ACCOUNT', 'Support ticket resolved', `Your support ticket ${id} (${t.subject}) has been resolved.`);
    await audit(req, 'ticket.status', { entityType: 'ticket', entityId: id, summary: `${id}: ${LABEL[t.status]} → ${LABEL[status]}`, details: { note } });
  });
  res.json({ ok: true, status });
});

router.post('/tickets/:id/priority', requirePermission('support.manage'), async (req, res) => {
  const id = ticketId(req);
  const priority = oneOf(req.body?.priority, 'Priority', PRIORITIES, { required: true });
  await tx(async (db) => {
    const t = await loadTicket(db, id);
    if (t.priority === priority) throw conflict('Ticket already has that priority.');
    if (!OPEN_SET.includes(t.status)) throw conflict('Priority can only change on unresolved tickets.');
    await db.prepare('UPDATE support_tickets SET priority = ? WHERE id = ?').run(priority, id);
    await touch(db, id);
    await addActivity(db, id, 'status', `Priority ${t.priority} → ${priority}`, req.staff.id);
    await audit(req, 'ticket.priority', { entityType: 'ticket', entityId: id, summary: `${id}: priority ${t.priority} → ${priority}` });
  });
  res.json({ ok: true });
});

export default router;
