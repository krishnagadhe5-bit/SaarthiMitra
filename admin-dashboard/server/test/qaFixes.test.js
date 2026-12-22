// Fixes from the QA report of 21 December 2026: matching by skills and working hours, giving a job back, registered
// mechanics in Find Mechanic, mechanics deleting their account, and clear answers to bad input.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, getDb } = ctx;
const { issueSession } = await import('../src/lib/mobile.js');
const { skillFits, inWorkingHours } = await import('../src/lib/matching.js');
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });

// A stand-in Supabase: GET /auth/v1/user answers with the email of the tokens it knows.
const supabaseUsers = new Map();
const fake = createServer((req, res) => {
  const user = supabaseUsers.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));
  if (req.url === '/auth/v1/user' && user) res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(user));
  else res.writeHead(401, { 'content-type': 'application/json' }).end('{"msg":"invalid JWT"}');
}).listen(0, '127.0.0.1');
await new Promise((r) => fake.once('listening', r));
after(() => fake.close());
process.env.SUPABASE_URL = `http://127.0.0.1:${fake.address().port}/`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_only';
let n = 0;
const tokenFor = (email) => {
  const token = `qa-fix-token-${++n}-${'x'.repeat(30)}`;
  supabaseUsers.set(token, { id: `u${n}`, aud: 'authenticated', email, email_confirmed_at: new Date().toISOString() });
  return token;
};

const SPOT = { lat: 16.74621, lng: 74.28179 };
const NEAR = { lat: 16.76, lng: 74.29 };
async function driver(name = 'QA Driver') {
  n += 1;
  const now = new Date().toISOString();
  const id = (await getDb().prepare('INSERT INTO users (name, phone, city, registered_at, last_active_at) VALUES (?,?,?,?,?) RETURNING id')
    .run(name, `+91 96000 ${String(10000 + n)}`, 'Kolhapur', now, now)).lastInsertRowid;
  await getDb().prepare('INSERT INTO driver_profiles (user_id, data) VALUES (?,?)').run(id, JSON.stringify({ documents: [], notificationPrefs: {}, kyc: {} }));
  return { id, token: (await issueSession('driver', id)).accessToken };
}
async function mechanic({ skills = [], availability, at = NEAR, online = true, email = null, name } = {}) {
  n += 1;
  const mobile = String(9500000000 + n);
  const now = new Date().toISOString();
  const id = (await getDb().prepare(`INSERT INTO mechanics (name, phone, city, lat, lng, service_radius_km, verification_status, availability, applied_at)
    VALUES (?,?,?,?,?,30,'verified',?,?) RETURNING id`).run(name ?? `QA Mechanic ${n}`, `+91 ${mobile}`, 'Kolhapur', at.lat, at.lng, online ? 'online' : 'offline', now)).lastInsertRowid;
  const data = JSON.stringify({ skills: { selected: skills }, ...(availability ? { availability } : {}) });
  const acc = (await getDb().prepare('INSERT INTO mechanic_accounts (mobile, data, mechanic_id, created_at, email) VALUES (?,?,?,?,?) RETURNING id').run(mobile, data, id, now, email)).lastInsertRowid;
  return { id, acc, mobile, token: (await issueSession('mechanic', acc)).accessToken };
}
// The tests share one database: counts of notified mechanics are exact only when the others are offline.
const onlyOnline = (...ids) => getDb().prepare(`UPDATE mechanics SET availability = 'offline' WHERE id NOT IN (${ids.map(() => '?').join(',')})`).run(...ids);
async function sos(d, category = 'ENGINE', location = SPOT) {
  n += 1;
  return app('POST', '/requests/breakdown', { token: d.token, body: { clientRequestId: `qa-fix-${n}`, category, description: 'Stopped on the highway', location: { ...location, address: 'Shiroli MIDC', city: 'Kolhapur', source: 'GPS' } } });
}
const listed = async (m, id) => (await app('GET', '/mechanic/requests', { token: m.token })).json.requests?.some((r) => r.id === id);

test('working hours are read in India time, and a night shift runs past midnight', () => {
  const at = (iso) => Date.parse(iso); // 22 December 2026 is a Tuesday
  const night = { days: ['Mon', 'Tue'], from: '20:00', to: '06:00', emergency247: false };
  assert.equal(inWorkingHours(night, at('2026-12-22T16:00:00Z')), true, 'Tuesday 21:30');
  assert.equal(inWorkingHours(night, at('2026-12-22T23:00:00Z')), true, 'Wednesday 04:30, still the Tuesday shift');
  assert.equal(inWorkingHours(night, at('2026-12-23T16:00:00Z')), false, 'Wednesday 21:30: no shift on Wednesdays');
  const day = { days: ['Tue'], from: '08:00', to: '20:00' };
  assert.equal(inWorkingHours(day, at('2026-12-22T03:00:00Z')), true, 'Tuesday 08:30');
  assert.equal(inWorkingHours(day, at('2026-12-22T15:00:00Z')), false, 'Tuesday 20:30');
  assert.equal(inWorkingHours({ ...day, emergency247: true }, at('2026-12-22T15:00:00Z')), true, '24/7');
  assert.equal(inWorkingHours(undefined), true, 'no hours given');
  assert.deepEqual([skillFits(['fuel'], 'BRAKE'), skillFits(['brake'], 'BRAKE'), skillFits(['fuel'], 'ACCIDENT'), skillFits([], 'BRAKE'), skillFits(['cooling'], 'OVERHEATING')],
    [false, true, true, true, true]);
});

test('a request goes only to mechanics who do that work, and is pushed only within working hours', async () => {
  const d = await driver();
  const fuelOnly = await mechanic({ skills: ['fuel'] });
  const brakes = await mechanic({ skills: ['brake', 'engine'] });
  const closed = await mechanic({ skills: ['brake'], availability: { days: ['Sun'], from: '00:00', to: '00:01', emergency247: false } });
  await onlyOnline(fuelOnly.id, brakes.id, closed.id);
  const created = await sos(d, 'BRAKE');
  assert.equal(created.status, 200);
  assert.equal(created.json.mechanicsNotified, 1, 'only the brake mechanic within working hours is told');
  assert.equal(await listed(fuelOnly, created.json.id), false, 'a fuel-only mechanic does not see a brake SOS');
  assert.equal((await app('POST', `/mechanic/requests/${created.json.id}/accept`, { token: fuelOnly.token })).status, 404);
  assert.equal(await listed(closed, created.json.id), true, 'outside working hours the request is still listed in the app');
  assert.equal(await listed(brakes, created.json.id), true);
  await app('POST', `/requests/${created.json.id}/cancel`, { token: d.token });
});

test('a mechanic can give an accepted job back before arriving; it is offered to the others again', async () => {
  const d = await driver('Released Driver');
  const first = await mechanic({ skills: ['engine'] });
  const second = await mechanic({ skills: ['engine'] });
  await onlyOnline(first.id, second.id);
  const id = (await sos(d)).json.id;
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: first.token })).status, 200);
  const release = (body) => app('POST', `/mechanic/jobs/${id}/release`, { token: first.token, body });
  assert.equal((await release({})).status, 400, 'a reason is needed');
  assert.equal((await release({ reason: 'Accepted by mistake' })).status, 200);
  const seen = (await app('GET', `/requests/${id}`, { token: d.token })).json;
  assert.deepEqual([seen.status, seen.assignment], ['SEARCHING_FOR_MECHANIC', null]);
  assert.equal((await getDb().prepare('SELECT mechanics_notified FROM request_app WHERE request_id = ?').get(id)).mechanics_notified, 1, 'offered again, not to the one who gave it back');
  assert.ok((await app('GET', '/notifications', { token: d.token })).json.items.some((x) => x.title === 'Finding another mechanic'));
  assert.equal(await listed(second, id), true);
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: second.token })).status, 200);

  // At the breakdown it can no longer be given back.
  await app('POST', '/mechanic/position', { token: second.token, body: SPOT });
  await app('POST', `/mechanic/jobs/${id}/status`, { token: second.token, body: { next: 'travelling' } });
  assert.equal((await app('POST', `/mechanic/jobs/${id}/status`, { token: second.token, body: { next: 'arrived' } })).status, 200);
  const late = await app('POST', `/mechanic/jobs/${id}/release`, { token: second.token, body: { reason: 'Cannot finish' } });
  assert.deepEqual([late.status, late.json.error.code], [409, 'TOO_LATE']);
});

test('Find Mechanic lists approved registered mechanics with their Available state, once', async () => {
  const d = await driver();
  const on = await mechanic({ name: 'Registered Online', at: { lat: 16.75, lng: 74.285 } });
  const off = await mechanic({ name: 'Registered Offline', at: { lat: 16.751, lng: 74.286 }, online: false });
  // The same person surveyed earlier: shown once, as the registered mechanic.
  await getDb().prepare(`INSERT INTO listed_garages (ref, name, owner_name, phone, address, city, lat, lng, visible, created_at, updated_at)
    VALUES ('QA-1', 'Old Survey Entry', 'Registered Online', ?, 'Shiroli', 'Kolhapur', 16.75, 74.285, 1, ?, ?)`).run(on.mobile, new Date().toISOString(), new Date().toISOString());
  const items = (await app('GET', `/garages/nearby?lat=${SPOT.lat}&lng=${SPOT.lng}&radiusKm=20`, { token: d.token })).json.items;
  const mine = items.filter((g) => g.id === `sm-mech-${on.id}` || g.id === `sm-mech-${off.id}`);
  assert.deepEqual(mine.map((g) => [g.registered, g.available]), [[true, true], [true, false]], 'the available one first');
  assert.equal(mine[0].phone, on.mobile);
  assert.ok(!items.some((g) => g.name === 'Old Survey Entry'));
  const asked = await app('POST', '/mechanic-requests', { token: d.token, body: { mechanicId: `sm-mech-${on.id}` } });
  assert.deepEqual([asked.status, asked.json.error.code], [400, 'USE_SOS']);
});

test('a mechanic deletes their own account after confirming their email; payment records keep an anonymous row', async () => {
  const m = await mechanic({ email: 'leaving.mechanic@example.com' });
  const del = (token) => app('POST', '/mechanic/me/delete', { token: m.token, body: { accessToken: token } });
  assert.equal((await del(tokenFor('someone.else@example.com'))).status, 403, 'only with their own email');
  assert.equal((await del(tokenFor('leaving.mechanic@example.com'))).status, 200);
  assert.equal(await getDb().prepare('SELECT id FROM mechanics WHERE id = ?').get(m.id), undefined, 'no payments: removed');
  assert.equal(await getDb().prepare('SELECT id FROM mechanic_accounts WHERE id = ?').get(m.acc), undefined);
  assert.equal((await app('GET', '/mechanic/me', { token: m.token })).status, 401, 'signed out everywhere');

  const paid = await mechanic({ email: 'paid.mechanic@example.com' });
  const d = await driver();
  await getDb().prepare(`INSERT INTO requests (id, user_id, category_id, status, mechanic_id, created_at, updated_at) VALUES ('SM-R-QA0001', ?, 'engine', 'completed', ?, ?, ?)`)
    .run(d.id, paid.id, new Date().toISOString(), new Date().toISOString());
  await getDb().prepare(`INSERT INTO transactions (id, request_id, user_id, mechanic_id, amount_paise, method, collected_by, status, commission_bp, commission_paise, received_at, recorded_at)
    VALUES ('SM-P-QA0001', 'SM-R-QA0001', ?, ?, 100000, 'cash', 'mechanic', 'success', 1000, 10000, ?, ?)`).run(d.id, paid.id, new Date().toISOString(), new Date().toISOString());
  assert.equal((await app('POST', '/mechanic/me/delete', { token: paid.token, body: { accessToken: tokenFor('paid.mechanic@example.com') } })).status, 200);
  const kept = await getDb().prepare('SELECT name, phone, verification_status FROM mechanics WHERE id = ?').get(paid.id);
  assert.deepEqual([kept.name, kept.phone, kept.verification_status], ['Deleted mechanic', `deleted-${paid.id}`, 'suspended']);
});

test('bad input gets a clear 400, never a server error', async () => {
  const d = await driver();
  const staff = await ctx.login('super_admin');
  assert.equal((await call('PATCH', '/garages/abc', { cookie: staff, body: { visible: false } })).status, 400);
  assert.equal((await call('PATCH', '/garages/99999999999', { cookie: staff, body: { visible: false } })).status, 400);
  assert.equal((await app('POST', '/requests/breakdown', { token: d.token, body: { clientRequestId: 'qa-bad-1', category: 'constructor', location: SPOT } })).status, 400);
  assert.equal((await app('POST', '/reports', { token: d.token, body: { category: 'OTHER', description: 'Hidden \u0000 character in the text' } })).status, 400);
  assert.equal((await call('GET', '/auth/me', { cookie: 'sm_admin_sid=%E0%A4%A' })).status, 401, 'a damaged cookie is ignored');
  assert.equal((await app('PUT', '/drivers/me', { token: d.token, body: { licence: { expiryDate: '2026-99-99' } } })).status, 400);
  assert.equal((await app('PUT', '/drivers/me', { token: d.token, body: { licence: { expiryDate: '2027-02-30' } } })).status, 400);
  assert.equal((await sos(d, 'ENGINE', { lat: 0, lng: 0 })).status, 400, 'an SOS at 0,0 means the phone had no position');
});

test('no photos are added to a cancelled request', async () => {
  const d = await driver();
  const id = (await sos(d)).json.id;
  await app('POST', `/requests/${id}/cancel`, { token: d.token });
  const form = new FormData();
  form.append('files', new Blob([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')], { type: 'image/png' }), 'late.png');
  const late = await app('POST', `/requests/${id}/media`, { token: d.token, form });
  assert.deepEqual([late.status, late.json.error.code], [409, 'REQUEST_CLOSED']);
});

test('an email only typed into a profile does not stop its real owner from registering', async () => {
  const squatter = await driver('Typed Email');
  await getDb().prepare("UPDATE users SET email = 'real.owner@example.com' WHERE id = ?").run(squatter.id);
  const form = { fullName: 'Real Owner', phone: '9123400001', email: 'real.owner@example.com', address: 'Kagal', state: 'Maharashtra', city: 'Kolhapur', preferredLanguage: 'en' };
  assert.equal((await app('POST', '/auth/email/supabase/start', { body: { ...form, purpose: 'REGISTER' } })).status, 200);
  const done = await app('POST', '/auth/email/supabase/finish', { body: { accessToken: tokenFor('real.owner@example.com'), purpose: 'REGISTER' } });
  assert.equal(done.status, 200);
  assert.equal(done.json.isNewUser, true);
  assert.equal((await getDb().prepare('SELECT email FROM users WHERE id = ?').get(squatter.id)).email, null, 'the unproven copy is removed');
});
