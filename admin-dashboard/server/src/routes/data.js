// Data export and deletion (Super Admin). One set of filters (date range, truck driver, mechanic)
// drives the on-screen summary, the Excel download and what a deletion removes.
// Days are India days (IST), because that is how the team reads "day by day".
import { Router } from 'express';
import ExcelJS from 'exceljs';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { badRequest, conflict, notFound, oneOf } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { ACTIVE_STATUSES } from '../lib/constants.js';
import { removeStoredFiles } from '../lib/storage.js';
import { phoneDigits } from '../lib/mobile.js';

const router = Router();
router.use(requirePermission('data.manage'));

const DAY = 86_400_000;
const IST_OFFSET = 5.5 * 3_600_000;
const MAX_DAYS = 1100;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
/** The India calendar day (YYYY-MM-DD) of a stored UTC timestamp. */
const istDay = (iso) => new Date(Date.parse(iso) + IST_OFFSET).toISOString().slice(0, 10);
/** "2026-12-05 14:30" in India time, for spreadsheet cells. */
const istTime = (iso) => (iso ? new Date(Date.parse(iso) + IST_OFFSET).toISOString().slice(0, 16).replace('T', ' ') : '');

const STATUS = {
  pending: 'Pending', accepted: 'Accepted', mechanic_assigned: 'Mechanic Assigned', on_the_way: 'On the Way',
  arrived: 'Arrived', in_progress: 'Service in Progress', completed: 'Completed', cancelled: 'Cancelled',
};

/** Filters from the query or body: India-day range (default last 30 days), optional driver and mechanic. */
async function filtersOf(src, db) {
  const today = istDay(nowIso());
  const to = src.to || today;
  if (!isDate(to)) throw badRequest('"to" must be a date (YYYY-MM-DD).');
  const from = src.from || istDay(new Date(Date.parse(`${to}T00:00:00Z`) - 29 * DAY).toISOString());
  if (!isDate(from)) throw badRequest('"from" must be a date (YYYY-MM-DD).');
  const start = Date.parse(`${from}T00:00:00Z`) - IST_OFFSET;
  const end = Date.parse(`${to}T00:00:00Z`) - IST_OFFSET + DAY;
  if (end <= start) throw badRequest('"from" must be on or before "to".');
  const days = Math.round((end - start) / DAY);
  if (days > MAX_DAYS) throw badRequest(`Choose a range of at most ${MAX_DAYS} days.`);

  const idOf = async (v, name, table) => {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw badRequest(`Invalid ${name}.`);
    const row = await db.prepare(`SELECT id, name FROM ${table} WHERE id = ?`).get(n);
    if (!row) throw notFound(name === 'driver' ? 'Truck driver' : 'Mechanic');
    return row;
  };
  return {
    from, to, days, startIso: new Date(start).toISOString(), endIso: new Date(end).toISOString(),
    driver: await idOf(src.userId, 'driver', 'users'), mechanic: await idOf(src.mechanicId, 'mechanic', 'mechanics'),
  };
}

const inRange = (f) => [f.startIso, f.endIso];

async function requestRows(db, f) {
  const where = ['r.created_at >= ? AND r.created_at < ?'];
  const params = inRange(f);
  if (f.driver) { where.push('r.user_id = ?'); params.push(f.driver.id); }
  if (f.mechanic) { where.push('r.mechanic_id = ?'); params.push(f.mechanic.id); }
  return (await db.prepare(`
    SELECT r.*, u.name AS driver_name, u.phone AS driver_phone, m.name AS mechanic_name, m.business_name AS mechanic_garage, m.phone AS mechanic_phone,
      c.name AS category, a.type AS app_type, a.completion, a.invoice_number, a.driver_confirmed_at,
      rv.rating, rv.comment AS review_comment,
      (SELECT COUNT(*) FROM request_media x WHERE x.request_id = r.id) AS photos,
      (SELECT COUNT(*) FROM transactions t WHERE t.request_id = r.id) AS payments
    FROM requests r JOIN users u ON u.id = r.user_id JOIN service_categories c ON c.id = r.category_id
    LEFT JOIN mechanics m ON m.id = r.mechanic_id LEFT JOIN request_app a ON a.request_id = r.id
    LEFT JOIN reviews rv ON rv.request_id = r.id
    WHERE ${where.join(' AND ')} ORDER BY r.created_at`).all(...params))
    .map((r) => ({ ...r, amount: r.completion ? JSON.parse(r.completion).amount ?? null : null }));
}

/** Drivers: the selected one, or everyone who registered in the range. */
async function driverRows(db, f) {
  const [where, params] = f.driver ? ['u.id = ?', [f.driver.id]] : ['u.registered_at >= ? AND u.registered_at < ?', inRange(f)];
  return await db.prepare(`SELECT u.*,
      (SELECT COUNT(*) FROM requests r WHERE r.user_id = u.id) AS requests,
      (SELECT COUNT(*) FROM requests r WHERE r.user_id = u.id AND r.status = 'completed') AS completed
    FROM users u WHERE ${where} ORDER BY u.registered_at`).all(...params);
}

/** Mechanics: the selected one, or everyone who applied in the range. */
async function mechanicRows(db, f) {
  const [where, params] = f.mechanic ? ['m.id = ?', [f.mechanic.id]] : ['m.applied_at >= ? AND m.applied_at < ?', inRange(f)];
  return await db.prepare(`SELECT m.*,
      (SELECT COUNT(*) FROM requests r WHERE r.mechanic_id = m.id) AS jobs,
      (SELECT COUNT(*) FROM requests r WHERE r.mechanic_id = m.id AND r.status = 'completed') AS completed,
      (SELECT ROUND(AVG(rating), 1) FROM reviews rv WHERE rv.mechanic_id = m.id AND rv.flagged = 0) AS rating,
      (SELECT string_agg(c.name, ', ') FROM mechanic_categories mc JOIN service_categories c ON c.id = mc.category_id WHERE mc.mechanic_id = m.id) AS skills
    FROM mechanics m WHERE ${where} ORDER BY m.applied_at`).all(...params);
}

/** One row per India day in the range, newest first. */
function dailyRows(f, requests, drivers, mechanics) {
  const start = Date.parse(f.startIso) + IST_OFFSET;
  const byDay = new Map(Array.from({ length: f.days }, (_, i) => {
    const day = new Date(start + i * DAY).toISOString().slice(0, 10);
    return [day, { day, requests: 0, completed: 0, cancelled: 0, active: 0, amount: 0, newDrivers: 0, newMechanics: 0 }];
  }));
  for (const r of requests) {
    const d = byDay.get(istDay(r.created_at));
    if (!d) continue;
    d.requests += 1;
    if (r.status === 'completed') { d.completed += 1; d.amount += r.amount ?? 0; } else if (r.status === 'cancelled') d.cancelled += 1; else d.active += 1;
  }
  // New registrations are counted only when no single driver or mechanic is selected.
  if (!f.driver && !f.mechanic) {
    for (const u of drivers) { const d = byDay.get(istDay(u.registered_at)); if (d) d.newDrivers += 1; }
    for (const m of mechanics) { const d = byDay.get(istDay(m.applied_at)); if (d) d.newMechanics += 1; }
  }
  return [...byDay.values()].reverse();
}

async function collect(db, f) {
  const requests = await requestRows(db, f);
  const drivers = await driverRows(db, f);
  const mechanics = await mechanicRows(db, f);
  return { requests, drivers, mechanics, daily: dailyRows(f, requests, drivers, mechanics) };
}

const describe = (f) => `${f.from} to ${f.to}${f.driver ? `, driver ${f.driver.name}` : ''}${f.mechanic ? `, mechanic ${f.mechanic.name}` : ''}`;

router.get('/options', async (_req, res) => {
  const db = getDb();
  res.json({
    drivers: await db.prepare('SELECT id, name, phone FROM users ORDER BY lower(name)').all(),
    mechanics: await db.prepare('SELECT id, name, business_name, phone FROM mechanics ORDER BY lower(name)').all(),
  });
});

router.get('/summary', async (req, res) => {
  const db = getDb();
  const f = await filtersOf(req.query, db);
  const d = await collect(db, f);
  res.json({
    range: { from: f.from, to: f.to },
    totals: {
      requests: d.requests.length, completed: d.requests.filter((r) => r.status === 'completed').length,
      cancelled: d.requests.filter((r) => r.status === 'cancelled').length, drivers: d.drivers.length, mechanics: d.mechanics.length,
      amount: d.requests.reduce((s, r) => s + (r.status === 'completed' ? r.amount ?? 0 : 0), 0),
      requestsWithPayments: d.requests.filter((r) => r.payments > 0).length,
    },
    daily: d.daily,
  });
});

/* ---------------- Excel ---------------- */

function addSheet(wb, name, columns, rows) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 16 }));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF3FF' } };
  for (const r of rows) ws.addRow(Object.fromEntries(columns.map((c) => [c.key, c.value ? c.value(r) : r[c.key] ?? ''])));
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return ws;
}

router.get('/export.xlsx', async (req, res) => {
  const db = getDb();
  const f = await filtersOf(req.query, db);
  const d = await collect(db, f);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SaarthiMitra Admin Console';
  wb.created = new Date();

  addSheet(wb, 'Day by day', [
    { header: 'Date (India)', key: 'day', width: 14 }, { header: 'Requests raised', key: 'requests' }, { header: 'Completed', key: 'completed', width: 12 },
    { header: 'Cancelled', key: 'cancelled', width: 12 }, { header: 'Still open', key: 'active', width: 12 },
    { header: 'Amount charged (Rs)', key: 'amount', width: 20 }, { header: 'New truck drivers', key: 'newDrivers', width: 18 },
    { header: 'New mechanics', key: 'newMechanics' },
  ], d.daily);

  addSheet(wb, 'Requests', [
    { header: 'Date (India)', key: 'day', width: 14, value: (r) => istDay(r.created_at) },
    { header: 'Raised at', key: 'created', width: 18, value: (r) => istTime(r.created_at) },
    { header: 'Request ID', key: 'id', width: 14 },
    { header: 'Type', key: 'type', width: 14, value: (r) => (r.app_type === 'TYRE' ? 'Tyre request' : 'Breakdown SOS') },
    { header: 'Category', key: 'category', width: 24 },
    { header: 'Status', key: 'status', width: 20, value: (r) => STATUS[r.status] ?? r.status },
    { header: 'Priority', key: 'priority', width: 12 },
    { header: 'Truck driver', key: 'driver_name', width: 22 },
    { header: 'Driver phone', key: 'driver_phone', width: 14, value: (r) => phoneDigits(r.driver_phone) },
    { header: 'Truck number', key: 'vehicle_number', width: 16 },
    { header: 'Truck model', key: 'vehicle_model', width: 20 },
    { header: 'Problem described', key: 'description', width: 50 },
    { header: 'Address', key: 'address', width: 34 },
    { header: 'City', key: 'city', width: 16 },
    { header: 'Latitude', key: 'lat', width: 12 }, { header: 'Longitude', key: 'lng', width: 12 },
    { header: 'Mechanic', key: 'mechanic_name', width: 22 },
    { header: 'Garage', key: 'mechanic_garage', width: 24 },
    { header: 'Mechanic phone', key: 'mechanic_phone', width: 14, value: (r) => (r.mechanic_phone ? phoneDigits(r.mechanic_phone) : '') },
    { header: 'Completed at', key: 'completed', width: 18, value: (r) => istTime(r.completed_at) },
    { header: 'Amount charged (Rs)', key: 'amount', width: 20, value: (r) => r.amount ?? '' },
    { header: 'Receipt number', key: 'invoice_number', width: 20 },
    { header: 'Driver confirmed at', key: 'confirmed', width: 18, value: (r) => istTime(r.driver_confirmed_at) },
    { header: 'Rating (1-5)', key: 'rating', width: 12 },
    { header: 'Driver comment', key: 'review_comment', width: 40 },
    { header: 'Cancelled at', key: 'cancelled', width: 18, value: (r) => istTime(r.cancelled_at) },
    { header: 'Cancelled by', key: 'cancelled_by', width: 14 },
    { header: 'Cancel reason', key: 'cancel_reason', width: 34 },
    { header: 'Photos', key: 'photos', width: 10 },
  ], d.requests);

  addSheet(wb, 'Truck drivers', [
    { header: 'Registered on (India)', key: 'day', width: 20, value: (u) => istDay(u.registered_at) },
    { header: 'Driver ID', key: 'id', width: 10 }, { header: 'Name', key: 'name', width: 24 },
    { header: 'Phone', key: 'phone', width: 14, value: (u) => phoneDigits(u.phone) }, { header: 'Email', key: 'email', width: 26 },
    { header: 'City', key: 'city', width: 16 }, { header: 'Truck number', key: 'vehicle_number', width: 16 }, { header: 'Truck model', key: 'vehicle_model', width: 20 },
    { header: 'Account', key: 'status', width: 12, value: (u) => (u.blocked ? 'Blocked' : u.status === 'active' ? 'Active' : 'Inactive') },
    { header: 'Requests (all time)', key: 'requests', width: 18 }, { header: 'Completed (all time)', key: 'completed', width: 20 },
    { header: 'Last active', key: 'last', width: 18, value: (u) => istTime(u.last_active_at) },
  ], d.drivers);

  addSheet(wb, 'Mechanics', [
    { header: 'Applied on (India)', key: 'day', width: 18, value: (m) => istDay(m.applied_at) },
    { header: 'Mechanic ID', key: 'id', width: 12 }, { header: 'Name', key: 'name', width: 24 }, { header: 'Garage', key: 'business_name', width: 26 },
    { header: 'Phone', key: 'phone', width: 14, value: (m) => phoneDigits(m.phone) }, { header: 'City', key: 'city', width: 16 },
    { header: 'Address / area', key: 'area', width: 34 },
    { header: 'Verification', key: 'verification_status', width: 16, value: (m) => m.verification_status.replace('_', ' ') },
    { header: 'Verified at', key: 'verified', width: 18, value: (m) => istTime(m.verified_at) },
    { header: 'Availability', key: 'availability', width: 12 }, { header: 'Travel distance (km)', key: 'service_radius_km', width: 20 },
    { header: 'Experience (years)', key: 'experience_years', width: 18 }, { header: 'Skills', key: 'skills', width: 40 },
    { header: 'Jobs (all time)', key: 'jobs' }, { header: 'Completed (all time)', key: 'completed', width: 20 }, { header: 'Average rating', key: 'rating' },
  ], d.mechanics);

  await tx(async () => await audit(req, 'data.export', {
    summary: `Downloaded the Excel data export (${describe(f)}): ${d.requests.length} requests, ${d.drivers.length} drivers, ${d.mechanics.length} mechanics`,
    details: { from: f.from, to: f.to, driverId: f.driver?.id ?? null, mechanicId: f.mechanic?.id ?? null },
  }));
  const tag = [f.driver && `driver-${f.driver.id}`, f.mechanic && `mechanic-${f.mechanic.id}`].filter(Boolean).join('_');
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="saarthimitra-data_${f.from}_${f.to}${tag ? `_${tag}` : ''}.xlsx"`,
    'Cache-Control': 'no-store',
  });
  res.send(Buffer.from(await wb.xlsx.writeBuffer()));
});

/* ---------------- deletion ---------------- */
// Permanent. Finance records are never deleted from here: anything that has a recorded payment
// or settlement is kept, and the response says how much was skipped.

const filesOf = async (db, sql, ...params) => (await db.prepare(sql).all(...params)).map((r) => r.file_path).filter(Boolean);

/** Deletes requests (timeline, photos, ratings and app notifications go with them). Returns stored files to remove. */
async function deleteRequests(db, ids) {
  const files = [];
  for (const id of ids) {
    files.push(...await filesOf(db, 'SELECT file_path FROM request_media WHERE request_id = ?', id));
    await db.prepare('DELETE FROM reviews WHERE request_id = ?').run(id);
    await db.prepare('DELETE FROM app_notifications WHERE request_id = ?').run(id);
    await db.prepare('DELETE FROM requests WHERE id = ?').run(id); // events, app details and photo rows cascade; tickets keep their text
  }
  return files;
}

async function deleteDriver(db, userId) {
  if (await db.prepare('SELECT 1 FROM transactions WHERE user_id = ?').get(userId)) {
    throw conflict('This truck driver has recorded payments, so the account cannot be deleted. Finance records are kept.');
  }
  const u = await db.prepare('SELECT id, name, phone FROM users WHERE id = ? FOR UPDATE').get(userId); // no new SOS meanwhile
  const active = (await db.prepare(`SELECT COUNT(*) AS n FROM requests WHERE user_id = ? AND status IN ${ACTIVE_STATUSES}`).get(userId)).n;
  if (active) throw conflict(`${u.name} has ${active} request${active > 1 ? 's' : ''} in progress. Complete or cancel ${active > 1 ? 'them' : 'it'} first.`);
  const requestIds = (await db.prepare('SELECT id FROM requests WHERE user_id = ?').all(userId)).map((r) => r.id);
  const files = await deleteRequests(db, requestIds);
  files.push(...await filesOf(db, "SELECT file_path FROM app_files WHERE actor_type = 'driver' AND actor_id = ?", userId));
  await db.prepare('DELETE FROM support_tickets WHERE user_id = ?').run(userId);
  await db.prepare('DELETE FROM reviews WHERE user_id = ?').run(userId);
  await db.prepare("DELETE FROM notification_recipients WHERE recipient_type = 'user' AND recipient_id = ?").run(userId);
  for (const t of ['app_notifications', 'app_sessions', 'app_files', 'app_devices']) await db.prepare(`DELETE FROM ${t} WHERE actor_type = 'driver' AND actor_id = ?`).run(userId);
  await db.prepare("DELETE FROM app_otps WHERE actor_type = 'driver' AND phone = ?").run(phoneDigits(u.phone));
  await db.prepare('DELETE FROM users WHERE id = ?').run(userId); // profile and trucks cascade
  return { name: u.name, requests: requestIds.length, files };
}

async function deleteMechanic(db, mechanicId) {
  const m = await db.prepare('SELECT id, name, phone FROM mechanics WHERE id = ?').get(mechanicId);
  const active = (await db.prepare(`SELECT COUNT(*) AS n FROM requests WHERE mechanic_id = ? AND status IN ${ACTIVE_STATUSES}`).get(mechanicId)).n;
  if (active) throw conflict(`${m.name} has ${active} active request${active > 1 ? 's' : ''}. Reassign or cancel ${active > 1 ? 'them' : 'it'} first.`);
  if (await db.prepare('SELECT 1 FROM transactions WHERE mechanic_id = ?').get(mechanicId) || await db.prepare('SELECT 1 FROM payouts WHERE mechanic_id = ?').get(mechanicId)) {
    throw conflict('This mechanic has recorded payments or settlements, so the account cannot be deleted. Finance records are kept.');
  }
  const files = await filesOf(db, 'SELECT file_path FROM mechanic_documents WHERE mechanic_id = ?', mechanicId);
  const jobs = (await db.prepare('SELECT COUNT(*) AS n FROM requests WHERE mechanic_id = ?').get(mechanicId)).n;
  // Past requests stay in the history without a mechanic; their timeline still names who did the work.
  await db.prepare('UPDATE requests SET mechanic_id = NULL WHERE mechanic_id = ?').run(mechanicId);
  await db.prepare('DELETE FROM reviews WHERE mechanic_id = ?').run(mechanicId);
  await db.prepare("DELETE FROM notification_recipients WHERE recipient_type = 'mechanic' AND recipient_id = ?").run(mechanicId);
  const acc = await db.prepare('SELECT id FROM mechanic_accounts WHERE mechanic_id = ?').get(mechanicId);
  if (acc) {
    files.push(...await filesOf(db, "SELECT file_path FROM app_files WHERE actor_type = 'mechanic' AND actor_id = ?", acc.id));
    for (const t of ['app_notifications', 'app_sessions', 'app_devices', 'app_files']) await db.prepare(`DELETE FROM ${t} WHERE actor_type = 'mechanic' AND actor_id = ?`).run(acc.id);
    await db.prepare('DELETE FROM mechanic_accounts WHERE id = ?').run(acc.id);
  }
  await db.prepare("DELETE FROM app_otps WHERE actor_type = 'mechanic' AND phone = ?").run(phoneDigits(m.phone));
  await db.prepare('DELETE FROM mechanics WHERE id = ?').run(mechanicId); // documents, categories and status history cascade
  return { name: m.name, jobs, files };
}

// Body: { what: 'requests' | 'driver' | 'mechanic', from, to, userId, mechanicId, confirm: 'DELETE' }
router.post('/delete', async (req, res) => {
  const b = req.body ?? {};
  const what = oneOf(b.what, 'What to delete', ['requests', 'driver', 'mechanic'], { required: true });
  if (b.confirm !== 'DELETE') throw badRequest('Type DELETE to confirm.');

  const out = await tx(async (db) => {
    const f = await filtersOf(b, db);
    if (what === 'driver') {
      if (!f.driver) throw badRequest('Choose the truck driver to delete.');
      const r = await deleteDriver(db, f.driver.id);
      await audit(req, 'data.delete_driver', {
        entityType: 'user', entityId: f.driver.id, summary: `Permanently deleted truck driver ${r.name} and ${r.requests} request${r.requests === 1 ? '' : 's'}`,
      });
      return { files: r.files, message: `Deleted ${r.name} and ${r.requests} request${r.requests === 1 ? '' : 's'}.` };
    }
    if (what === 'mechanic') {
      if (!f.mechanic) throw badRequest('Choose the mechanic to delete.');
      const r = await deleteMechanic(db, f.mechanic.id);
      await audit(req, 'data.delete_mechanic', {
        entityType: 'mechanic', entityId: f.mechanic.id, summary: `Permanently deleted mechanic ${r.name} (${r.jobs} past request${r.jobs === 1 ? '' : 's'} kept without a mechanic)`,
      });
      return { files: r.files, message: `Deleted ${r.name}. ${r.jobs} past request${r.jobs === 1 ? ' was' : 's were'} kept without a mechanic.` };
    }
    const rows = await requestRows(db, f);
    const running = rows.filter((r) => !['completed', 'cancelled'].includes(r.status)).length; // someone may be waiting for help or on the way
    const deletable = rows.filter((r) => r.payments === 0 && ['completed', 'cancelled'].includes(r.status));
    const skipped = rows.length - deletable.length - running;
    const files = await deleteRequests(db, deletable.map((r) => r.id));
    await audit(req, 'data.delete_requests', {
      summary: `Permanently deleted ${deletable.length} request${deletable.length === 1 ? '' : 's'} (${describe(f)})${skipped ? `; kept ${skipped} with recorded payments` : ''}${running ? `; kept ${running} in progress` : ''}`,
      details: { from: f.from, to: f.to, driverId: f.driver?.id ?? null, mechanicId: f.mechanic?.id ?? null, ids: deletable.map((r) => r.id).slice(0, 500), skipped, running },
    });
    return {
      files, deleted: deletable.length, skipped: skipped + running,
      message: `Deleted ${deletable.length} request${deletable.length === 1 ? '' : 's'}.${skipped ? ` Kept ${skipped} that ${skipped === 1 ? 'has' : 'have'} recorded payments.` : ''}${running ? ` Kept ${running} still in progress: complete or cancel ${running === 1 ? 'it' : 'them'} first.` : ''}`,
    };
  });
  await removeStoredFiles(out.files); // only after the database change is committed
  res.json({ ok: true, message: out.message, deleted: out.deleted, skipped: out.skipped });
});

export default router;
