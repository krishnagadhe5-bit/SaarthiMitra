import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str, oneOf, intParam, pageParams, likeTerm, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { toPaise, commissionFor } from '../lib/money.js';
import { getNumberSetting } from '../lib/settings.js';
import { dateRange } from '../lib/range.js';
import { toCsv, sendCsv } from '../lib/csv.js';

// No payment gateway is connected. Every row here is entered by finance staff
// (cash collected, UPI received, etc.) against a completed request. Nothing is generated.
const router = Router();
router.use(requirePermission('finance.view'));

const METHODS = ['cash', 'upi', 'card', 'bank_transfer', 'other'];
const SETTLE_METHODS = ['cash', 'upi', 'bank_transfer', 'other'];
const rupees = (p) => (p / 100).toFixed(2);

async function nextId(db, table, prefix) {
  const last = (await db.prepare(`SELECT id FROM ${table} WHERE id LIKE ? ORDER BY id DESC LIMIT 1`).get(`${prefix}%`))?.id;
  return `${prefix}${String((last ? Number(last.slice(prefix.length)) : 0) + 1).padStart(6, '0')}`;
}
/** A timestamp that is valid and not in the future (5 min clock tolerance). */
function pastIso(v, name) {
  const s = str(v, name, { required: true, max: 40 });
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw badRequest(`${name} is not a valid date and time.`);
  if (t > Date.now() + 5 * 60000) throw badRequest(`${name} can't be in the future.`);
  if (t < Date.now() - 400 * 86400000) throw badRequest(`${name} is more than 400 days ago.`);
  return new Date(t).toISOString();
}

/* ---------------- Transactions ---------------- */
function txFilters(req) {
  const where = [];
  const params = [];
  const q = str(req.query.q, 'Search', { max: 100 });
  if (q) {
    const l = likeTerm(q);
    where.push(`(t.id ILIKE ? ESCAPE '\\' OR t.request_id ILIKE ? ESCAPE '\\' OR t.reference ILIKE ? ESCAPE '\\' OR m.name ILIKE ? ESCAPE '\\')`);
    params.push(l, l, l, l);
  }
  const status = oneOf(req.query.status, 'Status', ['success', 'failed', 'refunded']);
  if (status) { where.push('t.status = ?'); params.push(status); }
  const method = oneOf(req.query.method, 'Method', METHODS);
  if (method) { where.push('t.method = ?'); params.push(method); }
  const collected = oneOf(req.query.collectedBy, 'Collected by', ['platform', 'mechanic']);
  if (collected) { where.push('t.collected_by = ?'); params.push(collected); }
  if (req.query.mechanicId) { where.push('t.mechanic_id = ?'); params.push(intParam(req.query.mechanicId, 'mechanic')); }
  if (req.query.from || req.query.to) {
    const r = dateRange(req.query, { maxDays: 731 });
    where.push('t.received_at >= ? AND t.received_at < ?');
    params.push(r.startIso, r.endIso);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}
const TX_FROM = `FROM transactions t JOIN mechanics m ON m.id = t.mechanic_id JOIN users u ON u.id = t.user_id
  JOIN requests r ON r.id = t.request_id JOIN service_categories c ON c.id = r.category_id LEFT JOIN staff s ON s.id = t.recorded_by`;

router.get('/transactions', async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const f = txFilters(req);
  const totals = await db.prepare(`SELECT COUNT(*) AS n,
      COALESCE(SUM(CASE WHEN t.status = 'success' THEN t.amount_paise END), 0) AS success_paise,
      COALESCE(SUM(CASE WHEN t.status = 'refunded' THEN t.amount_paise END), 0) AS refunded_paise,
      COUNT(*) FILTER (WHERE t.status = 'failed') AS failed
    ${TX_FROM} ${f.sql}`).get(...f.params);
  const items = await db.prepare(`SELECT t.id, t.request_id, t.amount_paise, t.method, t.collected_by, t.status, t.reference, t.commission_paise,
      t.commission_bp, t.received_at, t.recorded_at, t.is_demo, m.id AS mechanic_id, m.name AS mechanic_name, u.name AS customer_name,
      r.city, c.name AS category, s.name AS recorded_by_name
    ${TX_FROM} ${f.sql} ORDER BY t.received_at DESC, t.id DESC LIMIT ? OFFSET ?`).all(...f.params, pageSize, offset);
  res.json({
    items, total: totals.n, page, pageSize,
    totals: { success_paise: totals.success_paise, refunded_paise: totals.refunded_paise, failed: totals.failed ?? 0 },
    commissionPercent: await getNumberSetting('commission_percent'),
  });
});

router.get('/transactions/export', async (req, res) => {
  const f = txFilters(req);
  const rows = await getDb().prepare(`SELECT t.*, m.name AS mechanic_name, u.name AS customer_name, r.city, c.name AS category, s.name AS recorded_by_name
    ${TX_FROM} ${f.sql} ORDER BY t.received_at DESC LIMIT 50000`).all(...f.params);
  await tx(async () => await audit(req, 'export.transactions', { summary: `Exported ${rows.length} transactions` }));
  sendCsv(res, `transactions_${new Date().toISOString().slice(0, 10)}.csv`, toCsv([
    { label: 'Transaction', key: 'id' }, { label: 'Request', key: 'request_id' }, { label: 'Received (UTC)', key: 'received_at' },
    { label: 'Status', key: 'status' }, { label: 'Amount (INR)', value: (r) => rupees(r.amount_paise) },
    { label: 'Commission (INR)', value: (r) => rupees(r.commission_paise) }, { label: 'Commission %', value: (r) => r.commission_bp / 100 },
    { label: 'Method', key: 'method' }, { label: 'Collected by', key: 'collected_by' }, { label: 'Reference', key: 'reference' },
    { label: 'Mechanic', key: 'mechanic_name' }, { label: 'Customer', key: 'customer_name' }, { label: 'City', key: 'city' },
    { label: 'Service', key: 'category' }, { label: 'Refund reason', key: 'refund_reason' }, { label: 'Failure reason', key: 'failure_reason' },
    { label: 'Recorded by', key: 'recorded_by_name' }, { label: 'Demo data', value: (r) => (r.is_demo ? 'yes' : 'no') },
  ], rows));
});

router.get('/transactions/:id', async (req, res) => {
  const id = str(req.params.id, 'Transaction', { required: true, max: 20 });
  const t = await getDb().prepare(`SELECT t.*, m.name AS mechanic_name, u.name AS customer_name, r.city, r.status AS request_status, c.name AS category,
      s.name AS recorded_by_name, rs.name AS refunded_by_name
    ${TX_FROM} LEFT JOIN staff rs ON rs.id = t.refunded_by WHERE t.id = ?`).get(id);
  if (!t) throw notFound('Transaction');
  res.json(t);
});

/** Completed requests that don't yet have a successful payment recorded. */
router.get('/payable-requests', requirePermission('finance.manage'), async (req, res) => {
  const q = str(req.query.q, 'Search', { max: 60 });
  const l = q ? likeTerm(q) : null;
  const items = await getDb().prepare(`SELECT r.id, r.completed_at, r.city, r.is_demo, c.name AS category, u.name AS customer_name, m.id AS mechanic_id, m.name AS mechanic_name
    FROM requests r JOIN users u ON u.id = r.user_id JOIN mechanics m ON m.id = r.mechanic_id JOIN service_categories c ON c.id = r.category_id
    WHERE r.status = 'completed' AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.request_id = r.id AND t.status = 'success')
    ${l ? `AND (r.id ILIKE ? ESCAPE '\\' OR u.name ILIKE ? ESCAPE '\\' OR m.name ILIKE ? ESCAPE '\\')` : ''}
    ORDER BY r.completed_at DESC LIMIT 20`).all(...(l ? [l, l, l] : []));
  res.json({ items });
});

router.post('/transactions', requirePermission('finance.manage'), async (req, res) => {
  const b = req.body ?? {};
  const requestId = str(b.requestId, 'Request', { required: true, max: 40 });
  const amount = toPaise(b.amount);
  const method = oneOf(b.method, 'Method', METHODS, { required: true });
  const collectedBy = oneOf(b.collectedBy, 'Collected by', ['platform', 'mechanic'], { required: true });
  const status = oneOf(b.status, 'Status', ['success', 'failed']) ?? 'success';
  const reference = str(b.reference, 'Reference', { max: 100 });
  const note = str(b.note, 'Note', { max: 500 });
  const failureReason = status === 'failed' ? str(b.failureReason, 'Failure reason', { required: true, min: 3, max: 300 }) : null;
  const receivedAt = pastIso(b.receivedAt, 'Payment time');
  if (['upi', 'card', 'bank_transfer'].includes(method) && status === 'success' && !reference) {
    throw badRequest('Enter the transaction reference (UTR / approval code) for non-cash payments.');
  }
  const pct = await getNumberSetting('commission_percent');
  if (pct == null) throw conflict('Set the platform commission in Settings before recording payments.');
  const bp = Math.round(pct * 100);

  const id = await tx(async (db) => {
    const r = await db.prepare('SELECT id, status, user_id, mechanic_id, is_demo, created_at FROM requests WHERE id = ?').get(requestId);
    if (!r) throw notFound('Request');
    if (r.status !== 'completed') throw conflict('Payments can only be recorded for completed requests.');
    if (!r.mechanic_id) throw conflict('This request has no mechanic.');
    if (Date.parse(receivedAt) < Date.parse(r.created_at)) throw badRequest('Payment time is before the request was raised.');
    if (status === 'success' && await db.prepare("SELECT 1 FROM transactions WHERE request_id = ? AND status = 'success'").get(requestId)) {
      throw conflict('This request already has a successful payment. Refund it first if it was recorded wrongly.');
    }
    const newId = await nextId(db, 'transactions', 'SM-P-');
    const commission = status === 'success' ? commissionFor(amount, bp) : 0;
    await db.prepare(`INSERT INTO transactions (id, request_id, user_id, mechanic_id, amount_paise, method, collected_by, status, reference,
      commission_bp, commission_paise, received_at, note, failure_reason, recorded_by, recorded_at, is_demo)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(newId, requestId, r.user_id, r.mechanic_id, amount, method, collectedBy, status, reference ?? null, bp, commission,
        receivedAt, note ?? null, failureReason, req.staff.id, nowIso(), r.is_demo);
    await audit(req, status === 'success' ? 'finance.payment' : 'finance.payment_failed', {
      entityType: 'transaction', entityId: newId,
      summary: `${status === 'success' ? 'Recorded' : 'Recorded failed'} payment ₹${rupees(amount)} (${method}) for ${requestId}`,
      details: { amount_paise: amount, method, collectedBy, reference, commission_bp: bp },
    });
    return newId;
  });
  res.status(201).json({ ok: true, id });
});

router.post('/transactions/:id/refund', requirePermission('finance.manage'), async (req, res) => {
  const id = str(req.params.id, 'Transaction', { required: true, max: 20 });
  const reason = str(req.body?.reason, 'Reason', { required: true, min: 5, max: 500 });
  await tx(async (db) => {
    const t = await db.prepare('SELECT id, status, amount_paise, request_id FROM transactions WHERE id = ?').get(id);
    if (!t) throw notFound('Transaction');
    if (t.status !== 'success') throw conflict('Only successful payments can be refunded.');
    await db.prepare("UPDATE transactions SET status = 'refunded', refund_reason = ?, refunded_at = ?, refunded_by = ? WHERE id = ?")
      .run(reason, nowIso(), req.staff.id, id);
    await audit(req, 'finance.refund', { entityType: 'transaction', entityId: id, summary: `Refunded ₹${rupees(t.amount_paise)} on ${t.request_id}`, details: { reason } });
  });
  res.json({ ok: true });
});

/* ---------------- Revenue ---------------- */
router.get('/revenue', async (req, res) => {
  const db = getDb();
  const range = dateRange(req.query, { defaultDays: 90, maxDays: 731 });
  const p = [range.startIso, range.endIso];
  const W = 't.received_at >= ? AND t.received_at < ?';
  const sums = await db.prepare(`SELECT
      COUNT(CASE WHEN t.status = 'success' THEN 1 END) AS payments,
      COALESCE(SUM(CASE WHEN t.status = 'success' THEN t.amount_paise END), 0) AS gross,
      COALESCE(SUM(CASE WHEN t.status = 'success' THEN t.commission_paise END), 0) AS commission,
      COUNT(CASE WHEN t.status = 'refunded' THEN 1 END) AS refunds,
      COALESCE(SUM(CASE WHEN t.status = 'refunded' THEN t.amount_paise END), 0) AS refunded,
      COUNT(CASE WHEN t.status = 'failed' THEN 1 END) AS failed
    FROM transactions t WHERE ${W}`).get(...p);
  const completed = (await db.prepare("SELECT COUNT(*) AS n FROM requests WHERE status = 'completed' AND completed_at >= ? AND completed_at < ?").get(...p)).n;
  const unpaid = (await db.prepare(`SELECT COUNT(*) AS n FROM requests r WHERE r.status = 'completed' AND r.completed_at >= ? AND r.completed_at < ?
    AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.request_id = r.id AND t.status = 'success')`).get(...p)).n;

  const monthly = await db.prepare(`SELECT substr(t.received_at, 1, 7) AS month, SUM(t.amount_paise) AS gross, SUM(t.commission_paise) AS commission, COUNT(*) AS payments
    FROM transactions t WHERE t.status = 'success' AND ${W} GROUP BY month ORDER BY month`).all(...p);
  const group = async (expr, join = '') => await db.prepare(`SELECT ${expr} AS label, SUM(t.amount_paise) AS gross, SUM(t.commission_paise) AS commission, COUNT(*) AS payments
    FROM transactions t JOIN requests r ON r.id = t.request_id ${join} WHERE t.status = 'success' AND ${W} GROUP BY label ORDER BY gross DESC`).all(...p);

  res.json({
    range: { from: range.from, to: range.to },
    totals: { ...sums, net_to_mechanics: sums.gross - sums.commission, completed_requests: completed, unpaid_completed: unpaid },
    monthly,
    byCategory: await group('c.name', 'JOIN service_categories c ON c.id = r.category_id'),
    byCity: await group("COALESCE(r.city, 'Unknown')"),
    byMethod: await group('t.method'),
    commissionPercent: await getNumberSetting('commission_percent'),
  });
});

/* ---------------- Settlements (payouts) ---------------- */
// balance > 0: SaarthiMitra owes the mechanic. balance < 0: the mechanic owes commission.
const BALANCE_SQL = `
  SELECT m.id, m.name, m.city, m.is_demo,
    COALESCE((SELECT SUM(amount_paise - commission_paise) FROM transactions WHERE mechanic_id = m.id AND status = 'success' AND collected_by = 'platform'), 0) AS owed_to_mechanic,
    COALESCE((SELECT SUM(commission_paise) FROM transactions WHERE mechanic_id = m.id AND status = 'success' AND collected_by = 'mechanic'), 0) AS owed_by_mechanic,
    COALESCE((SELECT SUM(amount_paise) FROM payouts WHERE mechanic_id = m.id AND status = 'completed' AND direction = 'to_mechanic'), 0) AS paid_to_mechanic,
    COALESCE((SELECT SUM(amount_paise) FROM payouts WHERE mechanic_id = m.id AND status = 'completed' AND direction = 'from_mechanic'), 0) AS received_from_mechanic,
    (SELECT COUNT(*) FROM transactions WHERE mechanic_id = m.id AND status = 'success') AS payments,
    (SELECT MAX(paid_at) FROM payouts WHERE mechanic_id = m.id AND status = 'completed') AS last_settled_at
  FROM mechanics m`;
const withBalance = (r) => ({ ...r, balance: r.owed_to_mechanic - r.owed_by_mechanic - r.paid_to_mechanic + r.received_from_mechanic });
async function balanceOf(db, mechanicId) {
  const r = await db.prepare(`${BALANCE_SQL} WHERE m.id = ?`).get(mechanicId);
  return r ? withBalance(r) : null;
}

router.get('/balances', async (req, res) => {
  const db = getDb();
  const q = str(req.query.q, 'Search', { max: 100 });
  const rows = (await db.prepare(`${BALANCE_SQL} WHERE (EXISTS (SELECT 1 FROM transactions t WHERE t.mechanic_id = m.id) OR EXISTS (SELECT 1 FROM payouts p WHERE p.mechanic_id = m.id))
    ${q ? "AND m.name ILIKE ? ESCAPE '\\'" : ''}`).all(...(q ? [likeTerm(q)] : []))).map(withBalance);
  const filter = oneOf(req.query.filter, 'Filter', ['owed', 'owing', 'settled']);
  const items = rows.filter((r) => !filter || (filter === 'owed' ? r.balance > 0 : filter === 'owing' ? r.balance < 0 : r.balance === 0))
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  res.json({
    items,
    totals: {
      payable: rows.reduce((s, r) => s + Math.max(0, r.balance), 0),
      receivable: rows.reduce((s, r) => s + Math.max(0, -r.balance), 0),
    },
  });
});

router.get('/balances/:mechanicId', async (req, res) => {
  const db = getDb();
  const id = intParam(req.params.mechanicId, 'mechanic');
  const balance = await balanceOf(db, id);
  if (!balance) throw notFound('Mechanic');
  const payouts = await db.prepare(`SELECT p.*, s.name AS recorded_by_name FROM payouts p LEFT JOIN staff s ON s.id = p.recorded_by
    WHERE p.mechanic_id = ? ORDER BY p.paid_at DESC`).all(id);
  const transactions = await db.prepare(`SELECT id, request_id, amount_paise, commission_paise, method, collected_by, status, received_at
    FROM transactions WHERE mechanic_id = ? ORDER BY received_at DESC LIMIT 100`).all(id);
  res.json({ balance, payouts, transactions });
});

router.post('/payouts', requirePermission('finance.manage'), async (req, res) => {
  const b = req.body ?? {};
  const mechanicId = intParam(b.mechanicId, 'mechanic');
  const direction = oneOf(b.direction, 'Direction', ['to_mechanic', 'from_mechanic'], { required: true });
  const amount = toPaise(b.amount);
  const method = oneOf(b.method, 'Method', SETTLE_METHODS, { required: true });
  const reference = str(b.reference, 'Reference', { max: 100 });
  const note = str(b.note, 'Note', { max: 500 });
  const paidAt = pastIso(b.paidAt, 'Settlement time');
  if (method !== 'cash' && !reference) throw badRequest('Enter the transfer reference for non-cash settlements.');

  const id = await tx(async (db) => {
    const bal = await balanceOf(db, mechanicId);
    if (!bal) throw notFound('Mechanic');
    // Never pay out more than is owed, or collect more than the mechanic owes.
    const max = direction === 'to_mechanic' ? Math.max(0, bal.balance) : Math.max(0, -bal.balance);
    if (amount > max) {
      throw conflict(max === 0
        ? (direction === 'to_mechanic' ? 'Nothing is owed to this mechanic.' : 'This mechanic owes nothing.')
        : `Amount is more than the outstanding ₹${rupees(max)}.`);
    }
    const newId = await nextId(db, 'payouts', 'SM-PO-');
    await db.prepare(`INSERT INTO payouts (id, mechanic_id, direction, amount_paise, method, reference, note, paid_at, recorded_by, recorded_at, is_demo)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(newId, mechanicId, direction, amount, method, reference ?? null, note ?? null, paidAt, req.staff.id, nowIso(), bal.is_demo);
    await audit(req, 'finance.settlement', {
      entityType: 'payout', entityId: newId,
      summary: `${direction === 'to_mechanic' ? 'Paid' : 'Received from'} ${bal.name} ₹${rupees(amount)} (${method})`,
      details: { mechanicId, direction, amount_paise: amount, method, reference },
    });
    return newId;
  });
  res.status(201).json({ ok: true, id });
});

router.post('/payouts/:id/void', requirePermission('finance.manage'), async (req, res) => {
  const id = str(req.params.id, 'Settlement', { required: true, max: 20 });
  const reason = str(req.body?.reason, 'Reason', { required: true, min: 5, max: 500 });
  await tx(async (db) => {
    const p = await db.prepare('SELECT id, status, amount_paise, mechanic_id FROM payouts WHERE id = ?').get(id);
    if (!p) throw notFound('Settlement');
    if (p.status === 'void') throw conflict('Already void.');
    await db.prepare("UPDATE payouts SET status = 'void', void_reason = ? WHERE id = ?").run(reason, id);
    await audit(req, 'finance.settlement_void', { entityType: 'payout', entityId: id, summary: `Voided settlement ${id} (₹${rupees(p.amount_paise)})`, details: { reason } });
  });
  res.json({ ok: true });
});

export default router;
