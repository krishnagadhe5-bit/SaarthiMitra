// Privacy and abuse limits: request photos need a signed link, account deletion removes breakdown photos, blocking a
// driver settles their requests, phone numbers are shared only while a job is active (and a day after), OTP lockout
// and per-address caps, generic mechanic login answer, headline numbers, India-day ranges.
// A separate file so sign-in rate limits are not shared with other test files (one staff login only).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const uploads = mkdtempSync(join(tmpdir(), 'sm-admin-uploads-'));
process.env.SM_UPLOAD_DIR = uploads;
process.env.SM_FILE_LINK_SECRET = 'privacy-test-secret';
after(() => rmSync(uploads, { recursive: true, force: true }));

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, getDb, login } = ctx;
const { dateRange, eachDay, istDay } = await import('../src/lib/range.js');
const { contactOpen } = await import('../src/lib/mobile.js');

const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PNG = `data:image/png;base64,${PNG_BYTES.toString('base64')}`;
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });
const PUNE = { lat: 18.46, lng: 73.85 };
const BREAKDOWN = { lat: 18.45, lng: 73.86 };

async function newDriver(phone, fullName) {
  const reg = await app('POST', '/auth/register', { body: { fullName, countryCode: '+91', phone, email: `${phone}@example.test`, address: '12 Market Road', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'en' } });
  const v = await app('POST', '/auth/verify-otp', { body: { countryCode: '+91', phone, otp: reg.json.devOtp, purpose: 'REGISTER' } });
  assert.equal(v.status, 200);
  return { token: v.json.accessToken, id: Number(v.json.userId), phone };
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
  const id = (await getDb().prepare('SELECT mechanic_id FROM mechanic_accounts WHERE id = ?').get(Number(reg.json.mechanic.id))).mechanic_id;
  await getDb().prepare("UPDATE mechanics SET verification_status = 'verified', availability = 'online' WHERE id = ?").run(id);
  return { token, id };
}
const sos = (token, clientRequestId) => app('POST', '/requests/breakdown', {
  token, body: { clientRequestId, truckId: null, category: 'OVERHEATING', description: 'Steam from the radiator', location: { ...BREAKDOWN, address: 'NH-48 near Katraj', city: 'Pune', state: 'Maharashtra', source: 'GPS' } },
});
const addPhoto = (token, id) => {
  const form = new FormData();
  form.append('files', new Blob([PNG_BYTES], { type: 'image/png' }), 'p.png');
  return app('POST', `/requests/${id}/media`, { token, form });
};
const onlyOnline = (...ids) => getDb().prepare(`UPDATE mechanics SET availability = 'offline' WHERE id NOT IN (${ids.map(() => '?').join(',')})`).run(...ids);
/** The app loads photos by plain URL (no headers), exactly like this. */
const fetchUrl = async (url) => (await fetch(`${ctx.base}${url.replace(/^\/api/, '')}`)).status;

test('request photos open only with a signed link, which the apps get in the request responses', async () => {
  const driver = await newDriver('9722200001', 'Photo Driver');
  const mech = await newMechanic('9722200002', 'Photo Mechanic');
  await onlyOnline(mech.id);
  const id = (await sos(driver.token, 'privacy-ref-0001')).json.id;
  const withPhoto = await addPhoto(driver.token, id);
  assert.equal(withPhoto.status, 200);
  const url = withPhoto.json.media[0].url;
  assert.match(url, /^\/api\/v1\/media\/[A-Za-z0-9_-]+\?e=\d+&s=/, 'the driver response carries a signed link');
  assert.equal(await fetchUrl(url), 200, 'the link opens the photo');
  const bare = url.split('?')[0];
  assert.equal(await fetchUrl(bare), 403, 'the bare id is not enough');
  assert.equal(await fetchUrl(`${bare}?e=${Math.floor(Date.now() / 1000) + 3600}&s=abc`), 403, 'a made-up signature is refused');
  assert.equal(await fetchUrl(url.replace(/e=\d+/, `e=${Math.floor(Date.now() / 1000) - 10}`)), 403, 'a changed expiry is refused');
  const other = (await getDb().prepare('SELECT id FROM request_media WHERE id <> ? LIMIT 1').get(bare.split('/').pop()))?.id;
  if (other) assert.equal(await fetchUrl(`${bare.replace(bare.split('/').pop(), other)}?${url.split('?')[1]}`), 403, 'a link for one photo does not open another');

  // The in-range mechanic gets signed absolute links in the open request and the job.
  const seen = (await app('GET', `/mechanic/requests/${id}`, { token: mech.token })).json;
  assert.match(seen.photos[0], /^http:\/\/127\.0\.0\.1:\d+\/api\/v1\/media\/[A-Za-z0-9_-]+\?e=\d+&s=/);
  assert.equal((await fetch(seen.photos[0])).status, 200);
  await app('POST', `/requests/${id}/cancel`, { token: driver.token });
});

test('deleting a driver account removes the breakdown photos (rows and files), not the mechanic\'s other files', async () => {
  const d = await newDriver('9722200011', 'Gone Driver');
  const id = (await sos(d.token, 'privacy-ref-0011')).json.id;
  assert.equal((await addPhoto(d.token, id)).status, 200);
  const row = await getDb().prepare("SELECT id, file_path FROM request_media WHERE request_id = ? AND kind = 'request'").get(id);
  assert.ok(existsSync(join(uploads, row.file_path)));
  await getDb().prepare("INSERT INTO request_media (id, request_id, kind, file_path, mime_type, created_at) VALUES ('completion-keep-1', ?, 'completion', ?, 'image/png', ?)")
    .run(id, row.file_path.replace(/[^/\\]+$/, 'completion-keep.png'), new Date().toISOString());
  assert.equal((await app('POST', `/requests/${id}/cancel`, { token: d.token })).status, 200);
  const sent = await app('POST', '/drivers/me/deletion/otp', { token: d.token });
  assert.equal((await app('POST', '/drivers/me/deletion/verify', { token: d.token, body: { otp: sent.json.devOtp } })).status, 200);
  assert.equal((await app('POST', '/drivers/me/deletion/confirm', { token: d.token, body: { confirm: true } })).status, 200);
  assert.equal((await getDb().prepare("SELECT COUNT(*) AS n FROM request_media WHERE request_id = ? AND kind = 'request'").get(id)).n, 0, 'rows gone');
  for (let i = 0; i < 20 && existsSync(join(uploads, row.file_path)); i += 1) await new Promise((r) => setTimeout(r, 50)); // removal runs just after the commit
  assert.equal(existsSync(join(uploads, row.file_path)), false, 'file gone');
  assert.equal((await getDb().prepare("SELECT COUNT(*) AS n FROM request_media WHERE id = 'completion-keep-1'").get()).n, 1, 'the mechanic\'s completion record stays');
});

test('blocking or deactivating a driver closes waiting requests, leaves assigned ones with a note, and shuts the app out', async () => {
  const staff = await login('super_admin');
  const mech = await newMechanic('9722200022', 'Block Mechanic');
  await onlyOnline(mech.id);
  const waiting = await newDriver('9722200021', 'Blocked Driver');
  const waitingId = (await sos(waiting.token, 'privacy-ref-0021')).json.id;
  const assigned = await newDriver('9722200023', 'Assigned Driver');
  const assignedId = (await sos(assigned.token, 'privacy-ref-0023')).json.id;
  assert.equal((await app('POST', `/mechanic/requests/${assignedId}/accept`, { token: mech.token })).status, 200);

  // block the driver with a waiting request
  assert.equal((await call('POST', `/users/${waiting.id}/block`, { cookie: staff, body: { blocked: true, reason: 'abusive requests' } })).status, 200);
  const closed = await getDb().prepare('SELECT status, cancelled_by FROM requests WHERE id = ?').get(waitingId);
  assert.deepEqual([closed.status, closed.cancelled_by], ['cancelled', 'staff']);
  assert.ok(await getDb().prepare("SELECT 1 FROM request_events WHERE request_id = ? AND status = 'cancelled' AND actor_type = 'staff'").get(waitingId), 'an event row records it');
  assert.equal((await sos(waiting.token, 'privacy-ref-0024')).json.error.code, 'ACCOUNT_BLOCKED', 'creation is refused');
  assert.equal((await app('POST', `/requests/${waitingId}/cancel`, { token: waiting.token })).status, 403, 'and so is every other driver call');

  // deactivate the driver with an assigned job: the job continues, mechanic and staff are told
  assert.equal((await call('POST', `/users/${assigned.id}/status`, { cookie: staff, body: { status: 'inactive', reason: 'under review' } })).status, 200);
  assert.equal((await getDb().prepare('SELECT status FROM requests WHERE id = ?').get(assignedId)).status, 'mechanic_assigned');
  assert.ok(await getDb().prepare("SELECT 1 FROM request_events WHERE request_id = ? AND actor_type = 'staff' AND note LIKE '%deactivated%'").get(assignedId));
  const acc = await getDb().prepare('SELECT id FROM mechanic_accounts WHERE mechanic_id = ?').get(mech.id);
  assert.ok(await getDb().prepare("SELECT 1 FROM app_notifications WHERE actor_type = 'mechanic' AND actor_id = ? AND request_id = ?").get(acc.id, assignedId), 'mechanic is notified');
  assert.equal((await sos(assigned.token, 'privacy-ref-0025')).json.error.code, 'ACCOUNT_INACTIVE');
  assert.equal((await addPhoto(assigned.token, assignedId)).json.error.code, 'ACCOUNT_INACTIVE');
});

test('phone numbers are shared while the job is active and for 24 hours after it ends, then hidden', async () => {
  const driver = await newDriver('9722200031', 'Contact Driver');
  const mech = await newMechanic('9722200032', 'Contact Mechanic');
  await onlyOnline(mech.id);
  const id = (await sos(driver.token, 'privacy-ref-0031')).json.id;
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: mech.token })).status, 200);
  const phones = async () => [
    (await app('GET', `/mechanic/requests/${id}`, { token: mech.token })).json.driver.phone,
    (await app('GET', `/requests/${id}`, { token: driver.token })).json.assignment?.provider?.phone,
  ];
  assert.deepEqual(await phones(), ['9722200031', '9722200032'], 'active job: both see the number');

  const ago = (h) => new Date(Date.now() - h * 3600_000).toISOString();
  await getDb().prepare("UPDATE requests SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?").run(ago(2), ago(2), id);
  assert.deepEqual(await phones(), ['9722200031', '9722200032'], 'two hours after completion: still shown');
  await getDb().prepare('UPDATE requests SET completed_at = ?, updated_at = ? WHERE id = ?').run(ago(25), ago(25), id);
  const after = await phones();
  assert.deepEqual(after, ['', ''], 'after 24 hours: hidden');
  const hist = (await app('GET', `/mechanic/requests/${id}`, { token: mech.token })).json;
  assert.equal(hist.driver.name, 'Contact Driver', 'names and job data remain');
  assert.equal((await app('GET', `/requests/${id}`, { token: driver.token })).json.assignment.provider.name.startsWith('Contact Mechanic'), true);
  assert.equal(contactOpen({ status: 'cancelled', cancelled_at: ago(30) }), false);
  assert.equal(contactOpen({ status: 'in_progress' }), true);
});

test('OTP: locked numbers can still enter a code they hold; one address has a daily send cap', async () => {
  const mobile = '9722200041';
  const sent = await app('POST', '/mechanic/otp/send', { body: { mobile } });
  assert.equal(sent.status, 200);
  // Ten wrong tries this hour lock new sends...
  await getDb().prepare('UPDATE app_otps SET fails_in_window = 10, attempts = 0 WHERE phone = ?').run(mobile);
  await getDb().prepare('UPDATE app_otps SET sent_at = ? WHERE phone = ?').run(new Date(Date.now() - 120000).toISOString(), mobile);
  assert.equal((await app('POST', '/mechanic/otp/send', { body: { mobile } })).json.error.code, 'OTP_LOCKED');
  // ...but the real user who already holds the code can verify it.
  assert.equal((await app('POST', '/mechanic/otp/verify', { body: { mobile, code: sent.json.demoCode } })).status, 200);

  const previous = process.env.SM_OTP_SENDS_PER_IP_DAY;
  process.env.SM_OTP_SENDS_PER_IP_DAY = '3';
  try {
    const { otpSendCap } = await import('../src/lib/throttle.js');
    const req = { ip: '203.0.113.9' };
    otpSendCap(req); otpSendCap(req); otpSendCap(req);
    assert.throws(() => otpSendCap(req), (e) => e.code === 'OTP_IP_LIMIT' || e.status === 429);
    otpSendCap({ ip: '203.0.113.10' }); // another address is unaffected
  } finally {
    if (previous === undefined) delete process.env.SM_OTP_SENDS_PER_IP_DAY; else process.env.SM_OTP_SENDS_PER_IP_DAY = previous;
  }
});

test('mechanic login does not say whether a number is registered', async () => {
  const mobile = '9722200051';
  const sent = await app('POST', '/mechanic/otp/send', { body: { mobile } });
  await app('POST', '/mechanic/otp/verify', { body: { mobile, code: sent.json.demoCode } });
  const r = await app('POST', '/mechanic/login', { body: { mobile } });
  assert.equal(r.status, 404);
  assert.equal(r.json.error.message, 'Check the number or register.');
  assert.ok(!/no account/i.test(r.json.error.message));
});

test('headline numbers leave out demo rows and deleted drivers once real data exists; ?demo=1 includes everything', async () => {
  const staff = await login('super_admin');
  const real = await newDriver('9722200061', 'Real Headline Driver');
  await sos(real.token, 'privacy-ref-0061');
  const s = (await call('GET', '/dashboard/summary', { cookie: staff })).json;
  const realUsers = (await getDb().prepare('SELECT COUNT(*) AS n FROM users WHERE is_demo = 0 AND deleted_at IS NULL').get()).n;
  const realReqs = (await getDb().prepare('SELECT COUNT(*) AS n FROM requests WHERE is_demo = 0').get()).n;
  assert.deepEqual([s.stats.totalUsers, s.stats.totalRequests], [realUsers, realReqs]);
  assert.equal(s.includesDemo.users, false);
  const all = (await call('GET', '/dashboard/summary?demo=1', { cookie: staff })).json;
  assert.ok(all.stats.totalUsers > s.stats.totalUsers);
});

test('the console day is the India day', () => {
  const r = dateRange({ from: '2026-03-10', to: '2026-03-11' });
  assert.equal(r.startIso, '2026-03-09T18:30:00.000Z');
  assert.equal(r.endIso, '2026-03-11T18:30:00.000Z');
  assert.deepEqual(eachDay(r), ['2026-03-10', '2026-03-11']);
  assert.equal(istDay('2026-03-10T20:00:00.000Z'), '2026-03-11', '01:30 IST the next morning is the next day');
});
