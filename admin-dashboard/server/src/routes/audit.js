import { Router } from 'express';
import { getDb, tx } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str, intParam, pageParams, likeTerm, notFound } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { dateRange } from '../lib/range.js';
import { toCsv, sendCsv } from '../lib/csv.js';

const router = Router();
router.use(requirePermission('audit.view'));

function filters(req) {
  const where = [];
  const params = [];
  const q = str(req.query.q, 'Search', { max: 100 });
  if (q) { const l = likeTerm(q); where.push(`(a.summary ILIKE ? ESCAPE '\\' OR a.entity_id ILIKE ? ESCAPE '\\')`); params.push(l, l); }
  if (req.query.staffId) { where.push('a.staff_id = ?'); params.push(intParam(req.query.staffId, 'staff')); }
  const action = str(req.query.action, 'Action', { max: 60 });
  if (action) {
    if (action.endsWith('.*')) { where.push('a.action LIKE ?'); params.push(`${action.slice(0, -1)}%`); } else { where.push('a.action = ?'); params.push(action); }
  }
  const entityType = str(req.query.entityType, 'Entity', { max: 40 });
  if (entityType) { where.push('a.entity_type = ?'); params.push(entityType); }
  const range = dateRange(req.query, { defaultDays: 30, maxDays: 731 });
  where.push('a.created_at >= ? AND a.created_at < ?');
  params.push(range.startIso, range.endIso);
  return { sql: `WHERE ${where.join(' AND ')}`, params, range };
}

router.get('/', async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const f = filters(req);
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM audit_logs a ${f.sql}`).get(...f.params)).n;
  const items = (await db.prepare(`SELECT a.id, a.action, a.entity_type, a.entity_id, a.summary, a.ip, a.created_at, a.details IS NOT NULL AS has_details,
      s.id AS staff_id, s.name AS staff_name, s.role AS staff_role
    FROM audit_logs a LEFT JOIN staff s ON s.id = a.staff_id ${f.sql} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`)
    .all(...f.params, pageSize, offset)).map((r) => ({ ...r, has_details: !!r.has_details }));
  res.json({ items, total, page, pageSize, range: { from: f.range.from, to: f.range.to } });
});

router.get('/facets', async (_req, res) => {
  const db = getDb();
  res.json({
    actions: await db.prepare('SELECT action, COUNT(*) AS n FROM audit_logs GROUP BY action ORDER BY action').all(),
    entityTypes: await db.prepare('SELECT entity_type AS type, COUNT(*) AS n FROM audit_logs WHERE entity_type IS NOT NULL GROUP BY entity_type ORDER BY entity_type').all(),
    staff: await db.prepare('SELECT DISTINCT s.id, s.name FROM audit_logs a JOIN staff s ON s.id = a.staff_id ORDER BY s.name').all(),
  });
});

router.get('/export', async (req, res) => {
  const db = getDb();
  const f = filters(req);
  const rows = await db.prepare(`SELECT a.id, a.created_at, s.name AS staff_name, s.email AS staff_email, a.action, a.entity_type, a.entity_id, a.summary, a.ip
    FROM audit_logs a LEFT JOIN staff s ON s.id = a.staff_id ${f.sql} ORDER BY a.created_at DESC LIMIT 50000`).all(...f.params);
  await tx(async () => await audit(req, 'export.audit', { summary: `Exported ${rows.length} audit entries (${f.range.from} to ${f.range.to})` }));
  sendCsv(res, `audit-log_${f.range.from}_${f.range.to}.csv`, toCsv([
    { label: 'ID', key: 'id' }, { label: 'Time (UTC)', key: 'created_at' }, { label: 'Staff', key: 'staff_name' },
    { label: 'Staff email', key: 'staff_email' }, { label: 'Action', key: 'action' }, { label: 'Entity type', key: 'entity_type' },
    { label: 'Entity ID', key: 'entity_id' }, { label: 'Summary', key: 'summary' }, { label: 'IP', key: 'ip' },
  ], rows));
});

router.get('/:id', async (req, res) => {
  const id = intParam(req.params.id, 'entry id');
  const r = await getDb().prepare(`SELECT a.*, s.name AS staff_name, s.email AS staff_email, s.role AS staff_role
    FROM audit_logs a LEFT JOIN staff s ON s.id = a.staff_id WHERE a.id = ?`).get(id);
  if (!r) throw notFound('Audit entry');
  let details = null;
  try { details = r.details ? JSON.parse(r.details) : null; } catch { details = r.details; }
  res.json({ ...r, details });
});

export default router;
