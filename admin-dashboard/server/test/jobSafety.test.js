// Rules that protect a driver who is waiting for help: arrival is checked, a running job cannot be deleted, and who
// and where the driver is stays private until a mechanic accepts. (Simultaneous requests need a real PostgreSQL:
// the embedded database of these tests runs one query at a time.)
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, login, getDb } = ctx;
const { issueSession } = await import('../src/lib/mobile.js');
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });

const SPOT = { lat: 16.74621, lng: 74.28179 };
const FAR = { lat: 16.94621, lng: 74.28179 }; // 22 km north
let n = 0;
async function driver(name) {
  n += 1;
  const id = (await getDb().prepare('INSERT INTO users (name, phone, city, registered_at, last_active_at) VALUES (?,?,?,?,?) RETURNING id')
    .run(name, `+91 97000 ${String(10000 + n)}`, 'Kolhapur', new Date().toISOString(), new Date().toISOString())).lastInsertRowid;
  await getDb().prepare('INSERT INTO driver_profiles (user_id, data) VALUES (?,?)').run(id, JSON.stringify({ documents: [], notificationPrefs: {}, kyc: {} }));
  return { id, token: (await issueSession('driver', id)).accessToken };
}
async function mechanic() {
  n += 1;
  const mobile = String(9600000000 + n);
  const now = new Date().toISOString();
  const id = (await getDb().prepare(`INSERT INTO mechanics (name, phone, city, lat, lng, service_radius_km, verification_status, availability, applied_at)
    VALUES (?,?,?,?,?,40,'verified','online',?) RETURNING id`).run(`Mechanic ${n}`, mobile, 'Kolhapur', FAR.lat, FAR.lng, now)).lastInsertRowid;
  const acc = (await getDb().prepare('INSERT INTO mechanic_accounts (mobile, data, mechanic_id, created_at) VALUES (?,?,?,?) RETURNING id').run(mobile, '{}', id, now)).lastInsertRowid;
  return { id, token: (await issueSession('mechanic', acc)).accessToken };
}
async function sos(d) {
  n += 1;
  const r = await app('POST', '/requests/breakdown', { token: d.token, body: { clientRequestId: `job-safety-${n}`, category: 'ENGINE', description: 'Engine stopped', location: { ...SPOT, address: 'Gate 4, Steel Yard, Shiroli', city: 'Kolhapur', source: 'GPS' } } });
  assert.equal(r.status, 200);
  return r.json.id;
}
const step = (m, id, next) => app('POST', `/mechanic/jobs/${id}/status`, { token: m.token, body: { next } });
const complete = (m, id) => app('POST', `/mechanic/jobs/${id}/complete`, { token: m.token, body: { issues: ['Engine'], items: [], labour: 5000, photos: [] } });

test('"arrived" is refused from 22 km away on every route, and the driver can still cancel', async () => {
  const [d, m] = [await driver('Waiting Driver'), await mechanic()];
  const id = await sos(d);
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: m.token })).status, 200);
  await app('POST', '/mechanic/position', { token: m.token, body: FAR });
  assert.equal((await step(m, id, 'travelling')).status, 200);
  const refused = await step(m, id, 'arrived');
  assert.deepEqual([refused.status, refused.json.error.code], [409, 'TOO_FAR']);
  assert.equal((await step(m, id, 'inspecting')).status, 409);
  assert.equal((await complete(m, id)).json.error.code, 'NOT_ARRIVED');
  assert.equal((await app('POST', `/requests/${id}/cancel`, { token: d.token })).status, 200);

  // At the breakdown the same step works, and counts as a checked arrival.
  const second = await sos(d);
  await app('POST', `/mechanic/requests/${second}/accept`, { token: m.token });
  await app('POST', '/mechanic/position', { token: m.token, body: SPOT });
  await step(m, second, 'travelling');
  const ok = await step(m, second, 'arrived');
  assert.deepEqual([ok.status, ok.json.timeline.at(-1).verified], [200, true]);
  assert.equal((await complete(m, second)).status, 200);
});

test('before accepting, a mechanic sees the problem and the area, not who or exactly where the driver is', async () => {
  const [d, m] = [await driver('Private Driver'), await mechanic()];
  const id = await sos(d);
  await getDb().prepare("UPDATE requests SET vehicle_number = 'MH09AB1234' WHERE id = ?").run(id);
  const open = (await app('GET', '/mechanic/requests', { token: m.token })).json.requests.find((r) => r.id === id);
  const one = (await app('GET', `/mechanic/requests/${id}`, { token: m.token })).json;
  for (const r of [open, one]) {
    assert.deepEqual([r.driver.name, r.driver.phone, r.truck.registration, r.description], ['Truck driver', '', '', 'Engine stopped']);
    assert.deepEqual([r.location.lat, r.location.lng], [16.75, 74.28], 'rounded to about a kilometre');
    assert.ok(Number.isInteger(r.distanceKm) && r.distanceKm >= 1, 'the distance does not give the place away either');
    assert.ok(!/Private Driver|MH09AB1234|Steel Yard|16\.746|74\.2817/.test(JSON.stringify(r)));
  }
  const mine = (await app('POST', `/mechanic/requests/${id}/accept`, { token: m.token })).json;
  assert.deepEqual([mine.driver.name, mine.truck.registration, mine.location.lat, mine.location.address], ['Private Driver', 'MH09AB1234', SPOT.lat, 'Gate 4, Steel Yard, Shiroli']);
  assert.match(mine.driver.phone, /^97000\d{5}$/);
});

test('a driver or request with help on the way cannot be deleted', async () => {
  const [d, m] = [await driver('Deletable Driver'), await mechanic()];
  const cookie = await login('super_admin');
  const del = (body) => call('POST', '/data/delete', { cookie, body: { ...body, userId: d.id, confirm: 'DELETE' } });
  const done = await sos(d);
  await app('POST', `/requests/${done}/cancel`, { token: d.token });
  const running = await sos(d);
  await app('POST', `/mechanic/requests/${running}/accept`, { token: m.token });

  const refused = await del({ what: 'driver' });
  assert.equal(refused.status, 409);
  assert.match(refused.json.error.message, /1 request in progress/);
  const some = await del({ what: 'requests' });
  assert.deepEqual([some.status, some.json.deleted, some.json.skipped], [200, 1, 1], 'finished requests go, the running one stays');
  assert.match(some.json.message, /1 still in progress/);
  assert.equal((await app('GET', `/mechanic/jobs/${running}`, { token: m.token })).json.id, running, 'the mechanic still has the job');

  await app('POST', `/requests/${running}/cancel`, { token: d.token });
  assert.equal((await del({ what: 'driver' })).status, 200);
});

test('request numbers continue after rows that were numbered another way', async () => {
  const d = await driver('Numbered Driver');
  const top = Number((await getDb().prepare("SELECT MAX(CAST(substr(id, 6) AS INTEGER)) AS n FROM requests WHERE id LIKE 'SM-R-%'").get()).n);
  await getDb().prepare('ALTER SEQUENCE request_number RESTART').run(); // as on the first start with this version
  assert.equal(await sos(d), `SM-R-${String(top + 1).padStart(6, '0')}`);
  assert.equal(await sos(await driver('Next Driver')), `SM-R-${String(top + 2).padStart(6, '0')}`);
});
