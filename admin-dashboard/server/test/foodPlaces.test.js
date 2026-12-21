// "Dhabas & Food": loading the data file, and the driver's nearby list.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createReadStream, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGunzip, gzipSync } from 'node:zlib';

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, getDb } = ctx;
const { loadFoodPlaces } = await import('../src/lib/foodPlaces.js');

const dir = mkdtempSync(join(tmpdir(), 'sm-food-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const SHIROLI = { lat: 16.7462, lng: 74.2818 };
const place = (id, name, kind, cats, at, phone = '+919876543210') => [id, name, kind, cats, phone, 'NH-48', 'Kolhapur', at.lat, at.lng];
const north = (km) => ({ lat: SHIROLI.lat + km / 111.2, lng: SHIROLI.lng });
function file(release, rows, count = rows.length) {
  const path = join(dir, `${release}-${Math.random()}.gz`);
  writeFileSync(path, gzipSync([{ release, count }, ...rows].map((r) => JSON.stringify(r)).join('\n')));
  return path;
}
const FIRST = [
  place('a', 'Naik Dhaba', 'DHABA', ['DHABA', 'RESTAURANT'], north(3)),
  place('b', 'Hotel Sai', 'HOTEL', ['HOTEL', 'RESTAURANT'], north(1), null),
  place('c', '100% Veg Corner', 'FOOD_STALL', ['FAST_FOOD'], north(6)),
  place('d', 'Far Dhaba', 'DHABA', ['DHABA', 'RESTAURANT'], north(30)),
];
const count = async () => Number((await getDb().prepare('SELECT COUNT(*) AS n FROM food_places').get()).n);

async function driver(phone) {
  const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });
  const reg = await app('POST', '/auth/register', { body: { fullName: 'Food Test Driver', countryCode: '+91', phone, address: 'Shiroli', state: 'Maharashtra', city: 'Kolhapur', preferredLanguage: 'mr' } });
  const v = await app('POST', '/auth/verify-otp', { body: { countryCode: '+91', phone, otp: reg.json.devOtp, purpose: 'REGISTER' } });
  return (at, radiusKm, more = '') => app('GET', `/food-places/nearby?lat=${at.lat}&lng=${at.lng}&radiusKm=${radiusKm}${more}`, { token: v.json.accessToken });
}

test('the data file is loaded once, a newer one replaces it, and a damaged one changes nothing', async () => {
  assert.match(await loadFoodPlaces(file('r1', FIRST)), /loaded 4 places/);
  assert.equal(await loadFoodPlaces(file('r1', FIRST)), '4 places (r1)', 'the same version is not loaded again');
  assert.equal(await loadFoodPlaces(join(dir, 'missing.gz')), 'no data file');
  await assert.rejects(loadFoodPlaces(file('r2', FIRST.slice(0, 2), 4)), /damaged/);
  assert.equal(await count(), 4, 'drivers keep the previous list');
  // Two servers starting together during a deploy.
  await Promise.all([loadFoodPlaces(file('r3', FIRST)), loadFoodPlaces(file('r3', FIRST))]);
  assert.equal(await count(), 4);
});

test('drivers get food places within the distance, nearest first, with category and name filters', async () => {
  const near = await driver('9811100011');
  const names = async (...a) => (await near(...a)).json.items.map((p) => p.name);
  assert.deepEqual(await names(SHIROLI, 10), ['Hotel Sai', 'Naik Dhaba', '100% Veg Corner']);
  assert.deepEqual(await names(SHIROLI, 5), ['Hotel Sai', 'Naik Dhaba']);
  assert.deepEqual(await names(SHIROLI, 50, '&category=DHABA'), ['Naik Dhaba', 'Far Dhaba']);
  assert.deepEqual(await names(SHIROLI, 50, '&q=sai'), ['Hotel Sai']);
  assert.deepEqual(await names(SHIROLI, 50, '&q=%25'), ['100% Veg Corner'], 'a % in the search is plain text');
  assert.deepEqual(await names({ lat: 28.6, lng: 77.2 }, 50), []);
  const [hotel, dhaba] = (await near(SHIROLI, 10)).json.items;
  assert.deepEqual([hotel.phone, hotel.kind, dhaba.phone, dhaba.distanceKm, dhaba.id.startsWith('sm-food-')], [null, 'HOTEL', '+919876543210', 3, true]);
  assert.equal((await near({ lat: 'x', lng: 74 }, 10)).status, 400);
  assert.equal((await call('GET', `/v1/food-places/nearby?lat=${SHIROLI.lat}&lng=${SHIROLI.lng}`, { csrf: false })).status, 401, 'signed-in drivers only');
});

test('a busy city stays quick and sends at most the 200 nearest', async () => {
  const many = Array.from({ length: 6000 }, (_, i) => place(`m${i}`, `Food ${i}`, 'RESTAURANT', ['RESTAURANT'], { lat: SHIROLI.lat + (i % 80) * 0.002, lng: SHIROLI.lng + Math.floor(i / 80) * 0.002 }));
  await loadFoodPlaces(file('r4', many));
  const near = await driver('9811100012');
  const started = Date.now();
  const r = (await near(SHIROLI, 50)).json;
  assert.ok(Date.now() - started < 2000, `search took ${Date.now() - started} ms`);
  assert.deepEqual([r.items.length, r.truncated], [200, true]);
  assert.ok(r.items.every((p, i, a) => !i || a[i - 1].distanceKm <= p.distanceKm));
});

test('the file in assets/ is complete and every row is usable', async () => {
  const lines = createInterface({ input: createReadStream(new URL('../assets/food-places.ndjson.gz', import.meta.url)).pipe(createGunzip()) });
  let head; let n = 0; let bad = 0; const ids = new Set();
  for await (const line of lines) {
    const r = JSON.parse(line);
    if (!head) { head = r; continue; }
    n += 1; ids.add(r[0]);
    if (!r[1] || !r[3].length || (r[4] && !/^\+91\d{10}$/.test(r[4])) || !(r[7] > 15 && r[7] < 23 && r[8] > 72 && r[8] < 81)) bad += 1;
  }
  assert.deepEqual([n, ids.size, bad], [head.count, head.count, 0]);
});
