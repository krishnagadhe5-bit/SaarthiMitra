// Dispatch rules of the mobile API: who is offered, shown and allowed to accept a request (service radius from the
// mechanic's origin), busy mechanics, honest arrival, expiry of unanswered requests and the driver's "mechanic did
// not come" cancel. A separate file from mobile.test.js so the sign-in rate limits are not shared.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const uploads = mkdtempSync(join(tmpdir(), 'sm-admin-uploads-'));
process.env.SM_UPLOAD_DIR = uploads;
after(() => rmSync(uploads, { recursive: true, force: true }));

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, getDb } = ctx;
const { expireOpenRequests } = await import('../src/lib/mobile.js');

const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PNG = `data:image/png;base64,${PNG_BYTES.toString('base64')}`;
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });

const PUNE = { lat: 18.46, lng: 73.85 };
const NAGPUR = { lat: 21.15, lng: 79.09 };
const BREAKDOWN = { lat: 18.45, lng: 73.86 };

async function newDriver(phone, fullName) {
  const reg = await app('POST', '/auth/register', { body: { fullName, countryCode: '+91', phone, address: '12 Market Road', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'mr' } });
  const v = await app('POST', '/auth/verify-otp', { body: { countryCode: '+91', phone, otp: reg.json.devOtp, purpose: 'REGISTER' } });
  assert.equal(v.status, 200);
  return v.json.accessToken;
}

/** A registered mechanic, approved and Available straight in the database (staff logins are rate limited). */
async function newMechanic(mobile, fullName, location = PUNE, radius = 30) {
  const sent = await app('POST', '/mechanic/otp/send', { body: { mobile } });
  await app('POST', '/mechanic/otp/verify', { body: { mobile, code: sent.json.demoCode } });
  const reg = await app('POST', '/mechanic/register', { body: { personal: { fullName, photo: PNG, mobile, email: '', language: 'Marathi', experienceYears: '8', bio: '' } } });
  assert.equal(reg.status, 201);
  const token = reg.json.token;
  const patch = {
    garage: { type: 'own', name: `${fullName} Garage`, address: 'Katraj Bypass, NH-48', city: 'Pune', district: 'Pune', state: 'Maharashtra', pin: '411046', location, photos: [PNG], phone: mobile, staffCount: '2' },
    skills: { selected: ['engine'], experience: {}, vehicleTypes: ['Heavy truck'], tools: '', roadside: true, hasServiceVehicle: false },
    availability: { days: ['Mon'], from: '08:00', to: '20:00', emergency247: true, serviceAreas: 'Pune, NH-48', maxDistanceKm: radius, available: true },
    documents: { idType: 'Aadhaar', idProof: { name: 'aadhaar.png', data: PNG }, certificates: [] },
  };
  assert.equal((await app('PATCH', '/mechanic/me', { token, body: { patch, completedStep: 5 } })).status, 200);
  assert.equal((await app('POST', '/mechanic/submit', { token })).status, 200);
  const id = (await getDb().prepare('SELECT mechanic_id FROM mechanic_accounts WHERE id = ?').get(Number(reg.json.mechanic.id))).mechanic_id;
  await getDb().prepare("UPDATE mechanics SET verification_status = 'verified', availability = 'online' WHERE id = ?").run(id);
  return { token, id, accountId: Number(reg.json.mechanic.id) };
}

const sos = (token, clientRequestId, location = BREAKDOWN) => app('POST', '/requests/breakdown', {
  token, body: { clientRequestId, truckId: null, category: 'OVERHEATING', description: 'Steam from the radiator', location: { ...location, address: 'NH-48 near Katraj', city: 'Pune', state: 'Maharashtra', source: 'GPS' } },
});
const feed = async (m) => (await app('GET', '/mechanic/requests', { token: m.token })).json;
const listed = async (m, id) => (await feed(m)).requests?.some((r) => r.id === id);
const setLive = (mechanicId, pos, ageMinutes = 0) => getDb().prepare('UPDATE mechanics SET location_sharing = 1, live_lat = ?, live_lng = ?, location_updated_at = ? WHERE id = ?')
  .run(pos.lat, pos.lng, new Date(Date.now() - ageMinutes * 60000).toISOString(), mechanicId);
// The tests share one database, so counts of notified mechanics are exact only when the others are offline.
const onlyOnline = (...ids) => getDb().prepare(`UPDATE mechanics SET availability = 'offline' WHERE id NOT IN (${ids.map(() => '?').join(',')})`).run(...ids);
const backdate = (id, minutes) => getDb().prepare('UPDATE requests SET created_at = ? WHERE id = ?').run(new Date(Date.now() - minutes * 60000).toISOString(), id);

test('a request outside the service radius is not listed, readable or acceptable; the driver is told how many were notified', async () => {
  const driver = await newDriver('9711100001', 'Radius Driver');
  const near = await newMechanic('9711100002', 'Near One');
  const far = await newMechanic('9711100003', 'Far One', NAGPUR);
  await onlyOnline(near.id, far.id);
  const created = await sos(driver, 'dispatch-ref-0001');
  const id = created.json.id;
  assert.equal(created.json.mechanicsNotified, 1, 'only the mechanic in range was counted');
  assert.deepEqual([created.json.expired, created.json.canCancelNoShow], [false, false]);

  assert.equal(await listed(near, id), true);
  const mine = (await feed(near)).requests.find((r) => r.id === id);
  assert.ok(typeof mine.distanceKm === 'number' && mine.distanceKm > 0);
  assert.equal((await app('GET', `/mechanic/requests/${id}`, { token: near.token })).json.driver.name, 'Truck driver', 'who the driver is stays hidden until a mechanic accepts');

  assert.equal(await listed(far, id), false);
  const peek = await app('GET', `/mechanic/requests/${id}`, { token: far.token });
  assert.equal(peek.status, 404, 'detail of a request out of range is refused');
  assert.ok(!JSON.stringify(peek.json).includes('Radius Driver') && !JSON.stringify(peek.json).includes('18.45'), 'nothing about it is revealed');
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: far.token })).status, 404, 'and it cannot be accepted');
  assert.equal((await getDb().prepare('SELECT mechanic_id FROM requests WHERE id = ?').get(id)).mechanic_id, null);

  // Offline mechanics see nothing either.
  await getDb().prepare("UPDATE mechanics SET availability = 'offline' WHERE id = ?").run(near.id);
  assert.equal((await app('GET', `/mechanic/requests/${id}`, { token: near.token })).status, 409);
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: near.token })).status, 409);
  await getDb().prepare("UPDATE mechanics SET availability = 'online' WHERE id = ?").run(near.id);

  // Accepting puts the mechanic on a job: the list says so instead of offering more.
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: near.token })).status, 200);
  const busy = await feed(near);
  assert.deepEqual([busy.blocked, busy.activeJobId, busy.requests], ['busy', id, []]);
  await app('POST', `/requests/${id}/cancel`, { token: driver });
});

test('the origin is the live position when fresh, else the garage pin', async () => {
  const driver = await newDriver('9711100011', 'Origin Driver');
  const m = await newMechanic('9711100012', 'Origin Mechanic'); // garage in Pune
  const id = (await sos(driver, 'dispatch-ref-0011')).json.id;
  assert.equal(await listed(m, id), true, 'the garage pin is near');

  await setLive(m.id, NAGPUR, 1); // fresh live position far away: it wins over the pin
  assert.equal(await listed(m, id), false);
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: m.token })).status, 404);
  assert.equal((await app('GET', `/mechanic/requests/${id}`, { token: m.token })).status, 404);

  await setLive(m.id, NAGPUR, 40); // stale: back to the garage pin
  assert.equal(await listed(m, id), true);

  // The other way round: a garage far away, but the phone is at the breakdown.
  const d2 = await newDriver('9711100013', 'Origin Driver Two');
  const traveller = await newMechanic('9711100014', 'Travelling Mechanic', NAGPUR);
  const id2 = (await sos(d2, 'dispatch-ref-0012')).json.id;
  assert.equal(await listed(traveller, id2), false);
  await setLive(traveller.id, BREAKDOWN, 2);
  assert.equal(await listed(traveller, id2), true);
  assert.equal((await app('GET', `/mechanic/requests/${id2}`, { token: traveller.token })).status, 200);
  await app('POST', `/requests/${id}/cancel`, { token: driver });
  await app('POST', `/requests/${id2}/cancel`, { token: d2 });
});

test('with no origin at all the list is blocked, detail and accept are refused and distance is never 0', async () => {
  const driver = await newDriver('9711100021', 'Lost Driver');
  const m = await newMechanic('9711100022', 'Lost Mechanic');
  const id = (await sos(driver, 'dispatch-ref-0021')).json.id;
  await getDb().prepare('UPDATE mechanics SET lat = NULL, lng = NULL, location_sharing = 0 WHERE id = ?').run(m.id);

  const out = await feed(m);
  assert.deepEqual([out.blocked, out.requests], ['no_location', []]);
  const detail = await app('GET', `/mechanic/requests/${id}`, { token: m.token });
  assert.deepEqual([detail.status, detail.json.error.code], [409, 'NO_LOCATION']);
  const accept = await app('POST', `/mechanic/requests/${id}/accept`, { token: m.token });
  assert.deepEqual([accept.status, accept.json.error.code], [409, 'NO_LOCATION']);
  assert.match(accept.json.error.message, /location/i);

  // The new request is not counted for a mechanic who cannot see it.
  await onlyOnline(m.id);
  const d2 = await newDriver('9711100023', 'Lost Driver Two');
  assert.equal((await sos(d2, 'dispatch-ref-0022')).json.mechanicsNotified, 0);

  // A mechanic with a position but a stored request without coordinates never sees distance 0.
  await setLive(m.id, PUNE, 1);
  assert.ok((await feed(m)).requests.every((r) => r.distanceKm > 0));
  await app('POST', `/requests/${id}/cancel`, { token: driver });
  await app('POST', `/requests/${(await getDb().prepare('SELECT request_id AS id FROM request_app WHERE user_id = (SELECT id FROM users WHERE phone = ?)').get('+91 97111 00023')).id}/cancel`, { token: d2 });
});

test('arrival needs a recent position near the breakdown, and the completion time stays between arrival and now', async () => {
  const driver = await newDriver('9711100031', 'Arrival Driver');
  const m = await newMechanic('9711100032', 'Arrival Mechanic');
  const id = (await sos(driver, 'dispatch-ref-0031')).json.id;
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: m.token })).status, 200);
  const trip = (body) => app('POST', `/mechanic/jobs/${id}/trip`, { token: m.token, body });

  const noPos = await trip({ to: 'arrived', by: 'manual' });
  assert.deepEqual([noPos.status, noPos.json.error.code, noPos.json.error.message], [409, 'TOO_FAR', 'You are not near the breakdown location yet']);
  const away = await trip({ to: 'arrived', by: 'manual', lat: 18.5, lng: 73.9 }); // about 6 km
  assert.deepEqual([away.status, away.json.error.code], [409, 'TOO_FAR']);
  await setLive(m.id, BREAKDOWN, 30); // near, but not from the last 15 minutes
  assert.equal((await trip({ to: 'arrived', by: 'manual' })).status, 409);
  const gps = await trip({ to: 'arrived', by: 'gps', lat: 18.46, lng: 73.86 }); // 1.1 km: too far for the automatic kind
  assert.equal(gps.status, 409);
  assert.equal((await getDb().prepare('SELECT status FROM requests WHERE id = ?').get(id)).status, 'mechanic_assigned', 'refused arrivals change nothing');

  const ok = await trip({ to: 'arrived', by: 'manual', lat: 18.455, lng: 73.86 }); // about 0.6 km
  assert.equal(ok.status, 200);
  const arrivedAt = ok.json.timeline.find((t) => t.status === 'arrived').at;

  const body = (completedAt) => ({ issues: ['Radiator'], items: [], labour: 500, completedAt, photos: [], partsUsed: '' });
  const before = await app('POST', `/mechanic/jobs/${id}/complete`, { token: m.token, body: body('2020-01-01T00:00:00.000Z') });
  assert.equal(before.status, 200);
  assert.equal(before.json.completion.completedAt, arrivedAt, 'a time before the arrival is raised to the arrival');
  const future = await newDriver('9711100033', 'Future Driver');
  const m2 = await newMechanic('9711100034', 'Future Mechanic');
  const id2 = (await sos(future, 'dispatch-ref-0032')).json.id;
  await app('POST', `/mechanic/requests/${id2}/accept`, { token: m2.token });
  await app('POST', `/mechanic/jobs/${id2}/trip`, { token: m2.token, body: { to: 'arrived', by: 'manual', ...BREAKDOWN } });
  const done = await app('POST', `/mechanic/jobs/${id2}/complete`, { token: m2.token, body: body(new Date(Date.now() + 3 * 60000).toISOString()) });
  assert.ok(Date.parse(done.json.completion.completedAt) <= Date.now(), 'a time in the future is lowered to now');
});

test('open requests expire after an hour: hidden at once, closed by the sweep, the driver is told', async () => {
  const driver = await newDriver('9711100041', 'Expiry Driver');
  const m = await newMechanic('9711100042', 'Expiry Mechanic');
  await onlyOnline(m.id);
  const id = (await sos(driver, 'dispatch-ref-0041')).json.id;
  const fresh = (await sos(await newDriver('9711100043', 'Fresh Driver'), 'dispatch-ref-0042')).json.id;
  assert.equal(await listed(m, id), true);

  await backdate(id, 61);
  assert.equal(await listed(m, id), false, 'stale requests leave the list before the sweep runs');
  const late = await app('POST', `/mechanic/requests/${id}/accept`, { token: m.token });
  assert.deepEqual([late.status, late.json.error.code], [409, 'REQUEST_EXPIRED']);

  assert.equal(await expireOpenRequests(), 1, 'only the old request is expired');
  assert.equal(await expireOpenRequests(), 0, 'and only once');
  const row = await getDb().prepare('SELECT status, cancel_reason FROM requests WHERE id = ?').get(id);
  assert.deepEqual({ ...row }, { status: 'cancelled', cancel_reason: 'No mechanic accepted in time' });
  assert.equal((await getDb().prepare('SELECT status FROM requests WHERE id = ?').get(fresh)).status, 'pending');
  const view = (await app('GET', `/requests/${id}`, { token: driver })).json;
  assert.deepEqual([view.status, view.expired, view.isTerminal, view.mechanicsNotified], ['CANCELLED', true, true, 1]);
  const notices = (await app('GET', '/notifications', { token: driver })).json.items;
  assert.ok(notices.some((n) => n.type === 'request_expired' && n.requestId === id));
  assert.ok((await getDb().prepare("SELECT 1 FROM request_events WHERE request_id = ? AND status = 'cancelled'").get(id)));
  // The driver can raise a new request again.
  assert.equal((await sos(driver, 'dispatch-ref-0043')).status, 200);
});

test('"mechanic did not come": cancel allowed after 45 minutes without a verified arrival, recorded and notified', async () => {
  const driver = await newDriver('9711100051', 'NoShow Driver');
  const m = await newMechanic('9711100052', 'NoShow Mechanic');
  const id = (await sos(driver, 'dispatch-ref-0051')).json.id;
  await app('POST', `/mechanic/requests/${id}/accept`, { token: m.token });
  const view = async () => (await app('GET', `/requests/${id}`, { token: driver })).json;
  assert.equal((await view()).canCancelNoShow, false, 'just accepted');

  const moveAccepted = (minutes) => getDb().prepare("UPDATE request_events SET created_at = ? WHERE request_id = ? AND status = 'mechanic_assigned'")
    .run(new Date(Date.now() - minutes * 60000).toISOString(), id);
  await moveAccepted(30);
  assert.equal((await view()).canCancelNoShow, false, 'not yet 45 minutes');

  // Locked by a manual arrival that was never near (as older versions allowed): the driver is stuck without this.
  await getDb().prepare("UPDATE request_app SET cancel_locked_at = ? WHERE request_id = ?").run(new Date().toISOString(), id);
  await getDb().prepare("UPDATE requests SET status = 'arrived' WHERE id = ?").run(id);
  await moveAccepted(50);
  const stuck = await view();
  assert.deepEqual([stuck.canCancel, stuck.cancelLocked, stuck.canCancelNoShow], [false, true, true]);

  await setLive(m.id, BREAKDOWN, 1); // the mechanic really is at the breakdown: no no-show
  assert.equal((await view()).canCancelNoShow, false);
  assert.equal((await app('POST', `/requests/${id}/cancel`, { token: driver, body: { reason: 'x' } })).status, 409);
  await setLive(m.id, NAGPUR, 1);
  assert.equal((await view()).canCancelNoShow, true);

  const cancelled = await app('POST', `/requests/${id}/cancel`, { token: driver, body: { reason: 'He never showed up' } });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.json.cancelReason, 'mechanic_no_show');
  const notices = (await app('GET', '/mechanic/notices', { token: m.token })).json;
  assert.ok(notices.some((n) => n.kind === 'cancelled'), 'the mechanic gets a typed notification');
  const pushed = await getDb().prepare("SELECT request_id FROM app_notifications WHERE actor_type = 'mechanic' AND kind = 'cancelled' AND actor_id = ?").get(m.accountId);
  assert.equal(pushed.request_id, id, 'carrying the request id so the app can open the job');
  const ev = await getDb().prepare("SELECT note FROM request_events WHERE request_id = ? AND status = 'cancelled'").get(id);
  assert.match(ev.note, /mechanic_no_show/);
});
