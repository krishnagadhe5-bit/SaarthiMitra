// Money rules: the mechanic's completion amount against what finance records, the per-job cap, staff completing a job,
// unrecorded-payment alerts, refunds, one successful payment per request, settlements that cannot overpay, the
// commission collected / receivable split, and the mechanic completion rate. A separate file from the others so the
// staff sign-in rate limit is not shared: it signs in once.
import { test as plain, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const uploads = mkdtempSync(join(tmpdir(), 'sm-admin-uploads-'));
process.env.SM_UPLOAD_DIR = uploads;
after(() => rmSync(uploads, { recursive: true, force: true }));

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, getDb, login } = ctx;
const { isUniqueViolation, retryOnIdClash } = await import('../src/lib/money.js');

const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PNG = `data:image/png;base64,${PNG_BYTES.toString('base64')}`;
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });
const PUNE = { lat: 18.46, lng: 73.85 };
const BREAKDOWN = { lat: 18.45, lng: 73.86 };
const db = getDb();

async function newDriver(phone, fullName) {
  const reg = await app('POST', '/auth/register', { body: { fullName, countryCode: '+91', phone, address: '12 Market Road', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'mr' } });
  const v = await app('POST', '/auth/verify-otp', { body: { countryCode: '+91', phone, otp: reg.json.devOtp, purpose: 'REGISTER' } });
  assert.equal(v.status, 200);
  return v.json.accessToken;
}
async function newMechanic(mobile, fullName) {
  const sent = await app('POST', '/mechanic/otp/send', { body: { mobile } });
  await app('POST', '/mechanic/otp/verify', { body: { mobile, code: sent.json.demoCode } });
  const reg = await app('POST', '/mechanic/register', { body: { personal: { fullName, photo: PNG, mobile, email: '', language: 'Marathi', experienceYears: '8', bio: '' } } });
  assert.equal(reg.status, 201);
  const token = reg.json.token;
  const patch = {
    garage: { type: 'own', name: `${fullName} Garage`, address: 'Katraj Bypass, NH-48', city: 'Pune', district: 'Pune', state: 'Maharashtra', pin: '411046', location: PUNE, photos: [PNG], phone: mobile, staffCount: '2' },
    skills: { selected: ['engine'], experience: {}, vehicleTypes: ['Heavy truck'], tools: '', roadside: true, hasServiceVehicle: false },
    availability: { days: ['Mon'], from: '08:00', to: '20:00', emergency247: false, serviceAreas: 'Pune, NH-48', maxDistanceKm: 30, available: true },
    documents: { idType: 'Aadhaar', idProof: { name: 'aadhaar.png', data: PNG }, certificates: [] },
  };
  assert.equal((await app('PATCH', '/mechanic/me', { token, body: { patch, completedStep: 5 } })).status, 200);
  assert.equal((await app('POST', '/mechanic/submit', { token })).status, 200);
  const id = (await db.prepare('SELECT mechanic_id FROM mechanic_accounts WHERE id = ?').get(Number(reg.json.mechanic.id))).mechanic_id;
  await db.prepare("UPDATE mechanics SET verification_status = 'verified', availability = 'online' WHERE id = ?").run(id);
  return { token, id, accountId: Number(reg.json.mechanic.id) };
}
let seq = 0;
const sos = (token) => app('POST', '/requests/breakdown', {
  token, body: { clientRequestId: `money-ref-${++seq}`, truckId: null, category: 'OVERHEATING', description: 'Steam from the radiator', location: { ...BREAKDOWN, address: 'NH-48 near Katraj', city: 'Pune', state: 'Maharashtra', source: 'GPS' } },
});
const nowIso = () => new Date().toISOString();

let admin;
let driver;
let mech;
const staff = (method, path, body) => call(method, path, { cookie: admin, body });
// Runs once, at the start of the first test (the server is listening by then).
let ready;
const init = () => (ready ??= (async () => {
  admin = await login('super_admin'); // the only staff sign-in of this file
  assert.equal((await staff('PUT', '/settings', { commission_percent: 10 })).status, 200);
  driver = await newDriver('9922200001', 'Money Driver');
  mech = await newMechanic('9922200002', 'Money Mechanic');
})());
const test = (name, fn) => plain(name, async () => { await init(); await fn(); });

/** A request the mechanic accepted and reached; the caller decides how it finishes. */
async function arrivedJob(m = mech, token = driver) {
  const id = (await sos(token)).json.id;
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: m.token })).status, 200);
  assert.equal((await app('POST', `/mechanic/jobs/${id}/trip`, { token: m.token, body: { to: 'arrived', by: 'manual', lat: 18.4501, lng: 73.8601 } })).status, 200);
  return id;
}
const report = (labour, items = []) => ({ issues: ['Radiator'], items, labour, completedAt: nowIso(), photos: [], partsUsed: '' });
const complete = (id, body, m = mech) => app('POST', `/mechanic/jobs/${id}/complete`, { token: m.token, body });
const pay = (requestId, extra = {}) => staff('POST', '/finance/transactions', { requestId, amount: '1', method: 'cash', collectedBy: 'platform', receivedAt: nowIso(), ...extra });

test('a job total is capped, and the cap error says what to do', async () => {
  const id = await arrivedJob();
  const over = await complete(id, report(60000, [{ name: 'Engine', qty: 1, unitPrice: 150000 }]));
  assert.equal(over.status, 400);
  assert.match(over.json.error.message, /limit for one job/);
  assert.equal((await app('GET', `/mechanic/jobs/${id}`, { token: mech.token })).json.status, 'accepted', 'nothing was saved');
  const ok = await complete(id, report(60000, [{ name: 'Engine', qty: 1, unitPrice: 140000 }]));
  assert.equal(ok.status, 200);
  assert.equal(ok.json.completion.amount, 200000, 'exactly the cap is allowed');
});

test('payments are pre-filled from the mechanic report; a different amount needs a reason and both are kept and flagged', async () => {
  const id = await arrivedJob();
  assert.equal((await complete(id, report(500, [{ name: 'Hose', qty: 2, unitPrice: 340.25 }]))).status, 200); // 1180.50
  const row = (await staff('GET', `/finance/payable-requests?q=${id}`)).json.items.find((r) => r.id === id);
  assert.equal(row.expected_paise, 118050);
  assert.equal(row.entered_by_staff, false);
  assert.equal(row.overdue, false);

  const short = await pay(id, { amount: '1000' });
  assert.equal(short.status, 400);
  assert.match(short.json.error.message, /1180\.50/);
  assert.equal((await pay(id, { amount: '1000', mismatchReason: 'no' })).status, 400, 'a real reason is needed');
  const ok = await pay(id, { amount: '1000', mismatchReason: 'Customer paid less after a discount' });
  assert.equal(ok.status, 201);
  const t = (await staff('GET', `/finance/transactions/${ok.json.id}`)).json;
  assert.deepEqual([t.amount_paise, t.expected_paise, t.mismatch_reason], [100000, 118050, 'Customer paid less after a discount']);
  const rows = (await staff('GET', `/finance/transactions?q=${id}`)).json;
  assert.equal(rows.items[0].mismatch, true);
  assert.ok(rows.totals.mismatches >= 1);

  const id2 = await arrivedJob();
  await complete(id2, report(700));
  const exact = await pay(id2, { amount: '700.00' });
  assert.equal(exact.status, 201, 'the same amount needs no reason');
  const same = (await staff('GET', `/finance/transactions?q=${id2}`)).json.items[0];
  assert.deepEqual([same.mismatch, same.mismatch_reason], [false, null]);
});

test('staff cannot complete a job without a report unless they enter the final amount; the driver then sees it', async () => {
  const id = (await sos(driver)).json.id;
  await app('POST', `/mechanic/requests/${id}/accept`, { token: mech.token });
  for (const s of ['on_the_way', 'arrived', 'in_progress']) assert.equal((await staff('POST', `/requests/${id}/status`, { status: s, note: 'Confirmed by phone' })).status, 200, s);
  const detail = (await staff('GET', `/requests/${id}`)).json;
  assert.equal(detail.allowed.needsFinalAmount, true);
  const done = { status: 'completed', note: 'Confirmed by phone' };
  assert.equal((await staff('POST', `/requests/${id}/status`, done)).status, 409);
  assert.equal((await staff('POST', `/requests/${id}/status`, { ...done, finalAmount: 'abc' })).status, 400);
  assert.equal((await staff('POST', `/requests/${id}/status`, { ...done, finalAmount: 250000 })).status, 400, 'the job cap applies to staff too');
  assert.equal((await db.prepare('SELECT status FROM requests WHERE id = ?').get(id)).status, 'in_progress');
  assert.equal((await staff('POST', `/requests/${id}/status`, { ...done, finalAmount: '450' })).status, 200);

  const view = (await app('GET', `/requests/${id}`, { token: driver })).json;
  assert.deepEqual([view.status, view.cost.amount], ['SERVICE_COMPLETED', 450]);
  assert.ok(await db.prepare("SELECT 1 FROM app_notifications WHERE actor_type = 'driver' AND request_id = ? AND body LIKE '%Rs 450%'").get(id), 'the driver was told the amount');
  const stored = JSON.parse((await db.prepare('SELECT completion FROM request_app WHERE request_id = ?').get(id)).completion);
  assert.equal(stored.enteredByStaff, true);
  const row = (await staff('GET', `/finance/payable-requests?q=${id}`)).json.items.find((r) => r.id === id);
  assert.deepEqual([row.expected_paise, row.entered_by_staff], [45000, true]);
  assert.equal((await pay(id, { amount: '450' })).status, 201);

  // A mechanic's own report is kept: staff complete without an amount, and cannot override it.
  const id2 = await arrivedJob();
  await db.prepare('UPDATE request_app SET completion = ? WHERE request_id = ?').run(JSON.stringify({ amount: 800, items: [], labour: 800 }), id2);
  await db.prepare("UPDATE requests SET status = 'in_progress' WHERE id = ?").run(id2);
  assert.equal((await staff('POST', `/requests/${id2}/status`, { ...done, finalAmount: 900 })).status, 409);
  assert.equal((await staff('POST', `/requests/${id2}/status`, done)).status, 200);
  assert.equal(JSON.parse((await db.prepare('SELECT completion FROM request_app WHERE request_id = ?').get(id2)).completion).amount, 800);
});

test('completed jobs with no payment recorded for 3 days are flagged for staff', async () => {
  const id = await arrivedJob();
  await complete(id, report(300));
  const old = await arrivedJob();
  await complete(old, report(300));
  await db.prepare('UPDATE requests SET completed_at = ? WHERE id = ?').run(new Date(Date.now() - 4 * 86400000).toISOString(), old);
  const list = (await staff('GET', '/finance/payable-requests')).json; // the demo data holds many old unpaid jobs too
  assert.equal(list.alertDays, 3);
  assert.ok(list.overdueTotal >= 1);
  assert.equal(list.items[0].overdue, true, 'overdue ones come first');
  assert.equal((await staff('GET', `/finance/payable-requests?q=${old}`)).json.items.find((r) => r.id === old).overdue, true);
  const fresh = (await staff('GET', `/finance/payable-requests?q=${id}`)).json.items.find((r) => r.id === id);
  assert.deepEqual([fresh.overdue, fresh.days_waiting], [false, 0]);
  const rev = (await staff('GET', '/finance/revenue')).json.totals;
  assert.equal(rev.unrecorded_overdue, list.overdueTotal);
  assert.equal((await staff('GET', '/dashboard/summary')).json.unrecordedPayments.overdue, list.overdueTotal);
  assert.equal((await pay(old, { amount: '300' })).status, 201);
  assert.equal((await staff('GET', '/finance/payable-requests')).json.overdueTotal, list.overdueTotal - 1);
  assert.equal((await pay(id, { amount: '300' })).status, 201);
});

test('one successful payment per request, even at the same moment; clashing ids are retried', async () => {
  const id = await arrivedJob();
  await complete(id, report(500));
  const both = await Promise.all([pay(id, { amount: '500' }), pay(id, { amount: '500' })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  const failed = await pay(id, { amount: '500', status: 'failed', failureReason: 'Bank declined' });
  assert.equal(failed.status, 201, 'a failed attempt is not a second payment');

  // The database itself refuses a second successful payment.
  const one = await db.prepare("SELECT * FROM transactions WHERE request_id = ? AND status = 'success'").get(id);
  await assert.rejects(
    db.prepare(`INSERT INTO transactions (id, request_id, user_id, mechanic_id, amount_paise, method, collected_by, status, commission_bp, commission_paise, received_at, recorded_at)
      VALUES ('SM-P-999001',?,?,?,100,'cash','platform','success',0,0,?,?)`).run(id, one.user_id, one.mechanic_id, nowIso(), nowIso()),
    (err) => isUniqueViolation(err, 'uq_tx_one_success_per_request'));
  await assert.rejects(
    db.prepare(`INSERT INTO transactions (id, request_id, user_id, mechanic_id, amount_paise, method, collected_by, status, commission_bp, commission_paise, received_at, recorded_at)
      VALUES (?,?,?,?,100,'cash','platform','failed',0,0,?,?)`).run(one.id, id, one.user_id, one.mechanic_id, nowIso(), nowIso()),
    (err) => isUniqueViolation(err) && /_pkey/.test(err.constraint));

  let tries = 0;
  const out = await retryOnIdClash(async () => {
    if (++tries < 3) throw Object.assign(new Error('duplicate'), { code: '23505', constraint: 'transactions_pkey' });
    return 'ok';
  });
  assert.deepEqual([out, tries], ['ok', 3]);
  await assert.rejects(retryOnIdClash(async () => { throw Object.assign(new Error('x'), { code: '23505', constraint: 'uq_tx_one_success_per_request' }); }));

  // Two receipts requested at once get different numbers.
  const other = await newMechanic('9922200003', 'Second Money Mechanic');
  const j1 = await arrivedJob(); await complete(j1, report(100));
  const j2 = await arrivedJob(other); await complete(j2, report(100), other);
  const inv = await Promise.all([app('POST', `/mechanic/jobs/${j1}/invoice`, { token: mech.token }), app('POST', `/mechanic/jobs/${j2}/invoice`, { token: other.token })]);
  assert.deepEqual(inv.map((r) => r.status), [200, 200]);
  assert.notEqual(inv[0].json.invoice.number, inv[1].json.invoice.number);
});

test('settlements cannot overpay, even when two are sent together', async () => {
  const m = await newMechanic('9922200004', 'Payout Mechanic');
  const id = await arrivedJob(m);
  await complete(id, report(1000), m);
  assert.equal((await pay(id, { amount: '1000' })).status, 201); // platform collected, 10%: 900 owed to the mechanic
  const bal = (await staff('GET', `/finance/balances/${m.id}`)).json.balance.balance;
  assert.equal(bal, 90000);
  const settle = { mechanicId: m.id, direction: 'to_mechanic', amount: '900', method: 'cash', paidAt: nowIso() };
  const two = await Promise.all([staff('POST', '/finance/payouts', settle), staff('POST', '/finance/payouts', settle)]);
  assert.deepEqual(two.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await staff('GET', `/finance/balances/${m.id}`)).json.balance.balance, 0);
});

test('refund: the mechanic is told when it leaves them owing, the driver sees it as refunded, revenue keeps it in the payment month', async () => {
  const m = await newMechanic('9922200005', 'Refund Mechanic');
  const d = await newDriver('9922200006', 'Refund Driver');
  const id = await arrivedJob(m, d);
  await complete(id, report(2000), m);
  const paid = await pay(id, { amount: '2000' });
  assert.equal(paid.status, 201);
  assert.equal((await app('GET', `/requests/${id}`, { token: d })).json.paymentStatus, 'PAID');
  assert.equal((await staff('POST', '/finance/payouts', { mechanicId: m.id, direction: 'to_mechanic', amount: '1800', method: 'cash', paidAt: nowIso() })).status, 201);
  const month = nowIso().slice(0, 7);
  const before = (await staff('GET', '/finance/revenue')).json.monthly.find((x) => x.month === month);

  assert.equal((await staff('POST', `/finance/transactions/${paid.json.id}/refund`, { reason: 'Customer was charged twice' })).status, 200);
  const bal = (await staff('GET', `/finance/balances/${m.id}`)).json.balance.balance;
  assert.equal(bal, -180000, 'paid out 1800 for a payment that was refunded');
  const note = await db.prepare("SELECT kind, body FROM app_notifications WHERE actor_type = 'mechanic' AND actor_id = ? AND request_id = ? AND kind = 'paid'").get(m.accountId, id);
  assert.equal(note.kind, 'paid');
  assert.match(note.body, /refunded/);
  assert.match(note.body, /1800\.00/);

  const view = (await app('GET', `/requests/${id}`, { token: d })).json;
  assert.deepEqual([view.paymentStatus, view.payment.status], ['REFUNDED', 'REFUNDED']);
  assert.equal((await app('GET', '/payments/history', { token: d })).json.length, 0, 'a refunded payment is not listed as paid');
  const after = (await staff('GET', '/finance/revenue')).json.monthly.find((x) => x.month === month);
  assert.equal(after.refunded - before.refunded, 200000);
  assert.equal(before.gross - after.gross, 200000);
  // The refunded request can be paid again.
  assert.equal((await pay(id, { amount: '2000' })).status, 201);
});

test('revenue separates commission collected from commission receivable', async () => {
  const m = await newMechanic('9922200007', 'Cash Mechanic');
  const t0 = (await staff('GET', '/finance/revenue')).json.totals;
  const a = await arrivedJob(); await complete(a, report(1000));
  const b = await arrivedJob(m); await complete(b, report(2000), m);
  assert.equal((await pay(a, { amount: '1000', collectedBy: 'platform' })).status, 201); // the platform holds its 100
  assert.equal((await pay(b, { amount: '2000', collectedBy: 'mechanic' })).status, 201); // the mechanic holds the money and owes 200
  const t1 = (await staff('GET', '/finance/revenue')).json.totals;
  assert.equal(t1.commission - t0.commission, 30000, 'earned');
  assert.equal(t1.commission_collected - t0.commission_collected, 10000, 'only what the platform holds');
  assert.equal(t1.commission_receivable - t0.commission_receivable, 20000, 'what the cash mechanic still owes');
  assert.equal(t1.net_to_mechanics - t0.net_to_mechanics, 270000, 'gross minus commission earned');
  assert.equal((await staff('GET', `/finance/balances/${m.id}`)).json.balance.balance, -20000);

  assert.equal((await staff('POST', '/finance/payouts', { mechanicId: m.id, direction: 'from_mechanic', amount: '200', method: 'cash', paidAt: nowIso() })).status, 201);
  const t2 = (await staff('GET', '/finance/revenue')).json.totals;
  assert.equal(t2.commission_receivable - t1.commission_receivable, -20000);
  assert.equal(t2.commission_collected - t1.commission_collected, 20000, 'collected once the mechanic paid it back');
  assert.equal(t2.commission_received_from_mechanics - t1.commission_received_from_mechanics, 20000);
  assert.equal(t2.commission - t1.commission, 0, 'earned does not change');
});

test('a driver cancelling before the mechanic arrived does not count against the mechanic', async () => {
  const m = await newMechanic('9922200008', 'Rate Mechanic');
  const d = await newDriver('9922200009', 'Rate Driver');
  const good = await arrivedJob(m, d); await complete(good, report(400), m);
  const early = (await sos(d)).json.id;
  assert.equal((await app('POST', `/mechanic/requests/${early}/accept`, { token: m.token })).status, 200);
  assert.equal((await app('POST', `/requests/${early}/cancel`, { token: d, body: { reason: 'Found another way' } })).status, 200);
  const late = (await sos(d)).json.id;
  assert.equal((await app('POST', `/mechanic/requests/${late}/accept`, { token: m.token })).status, 200);
  await db.prepare("UPDATE requests SET status = 'cancelled', cancelled_by = 'staff', cancel_reason = 'Mechanic unreachable' WHERE id = ?").run(late);

  const row = (await staff('GET', '/reports/performance')).json.mechanics.find((x) => x.id === m.id);
  assert.equal(row.jobs, 3);
  assert.equal(row.driver_cancelled, 1);
  assert.equal(row.completion_rate, 50, '1 completed, 1 staff cancellation; the driver cancellation is left out');
});
