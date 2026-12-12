import { Router } from 'express';
import { getDb, tx } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import {
  str, oneOf, intParam, pageParams, likeTerm, maskPhone, maskEmail, notFound, conflict, badRequest,
} from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { ACTIVE_STATUSES } from '../lib/constants.js';
import { addRequestEvent, notifyApp, notifyMechanic } from '../lib/mobile.js';

const router = Router();

/**
 * When a driver is deactivated or blocked: requests still waiting for a mechanic are closed (with an event row), and the
 * driver is told. Jobs a mechanic already took are left running, but the mechanic is told and staff see an event on the request.
 */
async function settleOpenRequests(db, userId, why) {
  const now = new Date().toISOString();
  const open = await db.prepare(`SELECT id, mechanic_id, status FROM requests WHERE user_id = ? AND status IN ${ACTIVE_STATUSES}`).all(userId);
  let closed = 0;
  for (const r of open) {
    if (!r.mechanic_id) {
      const done = await db.prepare(`UPDATE requests SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, cancelled_by = 'staff', updated_at = ?
        WHERE id = ? AND mechanic_id IS NULL AND status IN ('pending','accepted')`).run(now, why, now, r.id);
      if (!done.changes) continue;
      await addRequestEvent(db, r.id, 'cancelled', `Closed by SaarthiMitra staff: ${why}.`, 'staff', null);
      closed += 1;
    } else {
      await addRequestEvent(db, r.id, r.status, `Staff note: the driver's account was ${why}. The job continues; check with the driver and support if needed.`, 'staff', null);
      await notifyMechanic(db, r.mechanic_id, 'account', `The driver's account for request ${r.id} was restricted by SaarthiMitra. Finish the job as normal and contact support if you have concerns.`, r.id);
    }
  }
  if (closed) await notifyApp(db, 'driver', userId, 'account', 'SaarthiMitra', 'Your open service requests were closed because your account was restricted. Contact SaarthiMitra support.');
  return closed;
}

router.get('/', requirePermission('users.view'), async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const where = [];
  const params = [];

  const q = str(req.query.q, 'Search', { max: 100 });
  if (q) {
    where.push(`(u.name ILIKE ? ESCAPE '\\' OR u.email ILIKE ? ESCAPE '\\' OR u.phone ILIKE ? ESCAPE '\\' OR u.vehicle_number ILIKE ? ESCAPE '\\' OR CAST(u.id AS TEXT) = ?)`);
    const t = likeTerm(q);
    params.push(t, t, t, t, q);
  }
  const status = oneOf(req.query.status, 'Status', ['active', 'inactive', 'blocked', 'deleted']);
  if (status === 'deleted') where.push('u.deleted_at IS NOT NULL');
  else if (status === 'blocked') where.push('u.blocked = 1');
  else if (status) { where.push('u.status = ? AND u.blocked = 0 AND u.deleted_at IS NULL'); params.push(status); }
  const city = str(req.query.city, 'City', { max: 80 });
  if (city) { where.push('u.city = ?'); params.push(city); }

  const sort = oneOf(req.query.sort, 'Sort', ['newest', 'oldest', 'name', 'requests']) ?? 'newest';
  const order = {
    newest: 'u.registered_at DESC',
    oldest: 'u.registered_at ASC',
    name: 'lower(u.name) ASC',
    requests: 'request_count DESC, u.registered_at DESC',
  }[sort];

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM users u ${whereSql}`).get(...params)).n;
  const rows = await db.prepare(`
    SELECT u.id, u.name, u.email, u.phone, u.city, u.vehicle_type, u.status, u.blocked,
           u.registered_at, u.last_active_at, u.is_demo, u.deleted_at,
           (SELECT COUNT(*) FROM requests r WHERE r.user_id = u.id) AS request_count
    FROM users u ${whereSql}
    ORDER BY ${order}
    LIMIT ? OFFSET ?`).all(...params, pageSize, offset);

  const cities = (await db.prepare('SELECT DISTINCT city FROM users WHERE city IS NOT NULL ORDER BY city').all()).map((r) => r.city);
  res.json({
    items: rows.map((u) => ({ ...u, phone: maskPhone(u.phone), email: maskEmail(u.email), blocked: !!u.blocked })),
    total, page, pageSize,
    filters: { cities },
  });
});

router.get('/:id', requirePermission('users.view'), async (req, res) => {
  const db = getDb();
  const id = intParam(req.params.id, 'user id');
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) throw notFound('Customer');

  const stats = await db.prepare(`
    SELECT COUNT(*) AS total,
           COUNT(*) FILTER (WHERE status = 'completed') AS completed,
           COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
           COUNT(*) FILTER (WHERE status IN ${ACTIVE_STATUSES}) AS active
    FROM requests WHERE user_id = ?`).get(id);
  const requests = await db.prepare(`
    SELECT r.id, r.status, r.priority, r.created_at, r.completed_at, r.city, r.vehicle_number,
           c.name AS category, m.name AS mechanic_name, m.id AS mechanic_id
    FROM requests r
    JOIN service_categories c ON c.id = r.category_id
    LEFT JOIN mechanics m ON m.id = r.mechanic_id
    WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 100`).all(id);
  const reviews = await db.prepare(`
    SELECT rv.id, rv.rating, rv.comment, rv.created_at, rv.request_id, m.name AS mechanic_name
    FROM reviews rv JOIN mechanics m ON m.id = rv.mechanic_id
    WHERE rv.user_id = ? ORDER BY rv.created_at DESC LIMIT 20`).all(id);

  res.json({
    user: { ...user, blocked: !!user.blocked },
    stats: {
      total: stats.total ?? 0, completed: stats.completed ?? 0,
      cancelled: stats.cancelled ?? 0, active: stats.active ?? 0,
    },
    requests, reviews,
  });
});

// Activate / deactivate
router.post('/:id/status', requirePermission('users.manage'), async (req, res) => {
  const id = intParam(req.params.id, 'user id');
  const status = oneOf(req.body?.status, 'Status', ['active', 'inactive'], { required: true });
  const reason = str(req.body?.reason, 'Reason', { required: status === 'inactive', min: 5, max: 500 });

  const result = await tx(async (db) => {
    const user = await db.prepare('SELECT id, name, status, deleted_at FROM users WHERE id = ?').get(id);
    if (!user) throw notFound('Customer');
    if (user.deleted_at) throw conflict('This account was deleted by the driver and cannot be changed.');
    if (user.status === status) throw conflict(`Account is already ${status}.`);
    await db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, id);
    if (status === 'inactive') await settleOpenRequests(db, id, 'deactivated');
    await audit(req, status === 'active' ? 'user.activate' : 'user.deactivate', {
      entityType: 'user', entityId: id,
      summary: `${status === 'active' ? 'Activated' : 'Deactivated'} customer ${user.name}`,
      details: { from: user.status, to: status, reason },
    });
    return { status };
  });
  res.json({ ok: true, ...result });
});

// Block / unblock — separate, stronger permission
router.post('/:id/block', requirePermission('users.block'), async (req, res) => {
  const id = intParam(req.params.id, 'user id');
  if (typeof req.body?.blocked !== 'boolean') throw badRequest('Specify blocked: true or false.');
  const blocked = req.body.blocked;
  const reason = str(req.body?.reason, 'Reason', { required: true, min: 5, max: 500 });

  await tx(async (db) => {
    const user = await db.prepare('SELECT id, name, blocked, deleted_at FROM users WHERE id = ?').get(id);
    if (!user) throw notFound('Customer');
    if (user.deleted_at) throw conflict('This account was deleted by the driver and cannot be changed.');
    if (!!user.blocked === blocked) throw conflict(`Account is already ${blocked ? 'blocked' : 'unblocked'}.`);
    await db.prepare('UPDATE users SET blocked = ?, block_reason = ? WHERE id = ?').run(blocked ? 1 : 0, blocked ? reason : null, id);
    if (blocked) await settleOpenRequests(db, id, 'blocked');
    await audit(req, blocked ? 'user.block' : 'user.unblock', {
      entityType: 'user', entityId: id,
      summary: `${blocked ? 'Blocked' : 'Unblocked'} customer ${user.name}`,
      details: { reason },
    });
  });
  res.json({ ok: true, blocked });
});

export default router;
