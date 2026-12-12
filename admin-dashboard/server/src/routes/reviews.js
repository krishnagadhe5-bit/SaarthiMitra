import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str, oneOf, intParam, pageParams, likeTerm, notFound, conflict, badRequest, daysAgoIso } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { IST_MS, sqlIstMonth } from '../lib/range.js';

const router = Router();
router.use(requirePermission('reviews.view'));

// Flagged reviews are excluded from every average and count used for quality.
router.get('/summary', async (_req, res) => {
  const db = getDb();
  const overall = await db.prepare(`SELECT ROUND(AVG(rating),2) AS avg, COUNT(*) AS count,
      COUNT(*) FILTER (WHERE rating=5) r5, COUNT(*) FILTER (WHERE rating=4) r4, COUNT(*) FILTER (WHERE rating=3) r3, COUNT(*) FILTER (WHERE rating=2) r2, COUNT(*) FILTER (WHERE rating=1) r1
    FROM reviews WHERE flagged = 0`).get();
  const since30 = daysAgoIso(30);
  const recent = await db.prepare(`SELECT ROUND(AVG(rating),2) AS avg, COUNT(*) AS count, COUNT(*) FILTER (WHERE rating <= 2) AS low
    FROM reviews WHERE flagged = 0 AND created_at >= ?`).get(since30);
  const prev = await db.prepare(`SELECT ROUND(AVG(rating),2) AS avg FROM reviews WHERE flagged = 0 AND created_at >= ? AND created_at < ?`)
    .get(daysAgoIso(60), since30);
  const flagged = (await db.prepare('SELECT COUNT(*) AS n FROM reviews WHERE flagged = 1').get()).n;

  const months = [];
  const d = new Date(Date.now() + IST_MS);
  for (let i = 11; i >= 0; i--) months.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  const trendRows = await db.prepare(`SELECT ${sqlIstMonth('created_at')} AS k, ROUND(AVG(rating),2) AS avg, COUNT(*) AS n
    FROM reviews WHERE flagged = 0 AND created_at >= ? GROUP BY k`).all(new Date(Date.parse(`${months[0]}-01T00:00:00Z`) - IST_MS).toISOString());
  const tm = new Map(trendRows.map((r) => [r.k, r]));
  const trend = months.map((m) => ({ month: m, avg: tm.get(m)?.avg ?? null, reviews: tm.get(m)?.n ?? 0 }));

  const byCategory = await db.prepare(`SELECT c.name, ROUND(AVG(rv.rating),2) AS avg, COUNT(*) AS count
    FROM reviews rv JOIN requests r ON r.id = rv.request_id JOIN service_categories c ON c.id = r.category_id
    WHERE rv.flagged = 0 GROUP BY c.id ORDER BY avg ASC`).all();

  res.json({
    overall: {
      avg: overall.avg, count: overall.count,
      distribution: [5, 4, 3, 2, 1].map((s) => ({ stars: s, count: overall[`r${s}`] ?? 0 })),
    },
    last30: { avg: recent.avg, count: recent.count, low: recent.low ?? 0, prevAvg: prev.avg },
    flagged, trend, byCategory,
  });
});

router.get('/mechanics', async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const minReviews = Math.min(50, Math.max(1, Number(req.query.minReviews) || 3));
  const sort = oneOf(req.query.sort, 'Sort', ['lowest', 'highest', 'most_low']) ?? 'lowest';
  const order = { lowest: 'avg ASC, count DESC', highest: 'avg DESC, count DESC', most_low: 'low DESC, avg ASC' }[sort];
  const base = `FROM reviews rv JOIN mechanics m ON m.id = rv.mechanic_id WHERE rv.flagged = 0 GROUP BY m.id HAVING COUNT(*) >= ?`;
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT m.id ${base})`).get(minReviews)).n;
  const items = await db.prepare(`SELECT m.id, m.name, m.city, m.verification_status, ROUND(AVG(rv.rating),2) AS avg, COUNT(*) AS count,
      COUNT(*) FILTER (WHERE rv.rating <= 2) AS low, MAX(rv.created_at) AS last_review_at ${base} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(minReviews, pageSize, offset);
  res.json({ items, total, page, pageSize, minReviews });
});

router.get('/', async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const where = [];
  const params = [];
  const q = str(req.query.q, 'Search', { max: 100 });
  if (q) {
    const l = likeTerm(q);
    where.push(`(rv.comment ILIKE ? ESCAPE '\\' OR u.name ILIKE ? ESCAPE '\\' OR m.name ILIKE ? ESCAPE '\\' OR rv.request_id ILIKE ? ESCAPE '\\')`);
    params.push(l, l, l, l);
  }
  const rating = oneOf(req.query.rating, 'Rating', ['1', '2', '3', '4', '5', 'low']);
  if (rating === 'low') where.push('rv.rating <= 2');
  else if (rating) { where.push('rv.rating = ?'); params.push(Number(rating)); }
  const flagged = oneOf(req.query.flagged, 'Flagged', ['1', '0']);
  if (flagged) { where.push('rv.flagged = ?'); params.push(Number(flagged)); }
  if (req.query.withComment === '1') where.push("rv.comment IS NOT NULL AND rv.comment <> ''");
  if (req.query.mechanicId) { where.push('rv.mechanic_id = ?'); params.push(intParam(req.query.mechanicId, 'mechanic')); }
  const sort = oneOf(req.query.sort, 'Sort', ['newest', 'oldest', 'lowest', 'highest']) ?? 'newest';
  const order = { newest: 'rv.created_at DESC', oldest: 'rv.created_at ASC', lowest: 'rv.rating ASC, rv.created_at DESC', highest: 'rv.rating DESC, rv.created_at DESC' }[sort];

  const from = `FROM reviews rv JOIN mechanics m ON m.id = rv.mechanic_id LEFT JOIN users u ON u.id = rv.user_id
    LEFT JOIN requests r ON r.id = rv.request_id LEFT JOIN service_categories c ON c.id = r.category_id
    LEFT JOIN staff s ON s.id = rv.flagged_by`;
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.prepare(`SELECT COUNT(*) AS n ${from} ${whereSql}`).get(...params)).n;
  const items = (await db.prepare(`SELECT rv.id, rv.rating, rv.comment, rv.created_at, rv.flagged, rv.flag_reason, rv.flagged_at,
      rv.request_id, rv.is_demo, u.id AS user_id, u.name AS customer_name, m.id AS mechanic_id, m.name AS mechanic_name,
      c.name AS category, s.name AS flagged_by_name
    ${from} ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, pageSize, offset))
    .map((r) => ({ ...r, flagged: !!r.flagged }));
  res.json({ items, total, page, pageSize });
});

router.post('/:id/flag', requirePermission('reviews.moderate'), async (req, res) => {
  const id = intParam(req.params.id, 'review id');
  if (typeof req.body?.flagged !== 'boolean') throw badRequest('Specify flagged: true or false.');
  const flagged = req.body.flagged;
  const reason = str(req.body?.reason, 'Reason', { required: true, min: 5, max: 500 });
  await tx(async (db) => {
    const r = await db.prepare('SELECT id, flagged, mechanic_id FROM reviews WHERE id = ?').get(id);
    if (!r) throw notFound('Review');
    if (!!r.flagged === flagged) throw conflict(`Review is already ${flagged ? 'flagged' : 'unflagged'}.`);
    await db.prepare('UPDATE reviews SET flagged = ?, flag_reason = ?, flagged_by = ?, flagged_at = ? WHERE id = ?')
      .run(flagged ? 1 : 0, flagged ? reason : null, flagged ? req.staff.id : null, flagged ? nowIso() : null, id);
    await audit(req, flagged ? 'review.flag' : 'review.unflag', {
      entityType: 'review', entityId: id, summary: `${flagged ? 'Flagged' : 'Unflagged'} review #${id}`, details: { reason },
    });
  });
  res.json({ ok: true, flagged });
});

export default router;
