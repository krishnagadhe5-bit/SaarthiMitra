// Mobile app API (/api/v1): the driver app and the mechanic app, end to end, and what staff see.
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
const { call, login, getDb } = ctx;

const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PNG = `data:image/png;base64,${PNG_BYTES.toString('base64')}`;
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });
const photoForm = (fields = {}, field = 'file') => {
  const form = new FormData();
  form.append(field, new Blob([PNG_BYTES], { type: 'image/png' }), 'photo.png');
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return form;
};

async function newDriver(phone, fullName = 'Test Driver') {
  const reg = await app('POST', '/auth/register', { body: { fullName, countryCode: '+91', phone, address: '12 Market Road', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'mr' } });
  assert.equal(reg.status, 200);
  assert.match(reg.json.devOtp, /^\d{6}$/, 'no SMS provider: the code comes back to be shown with a notice');
  const v = await app('POST', '/auth/verify-otp', { body: { countryCode: '+91', phone, otp: reg.json.devOtp, purpose: 'REGISTER' } });
  assert.equal(v.status, 200);
  return v.json;
}

const personal = (mobile, fullName) => ({ fullName, photo: PNG, mobile, email: '', language: 'Marathi', experienceYears: '8', bio: '' });
async function mechanicOtp(mobile) {
  const sent = await app('POST', '/mechanic/otp/send', { body: { mobile } });
  assert.equal(sent.status, 200);
  assert.equal((await app('POST', '/mechanic/otp/verify', { body: { mobile, code: sent.json.demoCode } })).status, 200);
}
async function newMechanic(mobile, fullName, location = { lat: 18.46, lng: 73.85 }) {
  await mechanicOtp(mobile);
  const reg = await app('POST', '/mechanic/register', { body: { personal: personal(mobile, fullName) } });
  assert.equal(reg.status, 201);
  const token = reg.json.token;
  const patch = {
    garage: { type: 'own', name: `${fullName} Garage`, address: 'Katraj Bypass, NH-48', city: 'Pune', district: 'Pune', state: 'Maharashtra', pin: '411046', location, photos: [PNG], phone: mobile, staffCount: '2' },
    skills: { selected: ['engine', 'brake'], experience: {}, vehicleTypes: ['Heavy truck'], tools: '', roadside: true, hasServiceVehicle: false },
    availability: { days: ['Mon', 'Tue'], from: '08:00', to: '20:00', emergency247: false, serviceAreas: 'Pune, NH-48', maxDistanceKm: 30, available: true },
    documents: { idType: 'Aadhaar', idProof: { name: 'aadhaar.png', data: PNG }, certificates: [] },
  };
  return { token, patch, accountId: reg.json.mechanic.id };
}
async function submitAndApprove(mech) {
  assert.equal((await app('PATCH', '/mechanic/me', { token: mech.token, body: { patch: mech.patch, completedStep: 5 } })).status, 200);
  const sub = await app('POST', '/mechanic/submit', { token: mech.token });
  assert.equal(sub.status, 200);
  assert.equal(sub.json.status, 'verification_pending');
  const row = await getDb().prepare('SELECT mechanic_id FROM mechanic_accounts WHERE id = ?').get(Number(mech.accountId));
  const ok = await call('POST', `/mechanics/${row.mechanic_id}/verification`, { cookie: await login('mechanic_manager'), body: { action: 'approve' } });
  assert.equal(ok.status, 200);
  assert.equal((await app('POST', '/mechanic/availability', { token: mech.token, body: { available: true } })).status, 200);
  return row.mechanic_id;
}
const sos = (token, clientRequestId, over = {}) => app('POST', '/requests/breakdown', {
  token, body: { clientRequestId, truckId: null, category: 'OVERHEATING', description: 'Steam from the radiator', location: { lat: 18.45, lng: 73.86, address: 'NH-48 near Katraj', city: 'Pune', state: 'Maharashtra', source: 'GPS' }, ...over },
});

test('driver: register with OTP, profile, tokens, trucks and private uploads', async () => {
  assert.equal((await app('GET', '/auth/config')).json.requestsEnabled, true);
  assert.equal((await app('POST', '/auth/send-otp', { body: { countryCode: '+91', phone: '9811100001', purpose: 'LOGIN' } })).status, 404);

  const reg = await app('POST', '/auth/register', { body: { fullName: 'Ramesh Pawar', phone: '9811100001', address: '12 Market Road', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'hi' } });
  const wrong = await app('POST', '/auth/verify-otp', { body: { phone: '9811100001', otp: reg.json.devOtp === '000000' ? '111111' : '000000', purpose: 'REGISTER' } });
  assert.equal(wrong.status, 400);
  assert.equal((await getDb().prepare("SELECT attempts FROM app_otps WHERE phone = '9811100001'").get()).attempts, 1, 'wrong attempts are counted');
  const v = await app('POST', '/auth/verify-otp', { body: { phone: '9811100001', otp: reg.json.devOtp, purpose: 'REGISTER' } });
  assert.equal(v.json.isNewUser, true);
  const token = v.json.accessToken;

  const me = (await app('GET', '/drivers/me', { token })).json;
  assert.deepEqual([me.fullName, me.phone, me.city, me.preferredLanguage, me.kyc.status], ['Ramesh Pawar', '9811100001', 'Pune', 'hi', 'NOT_SUBMITTED']);
  const row = await getDb().prepare('SELECT name, phone, is_demo FROM users WHERE id = ?').get(Number(me.id));
  assert.deepEqual({ ...row }, { name: 'Ramesh Pawar', phone: '+91 98111 00001', is_demo: 0 }, 'the driver is a real customer in the console');
  assert.equal((await app('GET', '/drivers/me')).status, 401);
  assert.equal((await call('GET', '/users', { csrf: false, token })).status, 401, 'app tokens never open staff routes');

  const refreshed = await app('POST', '/auth/refresh', { body: { refreshToken: v.json.refreshToken } });
  assert.equal(refreshed.status, 200);
  assert.equal((await app('GET', '/drivers/me', { token })).status, 401, 'the old access token stops working after a refresh');
  const t2 = refreshed.json.accessToken;

  const truck = await app('POST', '/trucks', { token: t2, body: { registrationNumber: 'mh 12 ab 1234', manufacturer: 'Tata', model: 'Prima 4025' } });
  assert.equal(truck.json.registrationNumber, 'MH12AB1234');
  assert.equal(truck.json.isPrimary, true);
  assert.equal((await app('POST', '/trucks', { token: t2, body: { registrationNumber: 'MH12AB1234' } })).status, 409);
  assert.equal((await getDb().prepare('SELECT vehicle_number FROM users WHERE id = ?').get(Number(me.id))).vehicle_number, 'MH12AB1234');

  const doc = await app('POST', '/drivers/documents', { token: t2, form: photoForm({ docType: 'LICENCE_FRONT' }) });
  assert.equal(doc.status, 200);
  const url = doc.json.documents[0].url;
  assert.match(url, /^\/api\/v1\/files\//);
  const other = await newDriver('9811100002');
  assert.equal((await call('GET', url.replace('/api', ''), { csrf: false, token: t2 })).status, 200);
  assert.equal((await call('GET', url.replace('/api', ''), { csrf: false, token: other.accessToken })).status, 404, 'only the owner can open an uploaded document');
  const bad = new FormData();
  bad.append('file', new Blob([Buffer.from('not an image')], { type: 'image/png' }), 'x.png');
  assert.equal((await app('POST', '/drivers/photo', { token: t2, form: bad })).status, 400);
});

test('mechanic: OTP, onboarding, staff verification, availability', async () => {
  assert.equal((await app('POST', '/mechanic/register', { body: { personal: personal('9822200001', 'No Otp') } })).status, 400, 'registration needs a verified mobile');
  const mech = await newMechanic('9822200001', 'Suresh Jadhav');
  assert.equal((await app('GET', '/mechanic/me', { token: mech.token })).json.status, 'profile_incomplete');
  assert.equal((await app('POST', '/mechanic/submit', { token: mech.token })).status, 400, 'incomplete registrations cannot be submitted');
  assert.deepEqual((await app('GET', '/mechanic/requests', { token: mech.token })).json, { state: 'blocked', reason: 'not_approved', requests: [] });
  assert.equal((await getDb().prepare("SELECT COUNT(*) AS n FROM mechanics WHERE phone = '+91 98222 00001'").get()).n, 0, 'staff see a mechanic only after submission');

  await app('PATCH', '/mechanic/me', { token: mech.token, body: { patch: mech.patch, completedStep: 5 } });
  const sub = await app('POST', '/mechanic/submit', { token: mech.token });
  assert.equal(sub.json.status, 'verification_pending');
  assert.equal((await app('POST', '/mechanic/availability', { token: mech.token, body: { available: true } })).status, 403);

  const m = await getDb().prepare("SELECT * FROM mechanics WHERE phone = '+91 98222 00001'").get();
  assert.deepEqual([m.name, m.business_name, m.city, m.verification_status, m.service_radius_km, m.is_demo], ['Suresh Jadhav', 'Suresh Jadhav Garage', 'Pune', 'pending', 30, 0]);
  const cookie = await login('mechanic_manager');
  const detail = (await call('GET', `/mechanics/${m.id}`, { cookie })).json;
  assert.deepEqual(detail.documents.map((d) => d.doc_type).sort(), ['id_proof', 'workshop_photo']);
  const idDoc = detail.documents.find((d) => d.doc_type === 'id_proof');
  assert.equal((await call('GET', `/mechanics/${m.id}/documents/${idDoc.id}/file`, { cookie })).status, 200, 'staff can open the uploaded ID');

  assert.equal((await call('POST', `/mechanics/${m.id}/verification`, { cookie, body: { action: 'reject', reason: 'The ID photo is not readable.' } })).status, 200);
  const rejected = (await app('GET', '/mechanic/me', { token: mech.token })).json;
  assert.deepEqual([rejected.status, rejected.statusNote], ['rejected', 'The ID photo is not readable.']);
  assert.equal((await app('POST', '/mechanic/submit', { token: mech.token })).json.status, 'verification_pending', 'a rejected mechanic can submit again');
  assert.equal((await call('POST', `/mechanics/${m.id}/verification`, { cookie, body: { action: 'approve' } })).status, 200);
  assert.equal((await app('GET', '/mechanic/me', { token: mech.token })).json.status, 'approved');
  assert.ok((await app('GET', '/mechanic/notices', { token: mech.token })).json.some((n) => /approved/.test(n.text)));

  const on = await app('POST', '/mechanic/availability', { token: mech.token, body: { available: true, lat: 18.46, lng: 73.85 } });
  assert.equal(on.json.availability.available, true);
  assert.equal((await getDb().prepare('SELECT availability FROM mechanics WHERE id = ?').get(m.id)).availability, 'online');

  // Logging in again needs a fresh OTP.
  assert.equal((await app('POST', '/mechanic/login', { body: { mobile: '9822200001' } })).status, 400);
  await mechanicOtp('9822200001');
  assert.equal((await app('POST', '/mechanic/login', { body: { mobile: '9822200001' } })).status, 200);
});

test('mechanic position: shared only while Available, and no longer shown as live after going offline', async () => {
  const mech = await newMechanic('9844400001', 'Position Mechanic');
  const pos = { lat: 18.47, lng: 73.86 };
  assert.equal((await app('POST', '/mechanic/position', { body: pos })).status, 401);
  assert.equal((await app('POST', '/mechanic/position', { token: mech.token, body: pos })).status, 403, 'not approved yet');
  const id = await submitAndApprove(mech);
  assert.equal((await app('POST', '/mechanic/position', { token: mech.token, body: { lat: 200, lng: 0 } })).status, 400);
  assert.equal((await app('POST', '/mechanic/position', { token: mech.token, body: pos })).status, 200);
  const row = () => getDb().prepare('SELECT location_sharing, live_lat, live_lng FROM mechanics WHERE id = ?').get(id);
  assert.deepEqual({ ...(await row()) }, { location_sharing: 1, live_lat: 18.47, live_lng: 73.86 });

  assert.equal((await app('POST', '/mechanic/availability', { token: mech.token, body: { available: false } })).status, 200);
  assert.equal((await row()).location_sharing, 0, 'going offline ends location sharing');
  assert.equal((await app('POST', '/mechanic/position', { token: mech.token, body: pos })).status, 409, 'an offline mechanic is not tracked');
  assert.equal((await row()).location_sharing, 0);
  const tracking = await call('GET', '/tracking', { cookie: await login('operations_manager') });
  assert.equal(tracking.json.mechanics.find((m) => m.id === id)?.position ?? null, null, 'staff no longer see a live position');
});

test('SOS: raised once, offered in range without contact details, accepted by one mechanic, tracked to arrival', async () => {
  const driver = await newDriver('9833300001', 'Lifecycle Driver');
  const token = driver.accessToken;
  const truck = (await app('POST', '/trucks', { token, body: { registrationNumber: 'MH14CD5678', manufacturer: 'Ashok Leyland', model: '3718' } })).json;
  const a = await newMechanic('9833300002', 'Near Mechanic');
  const b = await newMechanic('9833300003', 'Second Mechanic');
  const far = await newMechanic('9833300004', 'Far Mechanic', { lat: 21.15, lng: 79.09 });
  const aId = await submitAndApprove(a);
  await submitAndApprove(b);
  await submitAndApprove(far);

  assert.equal((await sos(token, 'short')).status, 400);
  const created = await sos(token, 'client-ref-0001', { truckId: truck.id });
  assert.equal(created.status, 200);
  const id = created.json.id;
  assert.match(id, /^SM-R-\d{6}$/);
  assert.deepEqual([created.json.status, created.json.type, created.json.truck.registrationNumber, created.json.canCancel], ['SEARCHING_FOR_MECHANIC', 'BREAKDOWN', 'MH14CD5678', true]);
  assert.equal((await sos(token, 'client-ref-0001')).json.id, id, 'a retried request is not created twice');
  assert.equal((await sos(token, 'client-ref-0002')).status, 409, 'one active SOS per driver');
  assert.equal((await app('POST', `/requests/${id}/media`, { token, form: photoForm({ descriptions: '["radiator"]' }, 'files') })).json.media.length, 1);

  const feed = (await app('GET', '/mechanic/requests', { token: a.token })).json;
  const offer = feed.requests.find((r) => r.id === id);
  assert.ok(offer, 'offered to approved, available mechanics in range');
  assert.deepEqual([offer.driver.name, offer.driver.phone, offer.breakdownType, offer.status, offer.photos.length], ['Lifecycle Driver', '', 'Vehicle Overheating', 'open', 1]);
  assert.ok(offer.distanceKm > 0 && offer.distanceKm < 5);
  assert.equal((await fetch(offer.photos[0])).status, 200, 'the mechanic can load the breakdown photo');
  const ops = await login('operations_manager');
  const staffView = (await call('GET', `/requests/${id}`, { cookie: ops })).json;
  assert.deepEqual(staffView.photos.map((p) => [p.kind, p.description]), [['request', 'radiator']]);
  assert.equal((await call('GET', `/requests/${id}/photos/${staffView.photos[0].id}`, { cookie: ops })).status, 200, 'staff can open the photo');
  assert.equal((await call('GET', `/requests/${id}/photos/${staffView.photos[0].id}`, { csrf: false })).status, 401, 'not without a staff session');
  assert.ok(!(await app('GET', '/mechanic/requests', { token: far.token })).json.requests.some((r) => r.id === id), 'not offered outside the service radius');
  for (const r of feed.requests) assert.equal((await getDb().prepare('SELECT is_demo FROM requests WHERE id = ?').get(r.id)).is_demo, 0, 'demo requests are never offered');

  const accepted = await app('POST', `/mechanic/requests/${id}/accept`, { token: a.token });
  assert.equal(accepted.status, 200);
  assert.deepEqual([accepted.json.status, accepted.json.jobStatus, accepted.json.driver.phone], ['accepted', 'accepted', '9833300001']);
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: b.token })).status, 409, 'accepted by exactly one mechanic');
  assert.equal((await app('GET', `/mechanic/jobs/${id}`, { token: b.token })).json, null);
  assert.equal((await app('POST', `/mechanic/jobs/${id}/trip`, { token: b.token, body: { to: 'arrived', by: 'manual' } })).status, 403);

  const seen = (await app('GET', `/requests/${id}`, { token })).json;
  assert.deepEqual([seen.status, seen.assignment.provider.name, seen.assignment.provider.phone], ['MECHANIC_ACCEPTED', 'Near Mechanic (Near Mechanic Garage)', '9833300002']);

  assert.equal((await app('POST', `/mechanic/jobs/${id}/complete`, { token: a.token, body: { issues: ['Radiator'], items: [], labour: 500, completedAt: new Date().toISOString(), photos: [], partsUsed: '' } })).status, 409, 'cannot complete before arriving');
  const arrived = await app('POST', `/mechanic/jobs/${id}/trip`, { token: a.token, body: { to: 'arrived', by: 'gps', lat: 18.4501, lng: 73.8601 } });
  assert.deepEqual(arrived.json.timeline.map((t) => t.status), ['accepted', 'travelling', 'arrived']);
  assert.equal((await app('GET', `/requests/${id}`, { token })).json.status, 'MECHANIC_ARRIVED');
  const refused = await app('POST', `/requests/${id}/cancel`, { token });
  assert.deepEqual([refused.status, refused.json.error.code], [409, 'CANCEL_LOCKED'], 'a driver cannot cancel once the mechanic has arrived');
});

test('completion, confirmation, rating and what the console records', async () => {
  const driver = await newDriver('9844400001', 'Rating Driver');
  const token = driver.accessToken;
  const mech = await newMechanic('9844400002', 'Rated Mechanic');
  const mechanicId = await submitAndApprove(mech);
  const id = (await sos(token, 'client-ref-1001')).json.id;
  await app('POST', `/mechanic/requests/${id}/accept`, { token: mech.token });
  await app('POST', `/mechanic/jobs/${id}/trip`, { token: mech.token, body: { to: 'arrived', by: 'manual' } });
  const done = await app('POST', `/mechanic/jobs/${id}/complete`, {
    token: mech.token,
    body: { issues: ['Radiator hose'], partsUsed: 'Hose', items: [{ name: 'Radiator hose', qty: 2, unitPrice: 350.5 }], labour: 800, completedAt: new Date().toISOString(), photos: [PNG] },
  });
  assert.equal(done.status, 200);
  assert.deepEqual([done.json.status, done.json.completion.amount, done.json.completion.photos.length, done.json.payment.status], ['completed', 1501, 1, 'awaiting_driver']);
  const inv = (await app('POST', `/mechanic/jobs/${id}/invoice`, { token: mech.token })).json.invoice.number;
  assert.match(inv, /^INV-\d{8}-0001$/);
  assert.equal((await app('POST', `/mechanic/jobs/${id}/invoice`, { token: mech.token })).json.invoice.number, inv, 'a receipt number is issued once');
  assert.equal((await app('GET', '/mechanic/jobs?kind=history', { token: mech.token })).json.length, 1);

  const seen = (await app('GET', `/requests/${id}`, { token })).json;
  assert.deepEqual([seen.status, seen.cost.amount, seen.isTerminal, seen.paymentStatus], ['SERVICE_COMPLETED', 1501, true, 'Pay the mechanic directly']);
  assert.equal((await app('POST', `/requests/${id}/payment`, { token, body: { mode: 'DEMO' } })).status, 400, 'no demo payments');
  assert.ok((await app('POST', `/requests/${id}/confirm-completion`, { token })).json.driverConfirmedAt);
  const rated = await app('POST', `/services/${id}/feedback`, { token, body: { stars: 4, comment: 'Quick help', complaint: { category: 'POOR_SERVICE', description: 'Charged more than agreed on the phone.' } } });
  assert.equal(rated.json.rating, 4);
  assert.equal((await app('POST', `/services/${id}/feedback`, { token, body: { stars: 5 } })).status, 409);
  assert.equal((await app('GET', `/mechanic/jobs/${id}`, { token: mech.token })).json.payment.rating, 4);
  assert.equal((await app('GET', '/services/history?bucket=all', { token })).json[0].providerName, 'Rated Mechanic (Rated Mechanic Garage)');
  assert.ok((await app('GET', '/notifications', { token })).json.items.some((n) => n.requestId === id && /completed/.test(n.body)));

  const detail = (await call('GET', `/requests/${id}`, { cookie: await login('operations_manager') })).json;
  assert.equal(detail.request.status, 'completed');
  assert.equal(detail.request.is_demo, 0);
  assert.equal(detail.mechanic.id, mechanicId);
  assert.deepEqual(detail.events.map((e) => [e.status, e.actor_type]),
    [['pending', 'customer'], ['mechanic_assigned', 'mechanic'], ['on_the_way', 'mechanic'], ['arrived', 'mechanic'], ['completed', 'mechanic']]);
  assert.equal(detail.review.rating, 4);
  const ticket = await getDb().prepare("SELECT type, channel, category, mechanic_id, is_demo FROM support_tickets WHERE request_id = ?").get(id);
  assert.deepEqual({ ...ticket }, { type: 'complaint', channel: 'app', category: 'service_quality', mechanic_id: mechanicId, is_demo: 0 });
});

test('requests to places outside the platform are refused; staff can assign and block', async () => {
  const driver = await newDriver('9855500001', 'Staff Flow Driver');
  const token = driver.accessToken;
  assert.equal((await app('POST', '/mechanic-requests', { token, body: { mechanicId: 'osm-1' } })).status, 400);

  const mech = await newMechanic('9855500002', 'Assigned Mechanic');
  const mechanicId = await submitAndApprove(mech);
  const id = (await sos(token, 'client-ref-2002', { category: 'ACCIDENT' })).json.id;
  assert.equal((await getDb().prepare('SELECT priority FROM requests WHERE id = ?').get(id)).priority, 'emergency');
  const ops = await login('operations_manager');
  assert.equal((await call('POST', `/requests/${id}/assign`, { cookie: ops, body: { mechanicId } })).status, 200);
  const job = (await app('GET', '/mechanic/jobs?kind=active', { token: mech.token })).json[0];
  assert.deepEqual([job.id, job.jobStatus, job.timeline[0].status, job.driver.phone], [id, 'accepted', 'accepted', '9855500001'], 'a job assigned by staff appears in the mechanic app');
  assert.equal((await app('GET', `/requests/${id}`, { token })).json.assignment.provider.id, String(mechanicId));

  assert.equal((await call('POST', `/requests/${id}/cancel`, { cookie: ops, body: { reason: 'Driver called to say help is no longer needed.' } })).status, 200);
  assert.equal((await app('GET', `/requests/${id}`, { token })).json.status, 'CANCELLED');
  assert.ok((await app('GET', '/mechanic/notices', { token: mech.token })).json.some((n) => /cancelled/.test(n.text)));

  const userId = Number((await app('GET', '/drivers/me', { token })).json.id);
  assert.equal((await call('POST', `/users/${userId}/block`, { cookie: ops, body: { blocked: true, reason: 'Test block' } })).status, 200);
  const denied = await sos(token, 'client-ref-2003');
  assert.deepEqual([denied.status, denied.json.error.code], [403, 'ACCOUNT_BLOCKED']);
});

test('tyre requests reach the console and the mechanic feed, and a mechanic can accept one', async () => {
  const driver = await newDriver('9866600001', 'Tyre Driver');
  const token = driver.accessToken;
  const mech = await newMechanic('9866600002', 'Tyre Mechanic');
  const mechanicId = await submitAndApprove(mech);
  const body = {
    clientRequestId: 'client-ref-3001', truckId: null, tyreSize: '295/80R22.5', brandPreference: 'MRF', tyreType: 'RADIAL', tubeType: 'TUBELESS',
    quantityRequired: 2, damagedCount: 1, positions: ['REAR_LEFT_OUTER'], otherSpecs: null, needsFitting: false, description: 'Burst on the highway',
    preferredShop: { id: 'osm-9', name: 'Highway Tyres', phone: '9000012345', address: 'NH-48' },
    location: { lat: 18.45, lng: 73.86, address: 'NH-48 near Katraj', city: 'Pune', state: 'Maharashtra', source: 'GPS' },
  };
  assert.equal((await app('POST', '/requests/tyre', { token, body: { ...body, tyreSize: '' } })).status, 400);
  const created = await app('POST', '/requests/tyre', { token, body });
  assert.equal(created.status, 200);
  const id = created.json.id;
  assert.deepEqual([created.json.type, created.json.status, created.json.breakdown, created.json.tyre.tyreSize, created.json.tyre.quantityRequired, created.json.shopResponses.length],
    ['TYRE', 'REQUESTED', null, '295/80R22.5', 2, 0]);
  assert.doesNotMatch(created.json.statusLabel, /shop/i, 'never claims a shop was notified');
  assert.equal((await app('POST', '/requests/tyre', { token, body })).json.id, id, 'a retried request is not created twice');
  assert.equal((await sos(token, 'client-ref-3002')).status, 200, 'a tyre request does not block an SOS');

  const ops = await login('operations_manager');
  const detail = (await call('GET', `/requests/${id}`, { cookie: ops })).json;
  assert.deepEqual([detail.request.status, detail.category.id, detail.request.is_demo, detail.customer.name], ['pending', 'flat_tyre', 0, 'Tyre Driver']);
  assert.match(detail.request.description, /2 x 295\/80R22\.5 \(radial, tubeless\); 1 damaged\. Position: Rear left \(outer\)\. Brand preference: MRF\. Tyre only.*Highway Tyres, 9000012345/);

  const feed = (await app('GET', '/mechanic/requests', { token: mech.token })).json;
  assert.equal(feed.requests.find((r) => r.id === id)?.breakdownType, 'Tyre burst / replacement', 'tyre requests are offered in the mechanic feed');
  assert.equal((await app('POST', `/mechanic/requests/${id}/accept`, { token: mech.token })).status, 200);
  const job = (await app('GET', `/mechanic/jobs/${id}`, { token: mech.token })).json;
  assert.deepEqual([job.breakdownType, job.jobStatus], ['Tyre burst / replacement', 'accepted']);
  const seen = (await app('GET', `/requests/${id}`, { token })).json;
  assert.deepEqual([seen.status, seen.tyre.needsFitting, seen.assignment.provider.id], ['FITTING_ASSIGNED', true, String(mechanicId)]);
  assert.equal((await app('GET', '/services/history?bucket=active', { token })).json.find((x) => x.id === id).category, 'Tyre 295/80R22.5');
});

test('data export and deletion: Excel by day with driver/mechanic filters; permanent deletes are confirmed, scoped and audited', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const admin = await login('super_admin');
  assert.equal((await call('GET', '/data/summary', { cookie: await login('operations_manager') })).status, 403, 'super admin only');

  const driver = await newDriver('9877700001', 'Export Driver');
  const other = await newDriver('9877700002', 'Other Driver');
  const mech = await newMechanic('9877700003', 'Export Mechanic');
  const mechanicId = await submitAndApprove(mech);
  const id = (await sos(driver.accessToken, 'client-ref-4001')).json.id;
  const otherId = (await sos(other.accessToken, 'client-ref-4002')).json.id;
  await app('POST', `/requests/${id}/media`, { token: driver.accessToken, form: photoForm({}, 'files') });
  await app('POST', `/mechanic/requests/${id}/accept`, { token: mech.token });
  await app('POST', `/mechanic/jobs/${id}/trip`, { token: mech.token, body: { to: 'arrived', by: 'manual' } });
  await app('POST', `/mechanic/jobs/${id}/complete`, { token: mech.token, body: { issues: ['Clutch'], items: [], labour: 900, completedAt: new Date().toISOString(), photos: [], partsUsed: '' } });
  const userId = Number((await app('GET', '/drivers/me', { token: driver.accessToken })).json.id);

  const summary = (await call('GET', `/data/summary?userId=${userId}`, { cookie: admin })).json;
  assert.deepEqual([summary.totals.requests, summary.totals.completed, summary.totals.amount, summary.totals.drivers], [1, 1, 900, 1]);
  assert.equal(summary.daily.length, 30, 'one row for every day in the range');
  assert.deepEqual([summary.daily[0].requests, summary.daily[0].amount], [1, 900], 'newest day first');
  assert.equal((await call('GET', `/data/summary?mechanicId=${mechanicId}`, { cookie: admin })).json.totals.requests, 1);
  assert.equal((await call('GET', '/data/summary?from=2026-13-01', { cookie: admin })).status, 400);

  const xlsx = await fetch(`${ctx.base}/data/export.xlsx?userId=${userId}`, { headers: { cookie: admin } });
  assert.equal(xlsx.status, 200);
  assert.match(xlsx.headers.get('content-disposition'), /saarthimitra-data_.*_driver-\d+\.xlsx/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await xlsx.arrayBuffer()));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Day by day', 'Requests', 'Truck drivers', 'Mechanics']);
  const requests = wb.getWorksheet('Requests');
  const header = requests.getRow(1).values.slice(1);
  const row = Object.fromEntries(header.map((h, i) => [h, requests.getRow(2).getCell(i + 1).value]));
  assert.equal(requests.rowCount, 2, 'only the request of the selected driver');
  assert.deepEqual([row['Request ID'], row['Truck driver'], row['Driver phone'], row.Mechanic, row.Status, row['Amount charged (Rs)'], row.Photos],
    [id, 'Export Driver', '9877700001', 'Export Mechanic', 'Completed', 900, 1]);
  assert.equal(wb.getWorksheet('Day by day').rowCount, 31, 'a header and one row per day');
  assert.equal(wb.getWorksheet('Truck drivers').getRow(2).getCell(3).value, 'Export Driver');
  assert.ok(await getDb().prepare("SELECT 1 FROM audit_logs WHERE action = 'data.export'").get(), 'downloads are audited');

  // Deletion
  const del = (body) => call('POST', '/data/delete', { cookie: admin, body });
  assert.equal((await del({ what: 'requests', userId, confirm: 'delete' })).status, 400, 'must type DELETE');
  assert.equal((await del({ what: 'driver', confirm: 'DELETE' })).status, 400, 'a driver must be chosen');
  assert.equal((await call('POST', '/data/delete', { cookie: await login('operations_manager'), body: { what: 'requests', confirm: 'DELETE' } })).status, 403);

  const media = await getDb().prepare('SELECT file_path FROM request_media WHERE request_id = ?').get(id);
  const { existsSync } = await import('node:fs');
  assert.ok(existsSync(join(uploads, media.file_path)));
  const gone = await del({ what: 'requests', userId, confirm: 'DELETE' });
  assert.deepEqual([gone.status, gone.json.deleted, gone.json.skipped], [200, 1, 0]);
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM requests WHERE id = ?').get(id)).n, 0);
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM request_events WHERE request_id = ?').get(id)).n, 0);
  assert.ok(!existsSync(join(uploads, media.file_path)), 'the photo file is removed too');
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM requests WHERE id = ?').get(otherId)).n, 1, 'requests of other drivers are untouched');

  const driverGone = await del({ what: 'driver', userId, confirm: 'DELETE' });
  assert.equal(driverGone.status, 200);
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').get(userId)).n, 0);
  assert.equal((await app('GET', '/drivers/me', { token: driver.accessToken })).status, 401, 'the deleted driver is signed out');
  assert.equal((await newDriver('9877700001', 'Export Driver Again')).isNewUser, true, 'the number can register again');

  const mechGone = await del({ what: 'mechanic', mechanicId, confirm: 'DELETE' });
  assert.equal(mechGone.status, 200);
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM mechanics WHERE id = ?').get(mechanicId)).n, 0);
  assert.equal((await app('GET', '/mechanic/me', { token: mech.token })).status, 401);
  assert.deepEqual((await getDb().prepare("SELECT action FROM audit_logs WHERE action LIKE 'data.delete%' ORDER BY id").all()).map((a) => a.action),
    ['data.delete_requests', 'data.delete_driver', 'data.delete_mechanic']);
});

test('cancel lock: the driver can cancel until the mechanic is within 1 km or has arrived; staff still can', async () => {
  const driver = await newDriver('9888800001', 'Lock Driver');
  const token = driver.accessToken;
  const mech = await newMechanic('9888800002', 'Lock Mechanic');
  await submitAndApprove(mech);
  const other = await newMechanic('9888800003', 'Other Mechanic');
  await submitAndApprove(other);
  const view = async (id) => (await app('GET', `/requests/${id}`, { token })).json;

  // Far away: the driver may still cancel after a mechanic accepted.
  const first = (await sos(token, 'client-ref-5001')).json.id;
  await app('POST', `/mechanic/requests/${first}/accept`, { token: mech.token });
  assert.equal((await app('POST', `/mechanic/jobs/${first}/position`, { token: other.token, body: { lat: 18.4501, lng: 73.8601 } })).status, 403, 'only the assigned mechanic reports a position for a job');
  assert.equal((await app('POST', `/mechanic/jobs/${first}/position`, { token: mech.token, body: { lat: 18.48, lng: 73.83 } })).status, 200);
  assert.deepEqual([(await view(first)).canCancel, (await view(first)).cancelLocked], [true, false], 'about 4 km away: not locked');
  assert.equal((await app('POST', `/requests/${first}/cancel`, { token })).status, 200);

  // Within 1 km: locked, and it stays locked.
  const second = (await sos(token, 'client-ref-5002')).json.id;
  await app('POST', `/mechanic/requests/${second}/accept`, { token: mech.token });
  assert.equal((await app('POST', `/mechanic/jobs/${second}/position`, { token: mech.token, body: { lat: 18.4555, lng: 73.8645 } })).status, 200);
  const locked = await view(second);
  assert.deepEqual([locked.canCancel, locked.cancelLocked, locked.status], [false, true, 'MECHANIC_ACCEPTED']);
  assert.ok(locked.history.some((h) => /within 1 km/.test(h.note ?? '')), 'the driver sees why');
  const refused = await app('POST', `/requests/${second}/cancel`, { token });
  assert.deepEqual([refused.status, refused.json.error.code], [409, 'CANCEL_LOCKED']);
  assert.match(refused.json.error.message, /Report a problem/);
  await app('POST', `/mechanic/jobs/${second}/position`, { token: mech.token, body: { lat: 18.48, lng: 73.83 } });
  assert.equal((await view(second)).canCancel, false, 'moving away again does not unlock it');
  assert.equal((await getDb().prepare("SELECT COUNT(*) AS n FROM request_events WHERE request_id = ? AND note LIKE '%within 1 km%'").get(second)).n, 1, 'recorded once');

  // Staff can still cancel.
  const ops = await login('operations_manager');
  assert.equal((await call('POST', `/requests/${second}/cancel`, { cookie: ops, body: { reason: 'Driver reported the mechanic asked for cash outside the app.' } })).status, 200);

  // No GPS: marking arrival by hand locks it as well.
  const third = (await sos(token, 'client-ref-5003')).json.id;
  await app('POST', `/mechanic/requests/${third}/accept`, { token: mech.token });
  assert.equal((await view(third)).canCancel, true);
  await app('POST', `/mechanic/jobs/${third}/trip`, { token: mech.token, body: { to: 'arrived', by: 'manual' } });
  assert.deepEqual([(await view(third)).canCancel, (await view(third)).cancelLocked], [false, true]);
  assert.equal((await app('POST', `/requests/${third}/cancel`, { token })).status, 409);
});

test('mechanic profile edits: staff see the new name and garage, a changed ID goes back to review, UPI ID is checked', async () => {
  const mech = await newMechanic('9822200077', 'Ramesh Pawar');
  // Approved straight in the database: the staff login is rate limited and approval itself is covered above.
  assert.equal((await app('PATCH', '/mechanic/me', { token: mech.token, body: { patch: mech.patch, completedStep: 5 } })).status, 200);
  assert.equal((await app('POST', '/mechanic/submit', { token: mech.token })).status, 200);
  const mechanicId = (await getDb().prepare('SELECT mechanic_id FROM mechanic_accounts WHERE id = ?').get(Number(mech.accountId))).mechanic_id;
  await getDb().prepare("UPDATE mechanics SET verification_status = 'verified', availability = 'online' WHERE id = ?").run(mechanicId);
  const patch = (body) => app('PATCH', '/mechanic/me', { token: mech.token, body: { patch: body } });

  assert.equal((await patch({ bank: { holder: 'Ramesh Pawar', upi: 'notaupi' } })).status, 400, 'a UPI ID needs the name@bank form');
  assert.equal((await patch({ bank: { holder: 'Ramesh Pawar', upi: 'ramesh.pawar@okbank' } })).status, 200);
  assert.equal((await patch({ bank: { holder: '', upi: '' } })).status, 200, 'the UPI ID is optional');

  const edited = await patch({ personal: { ...personal('9822200077', 'Ramesh P. Pawar') }, garage: { ...mech.patch.garage, name: 'Pawar Motors' } });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.status, 'approved', 'a name or garage change does not need a new review');
  const row = await getDb().prepare('SELECT name, business_name, verification_status FROM mechanics WHERE id = ?').get(mechanicId);
  assert.deepEqual([row.name, row.business_name, row.verification_status], ['Ramesh P. Pawar', 'Pawar Motors', 'verified']);

  // A different ID type or file is reviewed again, and the mechanic goes offline until staff approve it.
  const changed = await patch({ documents: { idType: 'Driving licence', idProof: { name: 'licence.png', data: PNG }, certificates: [] } });
  assert.equal(changed.status, 200);
  assert.equal(changed.json.status, 'verification_pending');
  const after = await getDb().prepare('SELECT verification_status, availability FROM mechanics WHERE id = ?').get(mechanicId);
  assert.deepEqual([after.verification_status, after.availability], ['pending', 'offline']);
  const idDocs = await getDb().prepare("SELECT file_name FROM mechanic_documents WHERE mechanic_id = ? AND doc_type = 'id_proof'").all(mechanicId);
  assert.equal(idDocs.length, 1);
  assert.match(idDocs[0].file_name, /^Driving licence/);
  assert.equal((await app('POST', '/mechanic/availability', { token: mech.token, body: { available: true } })).status, 403, 'not approved until staff review the new ID');
});

test('safe by default: login codes are never returned and driver phone login is off unless the dev flags are set', async () => {
  const saved = { ...process.env };
  try {
    delete process.env.SM_DEV_RETURN_OTP;
    const m = await app('POST', '/mechanic/otp/send', { body: { mobile: '9833300001' } });
    assert.equal(m.status, 503);
    assert.equal(m.json?.demoCode, undefined);
    assert.equal(JSON.stringify(m.json).match(/\d{6}/), null, 'no code anywhere in the response');
    process.env.SM_DEV_RETURN_OTP = 'on';
    process.env.NODE_ENV = 'production';
    assert.equal((await app('POST', '/mechanic/otp/send', { body: { mobile: '9833300001' } })).status, 503, 'the flag is ignored in production');
    delete process.env.SM_DRIVER_PHONE_LOGIN;
    process.env.NODE_ENV = 'test';
    const d = await app('POST', '/auth/register', { body: { fullName: 'No Phone', countryCode: '+91', phone: '9833300002', address: '12 Market Road', state: 'Maharashtra', city: 'Pune' } });
    assert.equal(d.status, 403);
    assert.equal(d.json?.devOtp, undefined);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});
