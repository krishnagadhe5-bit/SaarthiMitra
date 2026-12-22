import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str, oneOf, intParam, pageParams, likeTerm, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { toPaise, commissionFor, isUniqueViolation, retryOnIdClash, UNRECORDED_SQL, overdueCutoff } from '../lib/money.js';
import { UNRECORDED_ALERT_DAYS } from '../lib/constants.js';
import { notifyMechanic } from '../lib/mobile.js';
import { getNumberSetting } from '../lib/settings.js';
import { dateRange, sqlIstMonth } from '../lib/range.js';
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
/** What the mechanic's completion report charged for a request, in paise (null when there is no report). */
async function expectedPaise(db, requestId) {
  const row = await db.prepare('SELECT completion FROM request_app WHERE request_id = ?').get(requestId);
  if (!row?.completion) return null;
  try {
    const amount = Number(JSON.parse(row.completion).amount);
    return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : null;
  } catch { return null; }
}
/** Takes a row lock on the mechanic so settlements and refunds for the same mechanic run one after the other. */
const lockMechanic = (db, mechanicId) => db.prepare('SELECT id FROM mechanics WHERE id = ? FOR UPDATE').get(mechanicId);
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
      COUNT(*) FILTER (WHERE t.status = 'failed') AS failed,
      COUNT(*) FILTER (WHERE t.status = 'success' AND t.expected_paise IS NOT NULL AND t.expected_paise <> t.amount_paise) AS mismatches
    ${TX_FROM} ${f.sql}`).get(...f.params);
  const items = await db.prepare(`SELECT t.id, t.request_id, t.amount_paise, t.method, t.collected_by, t.status, t.reference, t.commission_paise,
      t.commission_bp, t.received_at, t.recorded_at, t.is_demo, t.expected_paise, t.mismatch_reason,
      (t.expected_paise IS NOT NULL AND t.expected_paise <> t.amount_paise) AS mismatch, m.id AS mechanic_id, m.name AS mechanic_name, u.name AS customer_name,
      r.city, c.name AS category, s.name AS recorded_by_name
    ${TX_FROM} ${f.sql} ORDER BY t.received_at DESC, t.id DESC LIMIT ? OFFSET ?`).all(...f.params, pageSize, offset);
  res.json({
    items: items.map((t) => ({ ...t, mismatch: !!t.mismatch })), total: totals.n, page, pageSize,
    totals: { success_paise: totals.success_paise, refunded_paise: totals.refunded_paise, failed: totals.failed ?? 0, mismatches: totals.mismatches ?? 0 },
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
    { label: 'Mechanic report (INR)', value: (r) => (r.expected_paise == null ? '' : rupees(r.expected_paise)) }, { label: 'Amount mismatch reason', key: 'mismatch_reason' },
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

/**
 * Completed requests that don't yet have a successful payment recorded. Each carries the amount the mechanic's
 * completion report charged (to pre-fill the form) and `overdue` once it has waited UNRECORDED_ALERT_DAYS.
 * Overdue ones are listed first. `overdueTotal` counts every overdue request, not only the ones in this page.
 */
router.get('/payable-requests', requirePermission('finance.manage'), async (req, res) => {
  const q = str(req.query.q, 'Search', { max: 60 });
  const l = q ? likeTerm(q) : null;
  const db = getDb();
  const cutoff = overdueCutoff();
  const rows = await db.prepare(`SELECT r.id, r.completed_at, r.city, r.is_demo, c.name AS category, u.name AS customer_name, m.id AS mechanic_id, m.name AS mechanic_name,
      a.completion, (r.completed_at < ?) AS overdue
    FROM requests r JOIN users u ON u.id = r.user_id JOIN mechanics m ON m.id = r.mechanic_id JOIN service_categories c ON c.id = r.category_id
    LEFT JOIN request_app a ON a.request_id = r.id
    WHERE ${UNRECORDED_SQL}
    ${l ? `AND (r.id ILIKE ? ESCAPE '\\' OR u.name ILIKE ? ESCAPE '\\' OR m.name ILIKE ? ESCAPE '\\')` : ''}
    ORDER BY (r.completed_at < ?) DESC, r.completed_at DESC LIMIT 20`).all(cutoff, ...(l ? [l, l, l] : []), cutoff);
  const overdueTotal = (await db.prepare(`SELECT COUNT(*) AS n FROM requests r WHERE ${UNRECORDED_SQL} AND r.completed_at < ?`).get(cutoff)).n;
  const items = rows.map(({ completion, overdue, ...r }) => {
    let reported = null; let byStaff = false;
    try {
      const c = completion ? JSON.parse(completion) : null;
      if (c && Number(c.amount) > 0) { reported = Math.round(Number(c.amount) * 100); byStaff = !!c.enteredByStaff; }
    } catch { /* an unreadable report simply pre-fills nothing */ }
    return { ...r, expected_paise: reported, entered_by_staff: byStaff, overdue: !!overdue, days_waiting: Math.floor((Date.now() - Date.parse(r.completed_at)) / 86400_000) };
  });
  res.json({ items, overdueTotal, alertDays: UNRECORDED_ALERT_DAYS });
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
  const mismatchReason = str(b.mismatchReason, 'Reason for the different amount', { max: 300 });
  const failureReason = status === 'failed' ? str(b.failureReason, 'Failure reason', { required: true, min: 3, max: 300 }) : null;
  const receivedAt = pastIso(b.receivedAt, 'Payment time');
  if (['upi', 'card', 'bank_transfer'].includes(method) && status === 'success' && !reference) {
    throw badRequest('Enter the transaction reference (UTR / approval code) for non-cash payments.');
  }
  const pct = await getNumberSetting('commission_percent');
  if (pct == null) throw conflict('Set the platform commission in Settings before recording payments.');
  const bp = Math.round(pct * 100);

  const dupMessage = 'This request already has a successful payment. Refund it first if it was recorded wrongly.';
  const id = await retryOnIdClash(() => tx(async (db) => {
    const r = await db.prepare('SELECT id, status, user_id, mechanic_id, is_demo, created_at FROM requests WHERE id = ?').get(requestId);
    if (!r) throw notFound('Request');
    if (r.status !== 'completed') throw conflict('Payments can only be recorded for completed requests.');
    if (!r.mechanic_id) throw conflict('This request has no mechanic.');
    if (Date.parse(receivedAt) < Date.parse(r.created_at)) throw badRequest('Payment time is before the request was raised.');
    if (status === 'success' && await db.prepare("SELECT 1 FROM transactions WHERE request_id = ? AND status = 'success'").get(requestId)) {
      throw conflict(dupMessage);
    }
    // The mechanic's report says what the job cost. A different amount is allowed, but only with a reason; both are kept.
    const expected = await expectedPaise(db, requestId);
    const differs = expected != null && expected !== amount;
    if (status === 'success' && differs && (mismatchReason?.length ?? 0) < 5) {
      throw badRequest(`The mechanic's report charged ₹${rupees(expected)} but you entered ₹${rupees(amount)}. Say why the amount is different (at least 5 characters).`);
    }
    const newId = await nextId(db, 'transactions', 'SM-P-');
    const commission = status === 'success' ? commissionFor(amount, bp) : 0;
    await db.prepare(`INSERT INTO transactions (id, request_id, user_id, mechanic_id, amount_paise, method, collected_by, status, reference,
      commission_bp, commission_paise, received_at, note, failure_reason, recorded_by, recorded_at, is_demo, expected_paise, mismatch_reason)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(newId, requestId, r.user_id, r.mechanic_id, amount, method, collectedBy, status, reference ?? null, bp, commission,
        receivedAt, note ?? null, failureReason, req.staff.id, nowIso(), r.is_demo, expected, status === 'success' && differs ? mismatchReason : null);
    await audit(req, status === 'success' ? 'finance.payment' : 'finance.payment_failed', {
      entityType: 'transaction', entityId: newId,
      summary: `${status === 'success' ? 'Recorded' : 'Recorded failed'} payment ₹${rupees(amount)} (${method}) for ${requestId}${status === 'success' && differs ? ` (mechanic report ₹${rupees(expected)})` : ''}`,
      details: { amount_paise: amount, method, collectedBy, reference, commission_bp: bp, expected_paise: expected, mismatch_reason: differs ? mismatchReason : undefined },
    });
    return newId;
  })).catch((err) => {
    // Two staff members recorded a payment for the same request at the same moment: the database kept only one.
    if (isUniqueViolation(err, 'uq_tx_one_success_per_request')) throw conflict(dupMessage);
    throw err;
  });
  res.status(201).json({ ok: true, id });
});

router.post('/transactions/:id/refund', requirePermission('finance.manage'), async (req, res) => {
  const id = str(req.params.id, 'Transaction', { required: true, max: 20 });
  const reason = str(req.body?.reason, 'Reason', { required: true, min: 5, max: 500 });
  await tx(async (db) => {
    const t = await db.prepare('SELECT id, amount_paise, request_id, mechanic_id FROM transactions WHERE id = ?').get(id);
    if (!t) throw notFound('Transaction');
    await lockMechanic(db, t.mechanic_id);
    if ((await db.prepare('SELECT status FROM transactions WHERE id = ?').get(id)).status !== 'success') throw conflict('Only successful payments can be refunded.');
    await db.prepare("UPDATE transactions SET status = 'refunded', refund_reason = ?, refunded_at = ?, refunded_by = ? WHERE id = ?")
      .run(reason, nowIso(), req.staff.id, id);
    // Refunding money SaarthiMitra already paid out can leave the mechanic owing the platform: tell them.
    const bal = await balanceOf(db, t.mechanic_id);
    if (bal && bal.balance < 0) {
      await notifyMechanic(db, t.mechanic_id, 'paid',
        `The payment of Rs ${rupees(t.amount_paise)} for request ${t.request_id} was refunded to the customer. You now owe SaarthiMitra Rs ${rupees(-bal.balance)}. We will contact you to settle it.`, t.request_id);
    }
    await audit(req, 'finance.refund', { entityType: 'transaction', entityId: id, summary: `Refunded ₹${rupees(t.amount_paise)} on ${t.request_id}`, details: { reason, balance_after_paise: bal?.balance } });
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
      COALESCE(SUM(CASE WHEN t.status = 'success' AND t.collected_by = 'platform' THEN t.commission_paise END), 0) AS commission_platform_held,
      COALESCE(SUM(CASE WHEN t.status = 'success' AND t.collected_by = 'mechanic' THEN t.commission_paise END), 0) AS commission_mechanic_held,
      COUNT(CASE WHEN t.status = 'refunded' THEN 1 END) AS refunds,
      COALESCE(SUM(CASE WHEN t.status = 'refunded' THEN t.amount_paise END), 0) AS refunded,
      COUNT(CASE WHEN t.status = 'failed' THEN 1 END) AS failed
    FROM transactions t WHERE ${W}`).get(...p);
  const completed = (await db.prepare("SELECT COUNT(*) AS n FROM requests WHERE status = 'completed' AND completed_at >= ? AND completed_at < ?").get(...p)).n;
  const unpaid = (await db.prepare(`SELECT COUNT(*) AS n FROM requests r WHERE r.status = 'completed' AND r.completed_at >= ? AND r.completed_at < ?
    AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.request_id = r.id AND t.status = 'success')`).get(...p)).n;

  // Commission has two states. "Collected" is commission SaarthiMitra actually holds: it kept it from payments
  // it received itself, plus what mechanics paid back in settlements. "Receivable" is what mechanics still owe
  // right now (all time, not limited to the range): commission on payments the mechanic took in cash, not yet paid back.
  const receivedBack = (await db.prepare(`SELECT COALESCE(SUM(amount_paise), 0) AS n FROM payouts
    WHERE status = 'completed' AND direction = 'from_mechanic' AND paid_at >= ? AND paid_at < ?`).get(...p)).n;
  const receivable = (await db.prepare(BALANCE_SQL).all()).map(withBalance).reduce((s, r) => s + Math.max(0, -r.balance), 0);
  // A refund stays in the month the payment was received (received_at), so "refunded" sits beside that month's gross.
  const monthly = await db.prepare(`SELECT ${sqlIstMonth('t.received_at')} AS month,
      COALESCE(SUM(CASE WHEN t.status = 'success' THEN t.amount_paise END), 0) AS gross,
      COALESCE(SUM(CASE WHEN t.status = 'success' THEN t.commission_paise END), 0) AS commission,
      COUNT(CASE WHEN t.status = 'success' THEN 1 END) AS payments,
      COALESCE(SUM(CASE WHEN t.status = 'refunded' THEN t.amount_paise END), 0) AS refunded
    FROM transactions t WHERE t.status IN ('success','refunded') AND ${W} GROUP BY month ORDER BY month`).all(...p);
  const group = async (expr, join = '') => await db.prepare(`SELECT ${expr} AS label, SUM(t.amount_paise) AS gross, SUM(t.commission_paise) AS commission, COUNT(*) AS payments
    FROM transactions t JOIN requests r ON r.id = t.request_id ${join} WHERE t.status = 'success' AND ${W} GROUP BY label ORDER BY gross DESC`).all(...p);

  res.json({
    range: { from: range.from, to: range.to },
    totals: {
      ...sums,
      commission_collected: sums.commission_platform_held + receivedBack,
      commission_received_from_mechanics: receivedBack,
      commission_receivable: receivable,
      // The mechanics' share is gross minus the commission earned, whoever held the money; who holds it only affects settlements.
      net_to_mechanics: sums.gross - sums.commission,
      completed_requests: completed, unpaid_completed: unpaid,
      unrecorded_overdue: (await db.prepare(`SELECT COUNT(*) AS n FROM requests r WHERE ${UNRECORDED_SQL} AND r.completed_at < ?`).get(overdueCutoff())).n,
      unrecorded_alert_days: UNRECORDED_ALERT_DAYS,
    },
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

  const id = await retryOnIdClash(() => tx(async (db) => {
    // Lock the mechanic first: a second settlement for the same mechanic waits here and then sees the updated balance.
    if (!await lockMechanic(db, mechanicId)) throw notFound('Mechanic');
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
  }));
  res.status(201).json({ ok: true, id });
});

router.post('/payouts/:id/void', requirePermission('finance.manage'), async (req, res) => {
  const id = str(req.params.id, 'Settlement', { required: true, max: 20 });
  const reason = str(req.body?.reason, 'Reason', { required: true, min: 5, max: 500 });
  await tx(async (db) => {
    const p = await db.prepare('SELECT id, status, amount_paise, mechanic_id FROM payouts WHERE id = ?').get(id);
    if (!p) throw notFound('Settlement');
    await lockMechanic(db, p.mechanic_id);
    if ((await db.prepare('SELECT status FROM payouts WHERE id = ?').get(id)).status === 'void') throw conflict('Already void.');
    await db.prepare("UPDATE payouts SET status = 'void', void_reason = ? WHERE id = ?").run(reason, id);
    await audit(req, 'finance.settlement_void', { entityType: 'payout', entityId: id, summary: `Voided settlement ${id} (₹${rupees(p.amount_paise)})`, details: { reason } });
  });
  res.json({ ok: true });
});

export default router;
