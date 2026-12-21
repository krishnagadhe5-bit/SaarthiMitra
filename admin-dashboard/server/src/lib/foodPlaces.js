// Dhabas and other food places near a driver (table food_places), answered by this server so the app does not
// depend on the free public OpenStreetMap servers, which are often down.
//
// The data is a copy of the Overture Maps "places" theme (Meta, Microsoft, Foursquare and others; licences
// CDLA-Permissive-2.0, Apache-2.0 and CC0), cut down to food places in and around Maharashtra by
// scripts/build-food-places.py. It has no ratings or opening hours, and nobody at SaarthiMitra checked it.
import { createReadStream, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import { getDb, tx } from '../db/index.js';
import { distanceKm } from './garages.js';

const FILE = fileURLToPath(new URL('../../assets/food-places.ndjson.gz', import.meta.url));
export const FOOD_CATEGORIES = ['RESTAURANT', 'DHABA', 'HOTEL', 'CAFE', 'FAST_FOOD'];
export const MAX_FOOD_RESULTS = 200;
const BATCH = 500;
const LOAD_LOCK = 72410733; // two server instances starting together (a deploy) must not load at the same time
const COLUMNS = ['source_id', 'release', 'name', 'kind', 'categories', 'phone', 'address', 'city', 'lat', 'lng'];

/**
 * Loads the data file when the database does not hold this version yet. All or nothing: until the new rows are
 * complete, drivers keep getting the old ones. Returns a line for the startup log.
 */
export async function loadFoodPlaces(file = FILE) {
  if (!existsSync(file)) return 'no data file';
  const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })[Symbol.asyncIterator]();
  const { release, count } = JSON.parse((await lines.next()).value);
  const loaded = async () => Number((await getDb().prepare('SELECT COUNT(*) AS n FROM food_places WHERE release = ?').get(release)).n);
  if (await loaded() === count) { await lines.return?.(); return `${count} places (${release})`; }
  return tx(async (db) => {
    await db.prepare('SELECT pg_advisory_xact_lock(?)').get(LOAD_LOCK);
    if (await loaded() === count) return `${count} places (${release})`;
    await db.prepare('DELETE FROM food_places').run();
    let batch = [];
    let total = 0;
    const save = async () => {
      if (!batch.length) return;
      await db.prepare(`INSERT INTO food_places (${COLUMNS.join(', ')}) VALUES ${batch.map(() => `(${COLUMNS.map(() => '?').join(',')})`).join(',')}`)
        .run(...batch.flatMap(([id, name, kind, categories, phone, address, city, lat, lng]) => [id, release, name, kind, `,${categories.join(',')},`, phone, address, city, lat, lng]));
      total += batch.length;
      batch = [];
    };
    for await (const line of lines) {
      if (!line) continue;
      batch.push(JSON.parse(line));
      if (batch.length === BATCH) await save();
    }
    await save();
    if (total !== count) throw new Error(`the food data file is damaged: ${total} places instead of ${count}`);
    return `loaded ${total} places (${release})`;
  });
}

/** Food places within radiusKm, nearest first, at most MAX_FOOD_RESULTS. `truncated`: there were more, farther away. */
export async function foodNear(db, center, radiusKm, { category = 'ALL', query = '' } = {}) {
  const dLat = radiusKm / 111.32;
  const shrink = Math.max(Math.cos((center.lat * Math.PI) / 180), 0.01);
  const dLng = radiusKm / (111.32 * shrink);
  const where = ['lat BETWEEN ? AND ?', 'lng BETWEEN ? AND ?'];
  const params = [center.lat - dLat, center.lat + dLat, center.lng - dLng, center.lng + dLng];
  if (FOOD_CATEGORIES.includes(category)) { where.push('categories LIKE ?'); params.push(`%,${category},%`); }
  const q = String(query ?? '').trim().toLowerCase().slice(0, 60);
  if (q) { where.push("lower(name) LIKE ? ESCAPE '!'"); params.push(`%${q.replace(/[!%_]/g, '!$&')}%`); }
  const rows = await db.prepare(`SELECT id, name, kind, phone, address, city, lat, lng FROM food_places WHERE ${where.join(' AND ')}
      ORDER BY power(lat - ?::double precision, 2) + power((lng - ?::double precision) * ?::double precision, 2) LIMIT ?`)
    .all(...params, center.lat, center.lng, shrink, MAX_FOOD_RESULTS + 1);
  const inRange = rows
    .map((p) => ({ ...p, distanceKm: distanceKm(center, { lat: Number(p.lat), lng: Number(p.lng) }) }))
    .filter((p) => p.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
  return { items: inRange.slice(0, MAX_FOOD_RESULTS), truncated: inRange.length > MAX_FOOD_RESULTS };
}
