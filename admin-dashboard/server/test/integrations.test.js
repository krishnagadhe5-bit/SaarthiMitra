// Push notifications (device tokens, what is sent and when), signed links to stored files, and analytics events.
// Firebase itself is replaced by a recorder here: these tests prove what the server would send,
// not that a phone receives it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const uploads = mkdtempSync(join(tmpdir(), 'sm-admin-uploads-'));
process.env.SM_UPLOAD_DIR = uploads;
delete process.env.FIREBASE_SERVICE_ACCOUNT;
after(() => rmSync(uploads, { recursive: true, force: true }));

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, login, getDb } = ctx;
const { setPushSender, pushConfigured, initPush } = await import('../src/lib/push.js');
const { storage } = await import('../src/lib/storage.js');
const { setAnalyticsSender, initAnalytics, analyticsConfigured } = await import('../src/lib/analytics.js');

const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PNG = `data:image/png;base64,${PNG_BYTES.toString('base64')}`;
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });
const tokenOf = (name) => `fcm_${name}_${'x'.repeat(40)}`;
/** Notifications are pushed after the response; give them a moment. */
const settle = () => new Promise((r) => setTimeout(r, 150));

/** Stands in for Firebase: records every message and answers per token. */
const sent = [];
const answers = new Map(); // token -> { ok, dead, error }
const recorder = async (tokens, message) => {
  sent.push({ tokens, ...message });
  return tokens.map((t) => answers.get(t) ?? { ok: true, dead: false });
};
const to = (token) => sent.filter((m) => m.tokens.includes(token));

async function newDriver(phone) {
  const reg = await app('POST', '/auth/register', { body: { fullName: 'Push Driver', countryCode: '+91', phone, address: '12 Market Road', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'en' } });
  const v = await app('POST', '/auth/verify-otp', { body: { countryCode: '+91', phone, otp: reg.json.devOtp, purpose: 'REGISTER' } });
  assert.equal(v.status, 200);
  return { token: v.json.accessToken, id: Number(v.json.userId) };
}

async function approvedMechanic(mobile, fullName, location = { lat: 18.46, lng: 73.85 }) {
  const otp = await app('POST', '/mechanic/otp/send', { body: { mobile } });
  await app('POST', '/mechanic/otp/verify', { body: { mobile, code: otp.json.demoCode } });
  const reg = await app('POST', '/mechanic/register', { body: { personal: { fullName, photo: PNG, mobile, email: '', language: 'Marathi', experienceYears: '8', bio: '' } } });
  assert.equal(reg.status, 201);
  const token = reg.json.token;
  const patch = {
    garage: { type: 'own', name: `${fullName} Garage`, address: 'Katraj Bypass, NH-48', city: 'Pune', district: 'Pune', state: 'Maharashtra', pin: '411046', location, photos: [PNG], phone: mobile, staffCount: '2' },
    skills: { selected: ['engine'], experience: {}, vehicleTypes: ['Heavy truck'], tools: '', roadside: true, hasServiceVehicle: false },
    availability: { days: ['Mon'], from: '08:00', to: '20:00', emergency247: true, serviceAreas: 'Pune, NH-48', maxDistanceKm: 30, available: true },
    documents: { idType: 'Aadhaar', idProof: { name: 'aadhaar.png', data: PNG }, certificates: [] },
  };
  assert.equal((await app('PATCH', '/mechanic/me', { token, body: { patch, completedStep: 5 } })).status, 200);
  assert.equal((await app('POST', '/mechanic/submit', { token })).status, 200);
  const accountId = Number(reg.json.mechanic.id);
  const mechanicId = (await getDb().prepare('SELECT mechanic_id FROM mechanic_accounts WHERE id = ?').get(accountId)).mechanic_id;
  assert.equal((await call('POST', `/mechanics/${mechanicId}/verification`, { cookie: await login('mechanic_manager'), body: { action: 'approve' } })).status, 200);
  assert.equal((await app('POST', '/mechanic/availability', { token, body: { available: true } })).status, 200);
  return { token, accountId, mechanicId };
}

const sos = (token, clientRequestId, location = { lat: 18.45, lng: 73.86 }) => app('POST', '/requests/breakdown', {
  token, body: { clientRequestId, truckId: null, category: 'ENGINE', description: 'Engine stopped', location: { ...location, address: 'NH-48 near Katraj', city: 'Pune', state: 'Maharashtra', source: 'GPS' } },
});

test('device tokens: validated, owned by the last sign-in on that phone, removed on request', async () => {
  assert.equal(await initPush(), 'off (FIREBASE_SERVICE_ACCOUNT is not set)');
  assert.equal(pushConfigured(), false);
  const a = await newDriver('9822200001');
  const b = await newDriver('9822200002');
  const t = tokenOf('shared');

  assert.equal((await app('POST', '/push/register', { body: { token: t, platform: 'android' } })).status, 401, 'signed-in apps only');
  assert.equal((await app('POST', '/push/register', { token: a.token, body: { token: 'short', platform: 'android' } })).status, 400);
  assert.equal((await app('POST', '/push/register', { token: a.token, body: { token: t, platform: 'windows' } })).status, 400);

  const first = await app('POST', '/push/register', { token: a.token, body: { token: t, platform: 'android' } });
  assert.deepEqual(first.json, { ok: true, pushEnabled: false }, 'the token is kept, and the app is told that the server cannot send yet');
  assert.equal((await app('POST', '/push/register', { token: a.token, body: { token: t, platform: 'android' } })).status, 200, 'sending the same token again is fine');
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM app_devices WHERE token = ?').get(t)).n, 1, 'one row per phone');

  await app('POST', '/push/register', { token: b.token, body: { token: t, platform: 'android' } });
  assert.equal((await getDb().prepare('SELECT actor_id FROM app_devices WHERE token = ?').get(t)).actor_id, b.id, 'the phone now belongs to the driver who signed in last');

  assert.equal((await app('POST', '/push/unregister', { token: a.token, body: { token: t } })).status, 200);
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM app_devices WHERE token = ?').get(t)).n, 1, 'another account cannot remove it');
  await app('POST', '/push/unregister', { token: b.token, body: { token: t } });
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM app_devices WHERE token = ?').get(t)).n, 0);

  for (let i = 0; i < 7; i++) await app('POST', '/push/register', { token: a.token, body: { token: tokenOf(`many${i}`), platform: 'android' } });
  assert.equal((await getDb().prepare("SELECT COUNT(*) AS n FROM app_devices WHERE actor_type = 'driver' AND actor_id = ?").get(a.id)).n, 5, 'only the newest phones are kept');
});

test('without Firebase nothing is sent, and in-app notifications still work', async () => {
  const d = await newDriver('9822200003');
  await app('POST', '/push/register', { token: d.token, body: { token: tokenOf('nofirebase'), platform: 'android' } });
  assert.equal((await sos(d.token, 'push-off-0001')).status, 200);
  await settle();
  assert.equal(sent.length, 0);
  assert.equal((await app('GET', '/notifications', { token: d.token })).json.items[0].title, 'SOS received');
  const id = (await app('GET', '/requests/active', { token: d.token })).json.active[0].id;
  assert.equal((await app('POST', `/requests/${id}/cancel`, { token: d.token, body: {} })).status, 200);
});

test('request life cycle: each event is pushed once, to the right phones', async () => {
  setPushSender(recorder);
  assert.equal(pushConfigured(), true);
  const driver = await newDriver('9822200004');
  const near = await approvedMechanic('9833300001', 'Near Mechanic');
  const far = await approvedMechanic('9833300002', 'Far Mechanic', { lat: 28.61, lng: 77.2 }); // Delhi
  const offline = await approvedMechanic('9833300003', 'Offline Mechanic');
  await app('POST', '/mechanic/availability', { token: offline.token, body: { available: false } });
  const T = { driver: tokenOf('driver'), near: tokenOf('near'), far: tokenOf('far'), offline: tokenOf('offline') };
  assert.deepEqual((await app('POST', '/push/register', { token: driver.token, body: { token: T.driver, platform: 'android' } })).json, { ok: true, pushEnabled: true });
  for (const [who, m] of [['near', near], ['far', far], ['offline', offline]]) {
    assert.equal((await app('POST', '/mechanic/push/register', { token: m.token, body: { token: T[who], platform: 'android' } })).status, 200);
  }
  sent.length = 0;

  const raised = await sos(driver.token, 'push-life-0001');
  assert.equal(raised.status, 200);
  const id = raised.json.id;
  await settle();
  assert.deepEqual(to(T.driver).map((m) => m.title), ['SOS received']);
  const alert = to(T.near);
  assert.equal(alert.length, 1, 'the mechanic in range is told about the new request');
  assert.deepEqual([alert[0].title, alert[0].channel, alert[0].data.type, alert[0].data.requestId], ['New breakdown request', 'sos', 'sos', id]);
  assert.match(alert[0].body, /Engine Problem in Pune/);
  assert.equal(to(T.far).length, 0, 'a mechanic outside their service distance is not disturbed');
  assert.equal(to(T.offline).length, 0, 'nor one who is not Available');

  // The same request sent again by the app (a retry) must not notify anyone twice.
  assert.equal((await sos(driver.token, 'push-life-0001')).json.id, id);
  await settle();
  assert.equal(to(T.driver).length, 1);
  assert.equal(to(T.near).length, 1);

  sent.length = 0;
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: near.token })).status, 200);
  await settle();
  assert.deepEqual(to(T.driver).map((m) => m.title), ['Mechanic on your request']);
  assert.deepEqual(to(T.driver)[0].data, { type: 'REQUEST', requestId: id, role: 'driver' });
  assert.equal(to(T.near).length, 1, 'the mechanic gets the confirmation');

  // A refused action changes nothing, so it must not notify anyone either.
  sent.length = 0;
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: far.token })).status, 409);
  await settle();
  assert.equal(sent.length, 0);

  assert.equal((await app('POST', `/mechanic/jobs/${id}/trip`, { token: near.token, body: { to: 'travelling', by: 'manual' } })).status, 200);
  assert.equal((await app('POST', `/mechanic/jobs/${id}/trip`, { token: near.token, body: { to: 'arrived', by: 'manual', lat: 18.4501, lng: 73.8601 } })).status, 200);
  await settle();
  assert.deepEqual(to(T.driver).map((m) => m.title), ['Mechanic on the way', 'Mechanic is nearby', 'Mechanic arrived']); // the arrival reports a position within 1 km

  sent.length = 0;
  const done = await app('POST', `/mechanic/jobs/${id}/complete`, { token: near.token, body: { issues: ['Engine repair'], items: [], labour: 500, partsUsed: '', photos: [] } });
  assert.equal(done.status, 200);
  await settle();
  assert.deepEqual(to(T.driver).map((m) => m.title), ['Service completed']);

  // Switched off in the app's settings: nothing is pushed, the in-app list still fills.
  assert.equal((await app('GET', '/auth/config')).json.pushNotifications, true);
  assert.equal((await app('PUT', '/drivers/me', { token: driver.token, body: { notificationPrefs: { service: false } } })).status, 200);
  sent.length = 0;
  const quiet = await sos(driver.token, 'push-life-quiet');
  await settle();
  assert.equal(to(T.driver).length, 0, 'the driver turned Service updates off');
  assert.equal((await app('GET', '/notifications', { token: driver.token })).json.items[0].title, 'SOS received');
  assert.equal((await app('POST', `/requests/${quiet.json.id}/cancel`, { token: driver.token, body: {} })).status, 200);
  assert.equal((await app('PUT', '/drivers/me', { token: driver.token, body: { notificationPrefs: { service: true } } })).status, 200);
  const settings = { notifyPush: false, notifySms: true, notifyEmail: false, notifySound: true };
  assert.equal((await app('PATCH', '/mechanic/me', { token: near.token, body: { patch: { settings } } })).status, 200);
  sent.length = 0;
  const unheard = await sos(driver.token, 'push-life-unheard');
  await settle();
  assert.equal(to(T.near).length, 0, 'the mechanic turned App notifications off');
  assert.equal((await app('POST', `/requests/${unheard.json.id}/cancel`, { token: driver.token, body: {} })).status, 200);
  assert.equal((await app('PATCH', '/mechanic/me', { token: near.token, body: { patch: { settings: { ...settings, notifyPush: true } } } })).status, 200);

  // The driver cancels a request a mechanic has taken: that mechanic is told.
  const second = await sos(driver.token, 'push-life-0002');
  assert.equal(second.status, 200);
  assert.equal((await app('POST', `/mechanic/requests/${second.json.id}/accept`, { token: near.token })).status, 200);
  await settle();
  sent.length = 0;
  assert.equal((await app('POST', `/requests/${second.json.id}/cancel`, { token: driver.token, body: { reason: 'Fixed it myself' } })).status, 200);
  await settle();
  assert.equal(to(T.near).length, 1);
  assert.match(to(T.near)[0].body, /driver cancelled request/);

  // Staff assign a request: both sides are told.
  const third = await sos(driver.token, 'push-life-0003');
  await settle();
  sent.length = 0;
  const assigned = await call('POST', `/requests/${third.json.id}/assign`, { cookie: await login('operations_manager'), body: { mechanicId: near.mechanicId, reason: 'Nearest free mechanic' } });
  assert.equal(assigned.status, 200);
  await settle();
  assert.deepEqual(to(T.driver).map((m) => m.title), ['Mechanic assigned']);
  assert.match(to(T.near)[0].body, /assigned request/);
});

test('dead tokens are deleted, signed-out phones are skipped, and a Firebase failure never breaks the request', async () => {
  setPushSender(recorder);
  const d = await newDriver('9822200005');
  const dead = tokenOf('dead');
  const live = tokenOf('live');
  await app('POST', '/push/register', { token: d.token, body: { token: dead, platform: 'android' } });
  await app('POST', '/push/register', { token: d.token, body: { token: live, platform: 'android' } });
  answers.set(dead, { ok: false, dead: true, error: 'messaging/registration-token-not-registered' });
  sent.length = 0;
  const r = await sos(d.token, 'push-dead-0001', { lat: 12.97, lng: 77.59 });
  assert.equal(r.status, 200);
  await settle();
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM app_devices WHERE token = ?').get(dead)).n, 0, 'Firebase said the token is gone, so it is removed');
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM app_devices WHERE token = ?').get(live)).n, 1);

  setPushSender(async () => { throw new Error('Firebase is unreachable'); });
  assert.equal((await app('POST', `/requests/${r.json.id}/cancel`, { token: d.token, body: {} })).status, 200);
  const again = await sos(d.token, 'push-dead-0002', { lat: 12.97, lng: 77.59 });
  assert.equal(again.status, 200, 'the request is saved even though the push could not be sent');
  await settle();

  setPushSender(recorder);
  sent.length = 0;
  await getDb().prepare("DELETE FROM app_sessions WHERE actor_type = 'driver' AND actor_id = ?").run(d.id);
  const staff = await login('operations_manager');
  assert.equal((await call('POST', `/requests/${again.json.id}/cancel`, { cookie: staff, body: { reason: 'Duplicate request raised by the driver' } })).status, 200);
  await settle();
  assert.equal(to(live).length, 0, 'a phone that is no longer signed in gets nothing');
  assert.equal((await getDb().prepare("SELECT COUNT(*) AS n FROM app_notifications WHERE actor_type = 'driver' AND actor_id = ? AND title = 'Request cancelled'").get(d.id)).n, 1, 'the in-app notification is still kept');
});

test('staff announcements: delivered by push, shown in the app, and each recipient marked sent or failed', async () => {
  setPushSender(recorder);
  const withPhone = await newDriver('9822200006');
  const noPhone = await newDriver('9822200007');
  const t = tokenOf('announce');
  await app('POST', '/push/register', { token: withPhone.token, body: { token: t, platform: 'android' } });
  sent.length = 0;
  const admin = await login('super_admin');
  const out = await call('POST', '/notifications', { cookie: admin, body: { kind: 'general', title: 'Service update', body: 'SaarthiMitra is now available on NH-48.', audience: { type: 'specific_users', userIds: [withPhone.id, noPhone.id] } } });
  assert.equal(out.status, 201);
  assert.equal(out.json.delivery, 'queued');
  await settle();
  assert.deepEqual(to(t).map((m) => [m.title, m.body, m.data.type]), [['Service update', 'SaarthiMitra is now available on NH-48.', 'announcement']]);
  const status = async (id) => (await getDb().prepare("SELECT status FROM notification_recipients WHERE notification_id = ? AND recipient_type = 'user' AND recipient_id = ?").get(out.json.id, id)).status;
  assert.equal(await status(withPhone.id), 'sent');
  assert.equal(await status(noPhone.id), 'failed', 'no phone registered: not claimed as sent');
  assert.equal((await app('GET', '/notifications', { token: noPhone.token })).json.items[0].title, 'Service update', 'it still shows inside the app');

  setPushSender(null);
  const off = await call('POST', '/notifications', { cookie: admin, body: { kind: 'general', title: 'Second update', body: 'This one waits for a provider.', audience: { type: 'specific_users', userIds: [withPhone.id] } } });
  assert.equal(off.json.delivery, 'in_app', 'without push it still goes into the app');
  assert.equal((await getDb().prepare('SELECT status FROM notification_recipients WHERE notification_id = ?').get(off.json.id)).status, 'sent');
  assert.equal((await app('GET', '/notifications', { token: withPhone.token })).json.items[0].title, 'Second update');
  assert.equal((await call('GET', '/meta', { cookie: admin })).json.integrations.pushProvider, false);
});

test('stored files: a signed link when the store offers one, the bytes otherwise', async () => {
  const d = await newDriver('9822200008');
  const form = new FormData();
  form.append('file', new Blob([PNG_BYTES], { type: 'image/png' }), 'licence.png');
  form.append('docType', 'LICENCE_FRONT');
  const doc = await app('POST', '/drivers/documents', { token: d.token, form });
  assert.equal(doc.status, 200);
  const url = `${ctx.base}${doc.json.documents[0].url.replace('/api', '')}`;
  const open = (token) => fetch(url, { headers: { authorization: `Bearer ${token}` }, redirect: 'manual' });

  const plain = await open(d.token);
  assert.equal(plain.status, 200, 'local folder: the server sends the file itself');
  assert.equal(plain.headers.get('content-type'), 'image/png');

  const asked = [];
  storage.signedUrl = async (path) => { asked.push(path); return 'https://files.example.test/object/sign/uploads/x.png?token=abc'; };
  try {
    const signed = await open(d.token);
    assert.equal(signed.status, 302);
    assert.equal(signed.headers.get('location'), 'https://files.example.test/object/sign/uploads/x.png?token=abc');
    assert.equal(signed.headers.get('cache-control'), 'private, no-store', 'the link must not be reused from a cache after it has expired');
    assert.equal(asked.length, 1);
    const other = await newDriver('9822200009');
    assert.equal((await open(other.token)).status, 404, 'permission is checked before any link is made');
    assert.equal(asked.length, 1);
    assert.equal((await fetch(url, { redirect: 'manual' })).status, 401);

    storage.signedUrl = async () => null;
    assert.equal((await open(d.token)).status, 404, 'a file missing from storage is a clear 404');
    storage.signedUrl = async () => { throw new Error('Could not sign the file link: storage is down'); };
    assert.equal((await open(d.token)).status, 200, 'if signing fails the file is still served through the server');
  } finally {
    delete storage.signedUrl;
  }
});

test('analytics: off without settings; events carry no personal data and only saved actions are recorded', async () => {
  delete process.env.GA_MEASUREMENT_ID;
  delete process.env.GA_API_SECRET;
  assert.match(initAnalytics(), /^off/);
  assert.equal(analyticsConfigured(), false);
  process.env.GA_MEASUREMENT_ID = 'G-TEST123456';
  assert.match(initAnalytics(), /^off \(the Google Analytics settings are not valid\)/, 'the id alone is not enough');
  delete process.env.GA_MEASUREMENT_ID;

  const events = [];
  setAnalyticsSender(async (payload) => { events.push(payload); });
  setPushSender(null);
  const d = await newDriver('9822200010');
  const mech = await approvedMechanic('9833300010', 'Analytics Mechanic');
  const r = await sos(d.token, 'analytics-0001');
  assert.equal((await sos(d.token, 'analytics-0001')).json.id, r.json.id, 'a retried request');
  assert.equal((await sos(d.token, 'analytics-0002')).status, 409, 'refused: one open SOS at a time');
  assert.equal((await app('POST', `/mechanic/requests/${r.json.id}/accept`, { token: mech.token })).status, 200);
  await settle();
  const staffLogins = () => events.filter((e) => e.events[0].name === 'login' && e.events[0].params.app === 'admin_console').length;
  const before = staffLogins(); // the manager who approved the mechanic above
  await call('POST', '/auth/login', { body: { email: 'super.admin@saarthimitra.demo', password: 'wrong-password' } });
  await login('super_admin');
  await settle();

  const names = events.map((e) => e.events[0].name);
  const count = (n) => names.filter((x) => x === n).length;
  assert.equal(count('service_request_created'), 1, 'not for the retry, not for the refused request');
  assert.equal(count('service_request_accepted'), 1);
  assert.deepEqual([count('sign_up'), count('mechanic_registration_submitted')], [2, 1]);
  const created = events.find((e) => e.events[0].name === 'service_request_created');
  assert.deepEqual(created.events[0].params, { app: 'driver_app', engagement_time_msec: 1, request_type: 'BREAKDOWN', category: 'ENGINE', priority: 'high' });
  assert.match(created.client_id, /^[0-9a-f]{32}$/);
  assert.equal(staffLogins(), before + 1, 'a failed sign-in is not a login');
  const everything = JSON.stringify(events);
  for (const secret of ['9822200010', '9833300010', 'Push Driver', 'Analytics Mechanic', 'NH-48', '18.45', 'Engine stopped', 'saarthimitra.demo']) {
    assert.equal(everything.includes(secret), false, `"${secret}" must never reach analytics`);
  }

  setAnalyticsSender(async () => { throw new Error('Google Analytics is unreachable'); });
  assert.equal((await app('POST', `/mechanic/jobs/${r.json.id}/trip`, { token: mech.token, body: { to: 'arrived', by: 'manual', lat: 18.4501, lng: 73.8601 } })).status, 200);
  const done = await app('POST', `/mechanic/jobs/${r.json.id}/complete`, { token: mech.token, body: { issues: ['Engine repair'], items: [], labour: 500, partsUsed: '', photos: [] } });
  assert.equal(done.status, 200, 'the job is saved even when analytics cannot be reached');
  await settle();
  setAnalyticsSender(null);
});
