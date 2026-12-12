import { Router } from 'express';
import { getDb, tx } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str, oneOf, HttpError } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { dateRange, eachDay, istDay, median, percentile } from '../lib/range.js';
import { getNumberSetting } from '../lib/settings.js';
import { toCsv, sendCsv } from '../lib/csv.js';

const router = Router();
router.use(requirePermission('analytics.view'));

const MIN = 60000;
const IST_OFFSET_MIN = 330;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

function scope(req) {
  const range = dateRange(req.query, { defaultDays: 30 });
  const city = str(req.query.city, 'City', { max: 80 });
  const category = str(req.query.category, 'Category', { max: 40 });
  const where = ['r.created_at >= ?', 'r.created_at < ?'];
  const params = [range.startIso, range.endIso];
  if (city) { where.push('r.city = ?'); params.push(city); }
  if (category) { where.push('r.category_id = ?'); params.push(category); }
  return { range, city, category, where: where.join(' AND '), params };
}

async function loadRequests(db, s) {
  return await db.prepare(`SELECT r.id, r.status, r.priority, r.created_at, r.completed_at, r.cancelled_at, r.cancelled_by, r.cancel_reason, r.city, r.category_id, c.name AS category,
      r.mechanic_id, rv.rating, rv.flagged
    FROM requests r JOIN service_categories c ON c.id = r.category_id LEFT JOIN reviews rv ON rv.request_id = r.id
    WHERE ${s.where}`).all(...s.params);
}

/* ---------------- Overview ---------------- */
async function buildOverview(db, s) {
  const rows = await loadRequests(db, s);
  const done = rows.filter((r) => r.status === 'completed').length;
  const cancelled = rows.filter((r) => r.status === 'cancelled').length;
  const rated = rows.filter((r) => r.rating != null && !r.flagged);
  const dist = [5, 4, 3, 2, 1].map((st) => ({ stars: st, count: rated.filter((r) => r.rating === st).length }));

  const days = new Map(eachDay(s.range).map((d) => [d, { day: d, requests: 0, completed: 0, cancelled: 0 }]));
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, requests: 0 }));
  const group = (key) => {
    const m = new Map();
    for (const r of rows) {
      const k = r[key] ?? 'Unknown';
      const g = m.get(k) ?? { label: k, requests: 0, completed: 0, cancelled: 0, ratingSum: 0, rated: 0, emergency: 0 };
      g.requests++; if (r.status === 'completed') g.completed++; if (r.status === 'cancelled') g.cancelled++;
      if (r.priority === 'emergency') g.emergency++;
      if (r.rating != null && !r.flagged) { g.ratingSum += r.rating; g.rated++; }
      m.set(k, g);
    }
    return [...m.values()].map(({ ratingSum, rated: n, ...g }) => ({
      ...g, completion_rate: pct(g.completed, g.completed + g.cancelled), avg_rating: n ? round1(ratingSum / n) : null,
    })).sort((a, b) => b.requests - a.requests);
  };
  for (const r of rows) {
    const d = days.get(istDay(r.created_at));
    if (d) { d.requests++; if (r.status === 'completed') d.completed++; if (r.status === 'cancelled') d.cancelled++; }
    const local = new Date(Date.parse(r.created_at) + IST_OFFSET_MIN * MIN);
    hours[local.getUTCHours()].requests++;
  }
  const newUsers = (await db.prepare(`SELECT COUNT(*) AS n FROM users WHERE registered_at >= ? AND registered_at < ? ${s.city ? 'AND city = ?' : ''}`)
    .get(s.range.startIso, s.range.endIso, ...(s.city ? [s.city] : []))).n;
  const newMechanics = (await db.prepare(`SELECT COUNT(*) AS n FROM mechanics WHERE verified_at >= ? AND verified_at < ? AND verification_status = 'verified' ${s.city ? 'AND city = ?' : ''}`)
    .get(s.range.startIso, s.range.endIso, ...(s.city ? [s.city] : []))).n;
  return {
    totals: {
      requests: rows.length, completed: done, cancelled, open: rows.length - done - cancelled,
      emergency: rows.filter((r) => r.priority === 'emergency').length,
      completion_rate: pct(done, done + cancelled),
      avg_rating: rated.length ? round1(rated.reduce((a, r) => a + r.rating, 0) / rated.length) : null,
      reviews: rated.length, satisfied: pct(rated.filter((r) => r.rating >= 4).length, rated.length),
      new_users: newUsers, new_mechanics: newMechanics,
    },
    daily: [...days.values()], hours, byCity: group('city'), byCategory: group('category'), ratingDistribution: dist,
  };
}

router.get('/overview', async (req, res) => {
  const db = getDb();
  const s = scope(req);
  const cities = (await db.prepare('SELECT DISTINCT city FROM requests WHERE city IS NOT NULL ORDER BY city').all()).map((r) => r.city);
  const demo = (await db.prepare(`SELECT COUNT(*) AS n FROM requests r WHERE ${s.where} AND r.is_demo = 1`).get(...s.params)).n;
  res.json({ range: { from: s.range.from, to: s.range.to }, filters: { cities }, demoRows: demo, ...await buildOverview(db, s) });
});

/* ---------------- Performance ---------------- */
async function buildPerformance(db, s, showNames) {
  const rows = await loadRequests(db, s);
  const ids = rows.map((r) => r.id);
  const firstAt = new Map(); // request id -> { status: first time }
  if (ids.length) {
    const ev = await db.prepare(`SELECT e.request_id, e.status, MIN(e.created_at) AS at FROM request_events e JOIN requests r ON r.id = e.request_id
      WHERE ${s.where} GROUP BY e.request_id, e.status`).all(...s.params);
    for (const e of ev) { const m = firstAt.get(e.request_id) ?? {}; m[e.status] = e.at; firstAt.set(e.request_id, m); }
  }
  const mins = (a, b) => (a && b ? Math.max(0, (Date.parse(b) - Date.parse(a)) / MIN) : null);
  const timed = rows.map((r) => {
    const f = firstAt.get(r.id) ?? {};
    return {
      ...r,
      assign: mins(r.created_at, f.mechanic_assigned),
      arrival: mins(f.mechanic_assigned, f.arrived),
      service: mins(f.arrived, r.status === 'completed' ? r.completed_at : null),
      total: mins(r.created_at, r.status === 'completed' ? r.completed_at : null),
    };
  });
  const stat = (list, key, target) => {
    const xs = list.map((r) => r[key]).filter((x) => x != null);
    return {
      count: xs.length, median: round1(median(xs)), p90: round1(percentile(xs, 90)),
      within_target: target ? pct(xs.filter((x) => x <= target).length, xs.length) : null,
    };
  };
  const targets = { assign: await getNumberSetting('sla_assign_minutes'), arrival: await getNumberSetting('sla_arrival_minutes') };
  const breakdown = (key) => {
    const m = new Map();
    for (const r of timed) { const k = r[key] ?? 'Unknown'; (m.get(k) ?? m.set(k, []).get(k)).push(r); }
    return [...m.entries()].map(([label, list]) => {
      const done = list.filter((r) => r.status === 'completed').length;
      const cancelled = list.filter((r) => r.status === 'cancelled').length;
      return {
        label, requests: list.length, completion_rate: pct(done, done + cancelled), cancellation_rate: pct(cancelled, list.length),
        median_assign: round1(median(list.map((r) => r.assign).filter((x) => x != null))),
        median_arrival: round1(median(list.map((r) => r.arrival).filter((x) => x != null))),
      };
    }).sort((a, b) => b.requests - a.requests);
  };
  const byMech = new Map();
  for (const r of timed) {
    if (!r.mechanic_id) continue;
    const g = byMech.get(r.mechanic_id) ?? { id: r.mechanic_id, jobs: 0, completed: 0, cancelled: 0, driver_cancelled: 0, arrivals: [], ratings: [] };
    // A driver who cancels before the mechanic arrived (and not because the mechanic never showed up) is not the mechanic's miss.
    const driverEarly = r.status === 'cancelled' && r.cancelled_by === 'customer' && r.cancel_reason !== 'mechanic_no_show' && !firstAt.get(r.id)?.arrived;
    g.jobs++; if (r.status === 'completed') g.completed++; if (driverEarly) g.driver_cancelled++; else if (r.status === 'cancelled') g.cancelled++;
    if (r.arrival != null) g.arrivals.push(r.arrival);
    if (r.rating != null && !r.flagged) g.ratings.push(r.rating);
    byMech.set(r.mechanic_id, g);
  }
  const names = showNames && byMech.size
    ? new Map((await db.prepare(`SELECT id, name, city FROM mechanics WHERE id IN (${[...byMech.keys()].map(() => '?').join(',')})`).all(...byMech.keys())).map((m) => [m.id, m]))
    : new Map();
  const mechanics = [...byMech.values()].map((g) => ({
    id: g.id, name: showNames ? names.get(g.id)?.name ?? `#${g.id}` : `Mechanic #${g.id}`, city: names.get(g.id)?.city ?? null,
    jobs: g.jobs, completed: g.completed, driver_cancelled: g.driver_cancelled, completion_rate: pct(g.completed, g.completed + g.cancelled),
    median_arrival: round1(median(g.arrivals)), avg_rating: g.ratings.length ? round1(g.ratings.reduce((a, b) => a + b, 0) / g.ratings.length) : null,
    ratings: g.ratings.length,
  })).sort((a, b) => b.jobs - a.jobs);
  return {
    targets,
    times: { assign: stat(timed, 'assign', targets.assign), arrival: stat(timed, 'arrival', targets.arrival), service: stat(timed, 'service'), total: stat(timed, 'total') },
    rates: {
      requests: rows.length,
      completion_rate: pct(rows.filter((r) => r.status === 'completed').length, rows.filter((r) => ['completed', 'cancelled'].includes(r.status)).length),
      cancellation_rate: pct(rows.filter((r) => r.status === 'cancelled').length, rows.length),
      cancelled_before_assign: rows.filter((r) => r.status === 'cancelled' && !firstAt.get(r.id)?.mechanic_assigned).length,
    },
    byCity: breakdown('city'), byCategory: breakdown('category'), mechanics, namesHidden: !showNames,
  };
}

router.get('/performance', async (req, res) => {
  const db = getDb();
  const s = scope(req);
  const showNames = req.staff.permissions.includes('mechanics.view');
  res.json({ range: { from: s.range.from, to: s.range.to }, ...await buildPerformance(db, s, showNames) });
});

/* ---------------- CSV export ---------------- */
const EXPORTS = {
  daily: { label: 'Daily requests', needs: null },
  by_city: { label: 'Requests by city', needs: null },
  by_category: { label: 'Requests by service', needs: null },
  requests: { label: 'Request list', needs: 'requests.view' },
  mechanic_performance: { label: 'Mechanic performance', needs: 'mechanics.view' },
};

router.get('/exports', (req, res) => {
  res.json({ items: Object.entries(EXPORTS).map(([id, e]) => ({ id, label: e.label, allowed: !e.needs || req.staff.permissions.includes(e.needs) })) });
});

router.get('/export', async (req, res) => {
  const db = getDb();
  const type = oneOf(req.query.type, 'Report', Object.keys(EXPORTS), { required: true });
  const need = EXPORTS[type].needs;
  if (need && !req.staff.permissions.includes(need)) throw new HttpError(403, 'Your role cannot export this report.', 'forbidden');
  const s = scope(req);
  const suffix = `${s.range.from}_${s.range.to}`;
  let csv, rowsCount;
  if (type === 'daily' || type === 'by_city' || type === 'by_category') {
    const o = await buildOverview(db, s);
    if (type === 'daily') {
      rowsCount = o.daily.length;
      csv = toCsv([{ label: 'Date', key: 'day' }, { label: 'Requests', key: 'requests' }, { label: 'Completed', key: 'completed' }, { label: 'Cancelled', key: 'cancelled' }], o.daily);
    } else {
      const list = type === 'by_city' ? o.byCity : o.byCategory;
      rowsCount = list.length;
      csv = toCsv([{ label: type === 'by_city' ? 'City' : 'Service', key: 'label' }, { label: 'Requests', key: 'requests' }, { label: 'Completed', key: 'completed' },
        { label: 'Cancelled', key: 'cancelled' }, { label: 'Emergency', key: 'emergency' }, { label: 'Completion rate %', key: 'completion_rate' }, { label: 'Average rating', key: 'avg_rating' }], list);
    }
  } else if (type === 'requests') {
    const withNames = req.staff.permissions.includes('users.view');
    const rows = await db.prepare(`SELECT r.id, r.created_at, r.status, r.priority, c.name AS category, r.city, r.completed_at, r.cancelled_at, r.cancel_reason,
        m.name AS mechanic_name, u.id AS user_id, u.name AS customer_name, rv.rating, r.is_demo
      FROM requests r JOIN service_categories c ON c.id = r.category_id JOIN users u ON u.id = r.user_id
      LEFT JOIN mechanics m ON m.id = r.mechanic_id LEFT JOIN reviews rv ON rv.request_id = r.id
      WHERE ${s.where} ORDER BY r.created_at`).all(...s.params);
    rowsCount = rows.length;
    // Contact details are never exported; names only for roles with customer access.
    csv = toCsv([
      { label: 'Request', key: 'id' }, { label: 'Raised (UTC)', key: 'created_at' }, { label: 'Status', key: 'status' }, { label: 'Priority', key: 'priority' },
      { label: 'Service', key: 'category' }, { label: 'City', key: 'city' }, { label: 'Completed (UTC)', key: 'completed_at' }, { label: 'Cancelled (UTC)', key: 'cancelled_at' },
      { label: 'Cancel reason', key: 'cancel_reason' }, { label: 'Mechanic', key: 'mechanic_name' },
      withNames ? { label: 'Customer', key: 'customer_name' } : { label: 'Customer ID', key: 'user_id' },
      { label: 'Rating', key: 'rating' }, { label: 'Demo data', value: (r) => (r.is_demo ? 'yes' : 'no') },
    ], rows);
  } else {
    const p = await buildPerformance(db, s, true);
    rowsCount = p.mechanics.length;
    csv = toCsv([{ label: 'Mechanic', key: 'name' }, { label: 'City', key: 'city' }, { label: 'Jobs', key: 'jobs' }, { label: 'Completed', key: 'completed' },
      { label: 'Completion rate %', key: 'completion_rate' }, { label: 'Median arrival (min)', key: 'median_arrival' }, { label: 'Average rating', key: 'avg_rating' },
      { label: 'Ratings', key: 'ratings' }], p.mechanics);
  }
  await tx(async () => await audit(req, `export.${type}`, { summary: `Exported "${EXPORTS[type].label}" (${rowsCount} rows, ${s.range.from} to ${s.range.to}${s.city ? `, ${s.city}` : ''})` }));
  sendCsv(res, `${type}_${suffix}.csv`, csv);
});

export default router;
