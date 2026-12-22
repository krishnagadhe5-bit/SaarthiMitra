import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str, oneOf, intParam, pageParams, notFound, badRequest, HttpError } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { ACTIVE_STATUSES } from '../lib/constants.js';
import { pushConfigured, pushTo, CHANNEL } from '../lib/push.js';

const router = Router();
router.use(requirePermission('notifications.send'));

// Announcements are always added to the apps' in-app lists, and also sent as push notifications through
// Firebase Cloud Messaging when it is connected (see lib/push.js). Without Firebase a recipient is 'sent' (in the
// app's list); with it, 'awaiting_provider' until Firebase answers.
export const providerConfigured = pushConfigured;

const mechanicAccounts = async (db, mechanicIds) => (mechanicIds.length
  ? await db.prepare(`SELECT id, mechanic_id FROM mechanic_accounts WHERE mechanic_id IN (${mechanicIds.map(() => '?').join(',')})`).all(...mechanicIds)
  : []);

/** Adds the announcement to the apps' in-app lists. This needs no push provider, so it always happens. */
async function addToAppLists(db, title, body, userIds, mechanicIds) {
  const now = nowIso();
  const note = db.prepare('INSERT INTO app_notifications (actor_type, actor_id, kind, title, body, created_at) VALUES (?,?,?,?,?,?)');
  for (const u of userIds) await note.run('driver', u, 'ANNOUNCEMENT', title, body, now);
  for (const a of await mechanicAccounts(db, mechanicIds)) await note.run('mechanic', a.id, 'info', title, `${title}: ${body}`, now);
}

/**
 * Sends a stored announcement as a push notification (it is already in the in-app lists). A recipient is 'sent' when Firebase accepted the message for at
 * least one of their phones, and 'failed' when they have no phone registered or Firebase refused it.
 */
async function deliver(id, kind, title, body, userIds, mechanicIds) {
  const db = getDb();
  const accounts = await mechanicAccounts(db, mechanicIds);
  const message = { title, body, data: { type: 'announcement' }, channel: kind === 'emergency' ? CHANNEL.sos : CHANNEL.updates };
  const drivers = await pushTo('driver', userIds, message);
  const mechanics = await pushTo('mechanic', accounts.map((a) => a.id), message);
  const mark = db.prepare('UPDATE notification_recipients SET status = ?, updated_at = ? WHERE notification_id = ? AND recipient_type = ? AND recipient_id = ?');
  for (const u of userIds) await mark.run(drivers.has(u) ? 'sent' : 'failed', nowIso(), id, 'user', u);
  const accountOf = new Map(accounts.map((a) => [a.mechanic_id, a.id]));
  for (const m of mechanicIds) await mark.run(mechanics.has(accountOf.get(m)) ? 'sent' : 'failed', nowIso(), id, 'mechanic', m);
}

const AUDIENCES = {
  all_users: 'All active customers',
  all_mechanics: 'All verified mechanics',
  everyone: 'All customers and verified mechanics',
  city_users: 'Customers in a city',
  city_mechanics: 'Verified mechanics in a city',
  online_mechanics: 'Mechanics online now',
  users_active_requests: 'Customers with an active request',
  specific_users: 'Specific customers',
};

async function resolveAudience(db, input) {
  const type = oneOf(input?.type, 'Audience', Object.keys(AUDIENCES), { required: true });
  const USERS = "SELECT id FROM users WHERE status = 'active' AND blocked = 0";
  const MECHS = "SELECT id FROM mechanics WHERE verification_status = 'verified'";
  const ids = async (sql, ...p) => (await db.prepare(sql).all(...p)).map((r) => r.id);
  let users = [], mechanics = [], label = AUDIENCES[type], filter = null;

  if (type === 'all_users') users = await ids(USERS);
  if (type === 'all_mechanics') mechanics = await ids(MECHS);
  if (type === 'everyone') { users = await ids(USERS); mechanics = await ids(MECHS); }
  if (type === 'online_mechanics') mechanics = await ids(`${MECHS} AND availability = 'online'`);
  if (type === 'users_active_requests') users = await ids(`${USERS} AND id IN (SELECT user_id FROM requests WHERE status IN ${ACTIVE_STATUSES})`);
  if (type === 'city_users' || type === 'city_mechanics') {
    const city = str(input.city, 'City', { required: true, max: 80 });
    filter = { city };
    label = `${type === 'city_users' ? 'Customers' : 'Verified mechanics'} in ${city}`;
    if (type === 'city_users') users = await ids(`${USERS} AND city = ?`, city);
    else mechanics = await ids(`${MECHS} AND city = ?`, city);
  }
  if (type === 'specific_users') {
    if (!Array.isArray(input.userIds) || !input.userIds.length) throw badRequest('Choose at least one customer.');
    if (input.userIds.length > 500) throw badRequest('At most 500 customers per notification.');
    const wanted = [...new Set(input.userIds.map((v) => intParam(v, 'customer')))];
    users = await ids(`${USERS} AND id IN (${wanted.map(() => '?').join(',')})`, ...wanted);
    filter = { userIds: wanted, excluded: wanted.length - users.length };
    label = `${users.length} selected customer${users.length === 1 ? '' : 's'}`;
  }
  return { type, label, filter, users, mechanics };
}

router.post('/preview', async (req, res) => {
  const a = await resolveAudience(getDb(), req.body?.audience);
  res.json({ label: a.label, users: a.users.length, mechanics: a.mechanics.length, total: a.users.length + a.mechanics.length, excluded: a.filter?.excluded ?? 0 });
});

router.post('/', async (req, res) => {
  const kind = oneOf(req.body?.kind, 'Type', ['service', 'emergency', 'general'], { required: true });
  if (kind === 'emergency' && !req.staff.permissions.includes('notifications.emergency')) {
    throw new HttpError(403, 'Your role cannot send emergency announcements.', 'forbidden');
  }
  const title = str(req.body?.title, 'Title', { required: true, min: 3, max: 80 });
  const body = str(req.body?.body, 'Message', { required: true, min: 10, max: 500 });

  const out = await tx(async (db) => {
    const a = await resolveAudience(db, req.body?.audience);
    const count = a.users.length + a.mechanics.length;
    if (!count) throw badRequest('This audience has no recipients.');
    const now = nowIso();
    const id = Number((await db.prepare(`INSERT INTO notifications (kind, title, body, audience_type, audience_label, audience_filter, recipient_count, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`).run(kind, title, body, a.type, a.label, a.filter ? JSON.stringify(a.filter) : null, count, req.staff.id, now)).lastInsertRowid);
    const ins = db.prepare('INSERT INTO notification_recipients (notification_id, recipient_type, recipient_id, status, updated_at) VALUES (?,?,?,?,?)');
    const first = providerConfigured() ? 'awaiting_provider' : 'sent';
    // A mechanic without an app account has no in-app list: without push nothing reaches them.
    const withApp = new Set((await mechanicAccounts(db, a.mechanics)).map((x) => x.mechanic_id));
    for (const u of a.users) await ins.run(id, 'user', u, first, now);
    for (const m of a.mechanics) await ins.run(id, 'mechanic', m, withApp.has(m) || providerConfigured() ? first : 'failed', now);
    await addToAppLists(db, title, body, a.users, a.mechanics);
    await audit(req, kind === 'emergency' ? 'notification.emergency' : 'notification.create', {
      entityType: 'notification', entityId: id, summary: `${kind === 'emergency' ? 'Emergency announcement' : 'Notification'} "${title}" to ${a.label} (${count})`,
    });
    return { id, recipientCount: count, users: a.users, mechanics: a.mechanics };
  });
  const { users, mechanics, ...saved } = out;
  // Delivery runs in the background: a large audience must not hold the response.
  if (providerConfigured()) deliver(saved.id, kind, title, body, users, mechanics).catch((err) => console.error(`[push] announcement ${saved.id} failed: ${err.message}`));
  res.status(201).json({ ok: true, ...saved, delivery: providerConfigured() ? 'queued' : 'in_app' });
});

router.get('/', async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const kind = oneOf(req.query.kind, 'Type', ['service', 'emergency', 'general']);
  const where = kind ? 'WHERE n.kind = ?' : '';
  const p = kind ? [kind] : [];
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM notifications n ${where}`).get(...p)).n;
  const items = await db.prepare(`SELECT n.id, n.kind, n.title, n.body, n.audience_label, n.recipient_count, n.created_at, s.name AS sender_name,
      (SELECT COUNT(*) FROM notification_recipients r WHERE r.notification_id = n.id AND r.status = 'awaiting_provider') AS awaiting,
      (SELECT COUNT(*) FROM notification_recipients r WHERE r.notification_id = n.id AND r.status IN ('sent','delivered')) AS delivered,
      (SELECT COUNT(*) FROM notification_recipients r WHERE r.notification_id = n.id AND r.status = 'failed') AS failed
    FROM notifications n LEFT JOIN staff s ON s.id = n.created_by ${where} ORDER BY n.created_at DESC LIMIT ? OFFSET ?`)
    .all(...p, pageSize, offset);
  res.json({ items, total, page, pageSize, providerConfigured: providerConfigured() });
});

router.get('/:id', async (req, res) => {
  const db = getDb();
  const id = intParam(req.params.id, 'notification id');
  const n = await db.prepare('SELECT n.*, s.name AS sender_name FROM notifications n LEFT JOIN staff s ON s.id = n.created_by WHERE n.id = ?').get(id);
  if (!n) throw notFound('Notification');
  const statusCounts = await db.prepare('SELECT status, COUNT(*) AS n FROM notification_recipients WHERE notification_id = ? GROUP BY status').all(id);
  const recipients = await db.prepare(`SELECT r.recipient_type, r.recipient_id, r.status, r.updated_at,
      CASE r.recipient_type WHEN 'user' THEN u.name ELSE m.name END AS name,
      CASE r.recipient_type WHEN 'user' THEN u.city ELSE m.city END AS city
    FROM notification_recipients r LEFT JOIN users u ON r.recipient_type = 'user' AND u.id = r.recipient_id
    LEFT JOIN mechanics m ON r.recipient_type = 'mechanic' AND m.id = r.recipient_id
    WHERE r.notification_id = ? ORDER BY r.recipient_type, name LIMIT 100`).all(id);
  res.json({ notification: n, statusCounts, recipients, providerConfigured: providerConfigured() });
});

export default router;
