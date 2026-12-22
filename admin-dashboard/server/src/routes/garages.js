// Staff API for surveyed garages (lib/garages.js): list, import from Excel (preview first), edit, show/hide, delete.
import express, { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { HttpError, intParam } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { TRAVEL_AREAS, checkGarage, readGarageSheet, saveGarages } from '../lib/garages.js';

const router = Router();
const COLUMNS = 'id, ref, name, owner_name, phone, address, city, repairs, lat, lng, visible, notes, travel_area, travel_km, created_at, updated_at';

router.get('/', requirePermission('mechanics.view'), async (req, res) => {
  const db = getDb();
  const pageSize = Math.min(Math.max(Number(req.query.pageSize) || 50, 1), 100);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const where = [];
  const params = [];
  const q = String(req.query.q ?? '').trim().toLowerCase().slice(0, 100);
  if (q) {
    where.push('(lower(name) LIKE ? OR lower(coalesce(owner_name, \'\')) LIKE ? OR phone LIKE ? OR lower(coalesce(ref, \'\')) LIKE ? OR lower(coalesce(address, \'\')) LIKE ?)');
    params.push(...Array(5).fill(`%${q}%`));
  }
  if (req.query.visible === '1' || req.query.visible === '0') { where.push('visible = ?'); params.push(Number(req.query.visible)); }
  if (req.query.city) { where.push('city = ?'); params.push(String(req.query.city).slice(0, 80)); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number((await db.prepare(`SELECT COUNT(*) AS n FROM listed_garages ${w}`).get(...params)).n);
  const items = await db.prepare(`SELECT ${COLUMNS} FROM listed_garages ${w} ORDER BY coalesce(ref, ''), name, id LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize);
  const counts = await db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(visible), 0) AS visible FROM listed_garages').get();
  const cities = (await db.prepare('SELECT DISTINCT city FROM listed_garages WHERE city IS NOT NULL ORDER BY city').all()).map((r) => r.city);
  res.json({ items, total, page, pageSize, filters: { cities }, travelAreas: Object.keys(TRAVEL_AREAS), counts: { total: Number(counts.total), visible: Number(counts.visible) } });
});

// The browser sends the .xlsx file as it is (not JSON), so the staff API's JSON size limit does not apply.
const xlsxBody = express.raw({ type: 'application/octet-stream', limit: '5mb' });

router.post('/import', requirePermission('mechanics.manage'), xlsxBody, async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Choose an Excel file (.xlsx) to import.', 'no_file');
  const dryRun = req.query.dryRun === '1';
  const sheet = await readGarageSheet(req.body);
  const result = await tx(async (db) => {
    const saved = await saveGarages(db, sheet.rows, { dryRun });
    if (!dryRun && (saved.added || saved.updated)) {
      await audit(req, 'garage.import', {
        entityType: 'garage', summary: `Imported garages: ${saved.added} added, ${saved.updated} updated`,
        details: { ...saved, skipped: sheet.errors.length, rows: sheet.total },
      });
    }
    return saved;
  });
  res.json({ dryRun, total: sheet.total, ...result, skipped: sheet.errors.length, errors: sheet.errors.slice(0, 200) });
});

router.patch('/:id', requirePermission('mechanics.manage'), async (req, res) => {
  const id = intParam(req.params.id, 'garage');
  const { garage, error } = checkGarage(req.body ?? {}, { partial: true });
  if (error) throw new HttpError(400, error, 'validation');
  const keys = Object.keys(garage);
  if (!keys.length) throw new HttpError(400, 'Nothing to change.', 'validation');
  const out = await tx(async (db) => {
    const old = await db.prepare(`SELECT ${COLUMNS} FROM listed_garages WHERE id = ?`).get(id);
    if (!old) throw new HttpError(404, 'Garage not found.', 'not_found');
    if (garage.ref && (await db.prepare('SELECT 1 FROM listed_garages WHERE lower(ref) = lower(?) AND id <> ?').get(garage.ref, id))) {
      throw new HttpError(409, `Another garage already uses Ref ${garage.ref}.`, 'ref_taken');
    }
    const next = { ...old, ...garage };
    if (!next.travel_area && (next.lat == null || next.lng == null)) throw new HttpError(400, 'Add the latitude and longitude, or set where this mechanic comes to the driver.', 'validation');
    await db.prepare(`UPDATE listed_garages SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => garage[k]), nowIso(), id);
    const changed = keys.filter((k) => old[k] !== garage[k]);
    await audit(req, keys.length === 1 && keys[0] === 'visible' ? (garage.visible ? 'garage.show' : 'garage.hide') : 'garage.update', {
      entityType: 'garage', entityId: id, summary: `${keys.length === 1 && keys[0] === 'visible' ? (garage.visible ? 'Showed' : 'Hid') : 'Edited'} garage ${old.name}`,
      details: { changed },
    });
    return db.prepare(`SELECT ${COLUMNS} FROM listed_garages WHERE id = ?`).get(id);
  });
  res.json(out);
});

router.delete('/:id', requirePermission('mechanics.manage'), async (req, res) => {
  const id = intParam(req.params.id, 'garage');
  await tx(async (db) => {
    const old = await db.prepare('SELECT name, ref FROM listed_garages WHERE id = ?').get(id);
    if (!old) throw new HttpError(404, 'Garage not found.', 'not_found');
    await db.prepare('DELETE FROM listed_garages WHERE id = ?').run(id);
    await audit(req, 'garage.delete', { entityType: 'garage', entityId: id, summary: `Deleted garage ${old.name}`, details: { ref: old.ref } });
  });
  res.json({ ok: true });
});

export default router;
