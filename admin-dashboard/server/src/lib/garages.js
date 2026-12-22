// Surveyed garages (table listed_garages): reading the import sheet, saving it, and finding garages near a driver.
// Sized for city pilots and beyond: an import is capped, saved in batches, and a driver's phone only ever
// receives the nearest garages within the chosen distance.
import ExcelJS from 'exceljs';
import { nowIso } from '../db/index.js';
import { HttpError } from './http.js';

export const MAX_IMPORT_ROWS = 5000;
export const MAX_NEARBY = 100;
const BATCH = 200;

/**
 * Areas a mechanic can cover by coming to the driver: a road (points along it) and how far to either side.
 * Mechanics with a travel area are listed first for every driver inside it, whatever distance the driver chose.
 */
export const TRAVEL_AREAS = {
  'Shiroli-Sangli': {
    label: 'Shiroli – Sangli', sideKm: 10,
    road: [[16.7462, 74.2818], [16.7449, 74.4467], [16.7712, 74.5335], [16.8161, 74.568], [16.8679, 74.57]],
  },
};

const HEADERS = {
  ref: ['ref', 'id', 'garage id'],
  name: ['garage name', 'name', 'shop name', 'business name'],
  owner_name: ['owner name', 'owner', 'mechanic name'],
  phone: ['mobile', 'mobile number', 'contact number', 'phone', 'phone number'],
  address: ['address'],
  city: ['city', 'district'],
  repairs: ['repairs', 'vehicles repaired', 'services'],
  lat: ['latitude', 'lat'],
  lng: ['longitude', 'lng', 'long'],
  visible: ['show to drivers', 'visible', 'show'],
  notes: ['call notes', 'notes', 'staff notes'],
  travel_area: ['comes to driver', 'travel area', 'travels'],
};
const LIMITS = { ref: 40, name: 120, owner_name: 100, address: 300, city: 80, repairs: 200, notes: 500 };

const cellText = (v) => {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((r) => r.text).join('').trim();
    if (v.text !== undefined) return String(v.text).trim();
    if (v.result !== undefined) return String(v.result).trim();
    return '';
  }
  return String(v).trim();
};

/** Digits of a phone number: a 10-digit mobile, or a landline with its STD code. Null when it is neither. */
export function cleanPhone(raw) {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && /^0[6-9]/.test(d)) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) || /^0\d{9,11}$/.test(d) ? d : null;
}

const YES = /^(yes|y|true|1|show)$/i;
const NO = /^(no|n|false|0|hide|hidden)$/i;

/**
 * One garage from loose input (a sheet row or the admin form). Returns { garage } or { error }.
 * `partial` keeps fields that were not given out of the result (for edits).
 */
export function checkGarage(input, { partial = false } = {}) {
  const g = {};
  const has = (k) => input[k] !== undefined && !(partial && input[k] === null);
  for (const k of ['ref', 'name', 'owner_name', 'address', 'city', 'repairs', 'notes']) {
    if (!has(k) && partial) continue;
    const v = cellText(input[k]);
    if (v.length > LIMITS[k]) return { error: `${k === 'owner_name' ? 'Owner name' : k[0].toUpperCase() + k.slice(1)} is too long (at most ${LIMITS[k]} characters)` };
    g[k] = v || null;
  }
  if (!partial || has('name')) {
    if (!g.name || g.name.length < 2) return { error: 'Garage name is missing' };
  }
  if (!partial || has('phone')) {
    const phone = cleanPhone(cellText(input.phone));
    if (!phone) return { error: 'Mobile must be a 10-digit number' };
    g.phone = phone;
  }
  if (!partial || has('travel_area')) {
    const v = cellText(input.travel_area);
    const area = Object.keys(TRAVEL_AREAS).find((a) => a.toLowerCase() === v.toLowerCase().replace(/\s*[-–]\s*|\s+to\s+/, '-'));
    const km = Number(/^(\d{1,3})\s*(?:km|kms)\.?$/i.exec(v)?.[1] ?? 0);
    if (v && !NO.test(v) && !area && !(km >= 1 && km <= 200)) return { error: `Comes to driver must be empty, a distance from the garage like 20 km, or: ${Object.keys(TRAVEL_AREAS).join(', ')}` };
    g.travel_area = area ?? null;
    g.travel_km = km || null; // measured from the garage, so its latitude and longitude are required below
  }
  const noPlace = !cellText(input.lat) && !cellText(input.lng) && !!g.travel_area;
  if (noPlace) { g.lat = null; g.lng = null; }
  for (const [k, min, max, label] of noPlace ? [] : [['lat', 6, 37.5, 'Latitude'], ['lng', 68, 97.5, 'Longitude']]) {
    if (partial && !has(k)) continue;
    const n = Number(cellText(input[k]));
    if (!cellText(input[k]) || !Number.isFinite(n) || n < min || n > max) return { error: `${label} must be a number for a place in India` };
    g[k] = n;
  }
  if (!partial || has('visible')) {
    const v = typeof input.visible === 'boolean' ? (input.visible ? 'yes' : 'no') : cellText(input.visible);
    if (v && !YES.test(v) && !NO.test(v)) return { error: 'Show to drivers must be Yes or No' };
    g.visible = v && NO.test(v) ? 0 : 1;
  }
  return { garage: g };
}

const spotKey = (g) => `at:${g.phone}:${g.lat == null ? '' : `${Number(g.lat).toFixed(4)}:${Number(g.lng).toFixed(4)}`}`;

/** Reads the first sheet of an .xlsx file. Returns the good rows and one error per bad row (with its line number). */
export async function readGarageSheet(buffer) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    throw new HttpError(400, 'This file could not be read. Save it as an Excel workbook (.xlsx) and try again.', 'bad_file');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new HttpError(400, 'The file has no sheets.', 'bad_file');

  const columns = {};
  ws.getRow(1).eachCell((cell, col) => {
    const h = cellText(cell.value).toLowerCase().replace(/\s+/g, ' ');
    for (const [key, names] of Object.entries(HEADERS)) if (names.includes(h) && !columns[key]) columns[key] = col;
  });
  const missing = ['name', 'phone', 'lat', 'lng'].filter((k) => !columns[k]);
  if (missing.length) {
    const label = { name: 'Garage name', phone: 'Mobile', lat: 'Latitude', lng: 'Longitude' };
    throw new HttpError(400, `The first row must name the columns. Missing: ${missing.map((k) => label[k]).join(', ')}.`, 'bad_columns');
  }

  const rows = [];
  const errors = [];
  const seen = new Map();
  let total = 0;
  ws.eachRow((row, line) => {
    if (line === 1) return;
    const input = Object.fromEntries(Object.entries(columns).map(([k, col]) => [k, row.getCell(col).value]));
    if (Object.values(input).every((v) => !cellText(v))) return; // empty row
    total += 1;
    if (total > MAX_IMPORT_ROWS) return;
    const { garage, error } = checkGarage(input);
    if (error) return errors.push({ line, message: error });
    const key = garage.ref ? `ref:${garage.ref.toLowerCase()}` : spotKey(garage);
    if (seen.has(key)) return errors.push({ line, message: `Same garage as line ${seen.get(key)}` });
    seen.set(key, line);
    rows.push({ line, ...garage });
  });
  if (total > MAX_IMPORT_ROWS) throw new HttpError(400, `The file has ${total} garages. Import at most ${MAX_IMPORT_ROWS} at a time.`, 'too_many_rows');
  return { total, rows, errors };
}

const FIELDS = ['ref', 'name', 'owner_name', 'phone', 'address', 'city', 'repairs', 'lat', 'lng', 'visible', 'notes', 'travel_area', 'travel_km'];
const same = (a, b) => (typeof b === 'number' ? Math.abs(Number(a) - b) < 1e-9 : (a ?? null) === (b ?? null));

/**
 * Saves the rows: a row with a Ref updates the garage with that Ref; a row without one updates the garage
 * with the same mobile at the same spot. Everything else is added. With dryRun nothing is written.
 */
export async function saveGarages(db, rows, { dryRun = false } = {}) {
  const existing = await db.prepare(`SELECT ${['id', ...FIELDS].join(', ')} FROM listed_garages`).all();
  const byRef = new Map(existing.filter((g) => g.ref).map((g) => [g.ref.toLowerCase(), g]));
  const atSpot = new Map(existing.filter((g) => !g.ref).map((g) => [spotKey(g), g]));
  const toAdd = [];
  const toUpdate = [];
  let unchanged = 0;
  for (const r of rows) {
    const old = r.ref ? byRef.get(r.ref.toLowerCase()) : atSpot.get(spotKey(r));
    if (!old) toAdd.push(r);
    else if (FIELDS.every((k) => same(old[k], r[k]))) unchanged += 1;
    else toUpdate.push({ ...r, id: old.id });
  }
  if (!dryRun) {
    const now = nowIso();
    for (let i = 0; i < toAdd.length; i += BATCH) {
      const chunk = toAdd.slice(i, i + BATCH);
      await db.prepare(`INSERT INTO listed_garages (${FIELDS.join(', ')}, created_at, updated_at) VALUES ${chunk.map(() => `(${FIELDS.map(() => '?').join(',')},?,?)`).join(',')}`)
        .run(...chunk.flatMap((r) => [...FIELDS.map((k) => r[k] ?? null), now, now]));
    }
    for (let i = 0; i < toUpdate.length; i += BATCH) {
      const chunk = toUpdate.slice(i, i + BATCH);
      await db.prepare(`UPDATE listed_garages AS g SET ${FIELDS.map((k) => `${k} = v.${k}`).join(', ')}, updated_at = ?
          FROM (VALUES ${chunk.map(() => '(?::int,?,?,?,?,?,?,?,?::double precision,?::double precision,?::int,?,?,?::int)').join(',')})
            AS v(id, ${FIELDS.join(', ')}) WHERE g.id = v.id`)
        .run(now, ...chunk.flatMap((r) => [r.id, ...FIELDS.map((k) => r[k] ?? null)]));
    }
  }
  return { added: toAdd.length, updated: toUpdate.length, unchanged };
}

const EARTH_KM = 6371;
export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

/** Kilometres from a point to the nearest place on a road given as points (flat-earth maths: fine for some tens of km). */
function kmToRoad(p, road) {
  const kx = 111.32 * Math.cos((p.lat * Math.PI) / 180);
  const at = road.map(([lat, lng]) => [(lng - p.lng) * kx, (lat - p.lat) * 111.32]);
  let best = Infinity;
  for (let i = 1; i < at.length; i += 1) {
    const [[ax, ay], [bx, by]] = [at[i - 1], at[i]];
    const t = Math.min(Math.max(-(ax * (bx - ax) + ay * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0), 1);
    best = Math.min(best, Math.hypot(ax + t * (bx - ax), ay + t * (by - ay)));
  }
  return best;
}

/**
 * Garages for a driver at a point: first the mechanics who come to the driver there, either because the point is in
 * their area or because it is within their own distance from the garage (nearest first, then those
 * without a fixed place), then the visible garages within radiusKm, nearest first. At most MAX_NEARBY together.
 */
export async function garagesNear(db, center, radiusKm) {
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.max(Math.cos((center.lat * Math.PI) / 180), 0.01));
  const areas = Object.keys(TRAVEL_AREAS).filter((a) => kmToRoad(center, TRAVEL_AREAS[a].road) <= TRAVEL_AREAS[a].sideKm);
  const comes = areas.length ? `OR travel_area IN (${areas.map(() => '?').join(',')})` : '';
  const rows = await db.prepare(`SELECT id, ref, name, owner_name, phone, address, city, repairs, lat, lng, travel_area, travel_km FROM listed_garages
      WHERE visible = 1 AND ((lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?) OR travel_km IS NOT NULL ${comes})`)
    .all(center.lat - dLat, center.lat + dLat, center.lng - dLng, center.lng + dLng, ...areas);
  const all = rows.map((g) => {
    const away = g.lat == null ? null : distanceKm(center, { lat: Number(g.lat), lng: Number(g.lng) });
    const inOwnRange = g.travel_km != null && away != null && away <= g.travel_km;
    return { ...g, distanceKm: away, comesTo: areas.includes(g.travel_area) ? TRAVEL_AREAS[g.travel_area].label : inOwnRange ? `${g.travel_km} km` : null };
  });
  const byDistance = (a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9) || String(a.ref ?? '').localeCompare(String(b.ref ?? '')) || a.id - b.id;
  const registered = await registeredNear(db, center, radiusKm);
  // A surveyed garage that has since registered in the app is shown once, as the registered mechanic.
  const known = new Set(registered.map((m) => last10(m.phone)).filter(Boolean));
  const listed = all.filter((g) => !known.has(last10(g.phone)));
  return [
    ...listed.filter((g) => g.comesTo).sort(byDistance),
    ...registered,
    ...listed.filter((g) => !g.comesTo && g.distanceKm != null && g.distanceKm <= radiusKm).sort(byDistance),
  ].slice(0, MAX_NEARBY);
}

const last10 = (phone) => String(phone ?? '').replace(/\D/g, '').slice(-10) || null;
const MAX_SERVICE_KM = 200; // the largest service distance the mechanic app accepts

/**
 * Mechanics who registered in the app and were approved: those whose own service distance reaches the driver (they
 * get the driver's SOS) and those within radiusKm. Available ones first, then nearest. Listed by their garage pin,
 * never by the phone's live position.
 */
async function registeredNear(db, center, radiusKm) {
  const reach = Math.max(radiusKm, MAX_SERVICE_KM);
  const dLat = reach / 111.32;
  const dLng = reach / (111.32 * Math.max(Math.cos((center.lat * Math.PI) / 180), 0.01));
  const rows = await db.prepare(`SELECT m.id, m.name, m.business_name, m.phone, m.area, m.city, m.lat, m.lng, m.service_radius_km, m.availability,
      (SELECT string_agg(c.name, ', ' ORDER BY c.sort_order) FROM mechanic_categories mc JOIN service_categories c ON c.id = mc.category_id
        WHERE mc.mechanic_id = m.id) AS skills
    FROM mechanics m WHERE m.is_demo = 0 AND m.verification_status = 'verified' AND m.lat BETWEEN ? AND ? AND m.lng BETWEEN ? AND ?`)
    .all(center.lat - dLat, center.lat + dLat, center.lng - dLng, center.lng + dLng);
  return rows.map((m) => ({ m, away: distanceKm(center, { lat: Number(m.lat), lng: Number(m.lng) }) }))
    .filter(({ m, away }) => away <= m.service_radius_km || away <= radiusKm)
    .sort((a, b) => (a.m.availability === 'online' ? 0 : 1) - (b.m.availability === 'online' ? 0 : 1) || a.away - b.away)
    .map(({ m, away }) => ({
      id: m.id, registered: true, available: m.availability === 'online', name: m.business_name || m.name, owner_name: m.name, phone: m.phone,
      address: [m.area, m.city].filter(Boolean).join(', ') || null, city: m.city, repairs: m.skills, lat: m.lat, lng: m.lng,
      distanceKm: away, comesTo: away <= m.service_radius_km ? `${m.service_radius_km} km` : null,
    }));
}
