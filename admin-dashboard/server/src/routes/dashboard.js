import { Router } from 'express';
import { getDb } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { daysAgoIso } from '../lib/http.js';
import { ACTIVE_STATUSES, UNASSIGNED_ALERT_MINUTES, UNRECORDED_ALERT_DAYS } from '../lib/constants.js';
import { UNRECORDED_SQL, overdueCutoff } from '../lib/money.js';
import { IST_MS, istDay, sqlIstDay, sqlIstMonth } from '../lib/range.js';

const router = Router();
router.use(requirePermission('dashboard.view'));

const has = (req, p) => req.staff.permissions.includes(p);

/** Last n month keys "YYYY-MM" (India time), oldest first. */
function lastMonths(n) {
  const d = new Date(Date.now() + IST_MS);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(m.toISOString().slice(0, 7));
  }
  return out;
}
function lastDays(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(istDay(new Date(Date.now() - i * 86400000).toISOString()));
  return out;
}
const fill = (keys, rows, field = 'n') => {
  const map = new Map(rows.map((r) => [r.k, r]));
  return keys.map((k) => map.get(k)?.[field] ?? 0);
};

/**
 * The rows headline tiles count. Demonstration rows and deleted driver accounts are left out, so a real install is not
 * inflated by sample data. A database that holds nothing but demo rows (the seeded demo console) still shows them,
 * and ?demo=1 always includes them. `real` is the filter for the table when real rows exist.
 */
async function headline(db, req, table, real) {
  if (req.query.demo === '1') return { where: '1=1', demo: true };
  const hasReal = (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE is_demo = 0`).get()).n > 0;
  return hasReal ? { where: real, demo: false } : { where: '1=1', demo: true };
}

router.get('/summary', async (req, res) => {
  const db = getDb();
  const [uS, mS, rS] = [
    await headline(db, req, 'users', 'is_demo = 0 AND deleted_at IS NULL'),
    await headline(db, req, 'mechanics', 'is_demo = 0'),
    await headline(db, req, 'requests', 'is_demo = 0'),
  ];
  const users = await db.prepare(`SELECT COUNT(*) AS total,
      COUNT(*) FILTER (WHERE status = 'active' AND blocked = 0 AND last_active_at >= ?) AS active FROM users WHERE ${uS.where}`).get(daysAgoIso(30));
  const mech = await db.prepare(`SELECT COUNT(*) AS total,
      COUNT(*) FILTER (WHERE verification_status = 'verified') AS verified,
      COUNT(*) FILTER (WHERE verification_status IN ('pending','under_review')) AS pending,
      COUNT(*) FILTER (WHERE pending_change IS NOT NULL) AS profile_changes FROM mechanics WHERE ${mS.where}`).get();
  const reqs = await db.prepare(`SELECT COUNT(*) AS total,
      COUNT(*) FILTER (WHERE status IN ${ACTIVE_STATUSES}) AS active,
      COUNT(*) FILTER (WHERE status = 'completed') AS completed,
      COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
      COUNT(*) FILTER (WHERE mechanic_id IS NULL AND status IN ('pending','accepted') AND created_at < ?) AS waiting_long FROM requests WHERE ${rS.where}`)
    .get(new Date(Date.now() - UNASSIGNED_ALERT_MINUTES * 60_000).toISOString());
  const n = (v) => v ?? 0;

  const out = {
    stats: {
      totalUsers: n(users.total), activeUsers: n(users.active),
      totalMechanics: n(mech.total), verifiedMechanics: n(mech.verified), pendingVerification: n(mech.pending), pendingProfileChanges: n(mech.profile_changes),
      totalRequests: n(reqs.total), activeRequests: n(reqs.active), waitingRequests: n(reqs.waiting_long), unassignedAlertMinutes: UNASSIGNED_ALERT_MINUTES,
      completedRequests: n(reqs.completed), cancelledRequests: n(reqs.cancelled),
    },
    includesDemo: { users: uS.demo, mechanics: mS.demo, requests: rS.demo },
  };

  // Finance staff only: completed jobs with no payment recorded for UNRECORDED_ALERT_DAYS or more.
  if (has(req, 'finance.view')) {
    out.unrecordedPayments = {
      overdue: (await db.prepare(`SELECT COUNT(*) AS n FROM requests r WHERE ${UNRECORDED_SQL} AND r.completed_at < ?`).get(overdueCutoff())).n,
      alertDays: UNRECORDED_ALERT_DAYS,
    };
  }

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
  const sinceMonth = new Date(Date.parse(`${months[0]}-01T00:00:00Z`) - IST_MS).toISOString(); // start of that month, India time

  const newUsers = await db.prepare(`SELECT ${sqlIstMonth('registered_at')} AS k, COUNT(*) AS n FROM users
    WHERE registered_at >= ? GROUP BY k`).all(sinceMonth);
  const usersBefore = (await db.prepare('SELECT COUNT(*) AS n FROM users WHERE registered_at < ?').get(sinceMonth)).n;
  let running = usersBefore;
  const userGrowth = months.map((m, i) => {
    const added = fill(months, newUsers)[i];
    running += added;
    return { month: m, newUsers: added, totalUsers: running };
  });

  const daily = await db.prepare(`SELECT ${sqlIstDay('created_at')} AS k, COUNT(*) AS n FROM requests
    WHERE created_at >= ? GROUP BY k`).all(new Date(Date.parse(`${days[0]}T00:00:00Z`) - IST_MS).toISOString());
  const requestsDaily = days.map((d, i) => ({ date: d, requests: fill(days, daily)[i] }));

  const outcomes = await db.prepare(`SELECT ${sqlIstMonth('created_at')} AS k,
      COUNT(*) FILTER (WHERE status = 'completed') AS completed, COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled
    FROM requests WHERE created_at >= ? GROUP BY k`).all(sinceMonth);
  const outcomeMonths = months.slice(-6);
  const outcomesMonthly = outcomeMonths.map((m, i) => ({
    month: m,
    completed: fill(outcomeMonths, outcomes, 'completed')[i],
    cancelled: fill(outcomeMonths, outcomes, 'cancelled')[i],
  }));

  const mechRegs = await db.prepare(`SELECT ${sqlIstMonth('applied_at')} AS k, COUNT(*) AS n FROM mechanics
    WHERE applied_at >= ? GROUP BY k`).all(sinceMonth);
  const mechanicRegistrations = months.map((m, i) => ({ month: m, registrations: fill(months, mechRegs)[i] }));

  const categories = await db.prepare(`SELECT c.id, c.name, COUNT(r.id) AS requests
    FROM service_categories c LEFT JOIN requests r ON r.category_id = c.id AND r.created_at >= ?
    GROUP BY c.id ORDER BY requests DESC, c.sort_order`).all(daysAgoIso(90));

  res.json({ userGrowth, requestsDaily, outcomesMonthly, mechanicRegistrations, categories, categoriesWindowDays: 90 });
});

export default router;
