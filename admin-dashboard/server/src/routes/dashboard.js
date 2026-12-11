import { Router } from 'express';
import { getDb } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { daysAgoIso } from '../lib/http.js';
import { ACTIVE_STATUSES, UNASSIGNED_ALERT_HOURS } from '../lib/constants.js';

const router = Router();
router.use(requirePermission('dashboard.view'));

const has = (req, p) => req.staff.permissions.includes(p);

/** Last n month keys "YYYY-MM" (UTC), oldest first. */
function lastMonths(n) {
  const d = new Date();
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(m.toISOString().slice(0, 7));
  }
  return out;
}
function lastDays(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
  return out;
}
const fill = (keys, rows, field = 'n') => {
  const map = new Map(rows.map((r) => [r.k, r]));
  return keys.map((k) => map.get(k)?.[field] ?? 0);
};

router.get('/summary', async (req, res) => {
  const db = getDb();
  const users = await db.prepare(`SELECT COUNT(*) AS total,
      COUNT(*) FILTER (WHERE status = 'active' AND blocked = 0 AND last_active_at >= ?) AS active FROM users`).get(daysAgoIso(30));
  const mech = await db.prepare(`SELECT COUNT(*) AS total,
      COUNT(*) FILTER (WHERE verification_status = 'verified') AS verified,
      COUNT(*) FILTER (WHERE verification_status IN ('pending','under_review')) AS pending,
      COUNT(*) FILTER (WHERE pending_change IS NOT NULL) AS profile_changes FROM mechanics`).get();
  const reqs = await db.prepare(`SELECT COUNT(*) AS total,
      COUNT(*) FILTER (WHERE status IN ${ACTIVE_STATUSES}) AS active,
      COUNT(*) FILTER (WHERE status = 'completed') AS completed,
      COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
      COUNT(*) FILTER (WHERE mechanic_id IS NULL AND status IN ('pending','accepted') AND created_at < ?) AS waiting_long FROM requests`)
    .get(new Date(Date.now() - UNASSIGNED_ALERT_HOURS * 3600_000).toISOString());
  const n = (v) => v ?? 0;

  const out = {
    stats: {
      totalUsers: n(users.total), activeUsers: n(users.active),
      totalMechanics: n(mech.total), verifiedMechanics: n(mech.verified), pendingVerification: n(mech.pending), pendingProfileChanges: n(mech.profile_changes),
      totalRequests: n(reqs.total), activeRequests: n(reqs.active), waitingRequests: n(reqs.waiting_long), unassignedAlertHours: UNASSIGNED_ALERT_HOURS,
      completedRequests: n(reqs.completed), cancelledRequests: n(reqs.cancelled),
    },
  };

  if (has(req, 'requests.view')) {
    out.recentRequests = await db.prepare(`
      SELECT r.id, r.status, r.priority, r.created_at, r.city, c.name AS category, u.name AS customer_name, m.name AS mechanic_name
      FROM requests r JOIN service_categories c ON c.id = r.category_id JOIN users u ON u.id = r.user_id
      LEFT JOIN mechanics m ON m.id = r.mechanic_id
      ORDER BY r.created_at DESC LIMIT 8`).all();
  }
  if (has(req, 'users.view')) {
    out.pendingDriverVerification = (await db.prepare(`SELECT COUNT(*) AS n FROM users u JOIN driver_profiles p ON p.user_id = u.id
      WHERE u.is_demo = 0 AND ((p.data::jsonb #>> '{kyc,status}') = 'PENDING_VERIFICATION' OR EXISTS (SELECT 1 FROM driver_trucks t
        WHERE t.user_id = u.id AND (t.data::jsonb ->> 'verificationStatus') = 'PENDING_VERIFICATION'))`).get()).n;
  }
  if (has(req, 'mechanics.view')) {
    out.pendingApprovals = await db.prepare(`
      SELECT id, name, business_name, city, verification_status, applied_at FROM mechanics
      WHERE verification_status IN ('pending','under_review') ORDER BY applied_at ASC LIMIT 6`).all();
  }

  // Activity feed built only from sources this role may see.
  const parts = [];
  const params = [];
  if (has(req, 'requests.view')) {
    parts.push(`SELECT 'request' AS kind, e.request_id AS ref, e.status AS detail, e.actor_type AS actor, e.created_at
                FROM request_events e`);
  }
  if (has(req, 'mechanics.view')) {
    parts.push(`SELECT 'mechanic' AS kind, CAST(h.mechanic_id AS TEXT) AS ref, h.to_status AS detail, mm.name AS actor, h.created_at
                FROM mechanic_status_history h JOIN mechanics mm ON mm.id = h.mechanic_id`);
  }
  if (has(req, 'users.view')) {
    parts.push(`SELECT 'user' AS kind, CAST(id AS TEXT) AS ref, 'registered' AS detail, name AS actor, registered_at AS created_at
                FROM users`);
  }
  out.recentActivity = parts.length
    ? await db.prepare(`SELECT * FROM (${parts.join(' UNION ALL ')}) ORDER BY created_at DESC LIMIT 12`).all(...params)
    : [];

  res.json(out);
});

router.get('/analytics', async (_req, res) => {
  const db = getDb();
  const months = lastMonths(12);
  const days = lastDays(30);
  const sinceMonth = `${months[0]}-01`;

  const newUsers = await db.prepare(`SELECT substr(registered_at,1,7) AS k, COUNT(*) AS n FROM users
    WHERE registered_at >= ? GROUP BY k`).all(sinceMonth);
  const usersBefore = (await db.prepare('SELECT COUNT(*) AS n FROM users WHERE registered_at < ?').get(sinceMonth)).n;
  let running = usersBefore;
  const userGrowth = months.map((m, i) => {
    const added = fill(months, newUsers)[i];
    running += added;
    return { month: m, newUsers: added, totalUsers: running };
  });

  const daily = await db.prepare(`SELECT substr(created_at,1,10) AS k, COUNT(*) AS n FROM requests
    WHERE created_at >= ? GROUP BY k`).all(`${days[0]}T00:00:00.000Z`);
  const requestsDaily = days.map((d, i) => ({ date: d, requests: fill(days, daily)[i] }));

  const outcomes = await db.prepare(`SELECT substr(created_at,1,7) AS k,
      COUNT(*) FILTER (WHERE status = 'completed') AS completed, COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled
    FROM requests WHERE created_at >= ? GROUP BY k`).all(sinceMonth);
  const outcomeMonths = months.slice(-6);
  const outcomesMonthly = outcomeMonths.map((m, i) => ({
    month: m,
    completed: fill(outcomeMonths, outcomes, 'completed')[i],
    cancelled: fill(outcomeMonths, outcomes, 'cancelled')[i],
  }));

  const mechRegs = await db.prepare(`SELECT substr(applied_at,1,7) AS k, COUNT(*) AS n FROM mechanics
    WHERE applied_at >= ? GROUP BY k`).all(sinceMonth);
  const mechanicRegistrations = months.map((m, i) => ({ month: m, registrations: fill(months, mechRegs)[i] }));

  const categories = await db.prepare(`SELECT c.id, c.name, COUNT(r.id) AS requests
    FROM service_categories c LEFT JOIN requests r ON r.category_id = c.id AND r.created_at >= ?
    GROUP BY c.id ORDER BY requests DESC, c.sort_order`).all(daysAgoIso(90));

  res.json({ userGrowth, requestsDaily, outcomesMonthly, mechanicRegistrations, categories, categoriesWindowDays: 90 });
});

export default router;
