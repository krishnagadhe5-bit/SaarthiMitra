// Mechanic profile changes after approval (own file: staff logins are rate limited per process).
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

const PNG = `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==`;
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });

async function newMechanic(mobile, fullName) {
  const sent = await app('POST', '/mechanic/otp/send', { body: { mobile } });
  assert.equal((await app('POST', '/mechanic/otp/verify', { body: { mobile, code: sent.json.demoCode } })).status, 200);
  const reg = await app('POST', '/mechanic/register', { body: { personal: { fullName, photo: PNG, mobile, email: '', language: 'Marathi', experienceYears: '8', bio: '' } } });
  assert.equal(reg.status, 201);
  const patch = {
    garage: { type: 'own', name: `${fullName} Garage`, address: 'Katraj Bypass, NH-48', city: 'Pune', district: 'Pune', state: 'Maharashtra', pin: '411046', location: { lat: 18.46, lng: 73.85 }, photos: [PNG], phone: mobile, staffCount: '2' },
    skills: { selected: ['engine', 'brake'], experience: {}, vehicleTypes: ['Heavy truck'], tools: '', roadside: true, hasServiceVehicle: false },
    availability: { days: ['Mon', 'Tue'], from: '08:00', to: '20:00', emergency247: false, serviceAreas: 'Pune, NH-48', maxDistanceKm: 30, available: true },
    documents: { idType: 'Aadhaar', idProof: { name: 'aadhaar.png', data: PNG }, certificates: [] },
  };
  return { token: reg.json.token, patch, accountId: reg.json.mechanic.id };
}
// Approved straight in the database (approval through the console is covered in mobile.test.js).
async function approveInDb(mech) {
  assert.equal((await app('PATCH', '/mechanic/me', { token: mech.token, body: { patch: mech.patch, completedStep: 5 } })).status, 200);
  assert.equal((await app('POST', '/mechanic/submit', { token: mech.token })).status, 200);
  const id = (await getDb().prepare('SELECT mechanic_id FROM mechanic_accounts WHERE id = ?').get(Number(mech.accountId))).mechanic_id;
  await getDb().prepare("UPDATE mechanics SET verification_status = 'verified', availability = 'online' WHERE id = ?").run(id);
  return id;
}

test('mechanic profile: a changed name, garage, city or ID waits for staff; drivers keep the verified details until approved', async () => {
  const mech = await newMechanic('9833300041', 'Suresh Jadhav');
  const mid = await approveInDb(mech);
  const row = () => getDb().prepare('SELECT name, business_name, city, pending_change FROM mechanics WHERE id = ?').get(mid);
  const idDoc = () => getDb().prepare("SELECT file_name, file_path FROM mechanic_documents WHERE mechanic_id = ? AND doc_type = 'id_proof'").get(mid);
  const before = await idDoc();
  const me = (await app('GET', '/mechanic/me', { token: mech.token })).json;
  assert.equal(me.profileChangePending, undefined);

  const r = await app('PATCH', '/mechanic/me', { token: mech.token, body: { patch: {
    personal: { ...me.personal, fullName: 'Suresh J. Jadhav' },
    garage: { ...me.garage, name: 'New Jadhav Motors', city: 'Satara' },
    documents: { idType: 'Driving licence', idProof: { name: 'dl.png', data: PNG }, certificates: [] },
  } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.profileChangePending, true, 'the app is told the change is with staff');
  assert.equal(r.json.status, 'approved', 'the mechanic stays approved');
  const kept = await row();
  assert.deepEqual([kept.name, kept.business_name, kept.city], ['Suresh Jadhav', 'Suresh Jadhav Garage', 'Pune'], 'verified details unchanged meanwhile');
  assert.equal((await idDoc()).file_path, before.file_path, 'the reviewed ID stays the reviewed one');

  const cookie = await login('mechanic_manager');
  const detail = (await call('GET', `/mechanics/${mid}`, { cookie })).json;
  assert.deepEqual([detail.pendingChange.name, detail.pendingChange.business_name, detail.pendingChange.city, detail.pendingChange.id_type], ['Suresh J. Jadhav', 'New Jadhav Motors', 'Satara', 'Driving licence']);
  assert.equal((await call('GET', `/mechanics/${mid}/pending-id-file`, { cookie })).status, 200, 'staff can open the new ID');
  assert.ok((await call('GET', '/dashboard/summary', { cookie })).json.stats.pendingProfileChanges >= 1);
  assert.equal((await call('POST', `/mechanics/${mid}/profile-change`, { cookie: await login('analyst'), body: { action: 'approve' } })).status, 403);

  // turned down: the app's details go back to the verified ones
  assert.equal((await call('POST', `/mechanics/${mid}/profile-change`, { cookie, body: { action: 'reject' } })).status, 200);
  const back = (await app('GET', '/mechanic/me', { token: mech.token })).json;
  assert.deepEqual([back.personal.fullName, back.garage.name, back.garage.city, back.documents.idType, back.profileChangePending], ['Suresh Jadhav', 'Suresh Jadhav Garage', 'Pune', 'Aadhaar', undefined]);
  assert.equal((await row()).pending_change, null);
  assert.equal((await call('POST', `/mechanics/${mid}/profile-change`, { cookie, body: { action: 'approve' } })).status, 409, 'nothing left to decide');

  // sent again and approved: the verified row takes the new values
  await app('PATCH', '/mechanic/me', { token: mech.token, body: { patch: {
    personal: { ...back.personal, fullName: 'Suresh J. Jadhav' },
    documents: { idType: 'Driving licence', idProof: { name: 'dl.png', data: PNG }, certificates: [] },
  } } });
  assert.equal((await call('POST', `/mechanics/${mid}/profile-change`, { cookie, body: { action: 'approve' } })).status, 200);
  const now = await row();
  assert.deepEqual([now.name, now.pending_change], ['Suresh J. Jadhav', null]);
  assert.match((await idDoc()).file_name, /^Driving licence - dl\.png$/);
  assert.ok((await app('GET', '/mechanic/notices', { token: mech.token })).json.some((n) => /profile changes were approved/.test(n.text)));
});

test('requests with no mechanic after the alert time are flagged, filterable and counted on the dashboard', async () => {
  const db = getDb();
  const old = new Date(Date.now() - 5 * 3600_000).toISOString();
  const r = await db.prepare("SELECT id FROM requests WHERE status = 'pending' AND mechanic_id IS NULL LIMIT 1").get()
    ?? await db.prepare("SELECT id FROM requests LIMIT 1").get();
  await db.prepare("UPDATE requests SET status = 'pending', mechanic_id = NULL, created_at = ? WHERE id = ?").run(old, r.id);
  const cookie = await login('operations_manager');
  const list = (await call('GET', '/requests?waiting=1', { cookie })).json;
  assert.ok(list.items.some((x) => x.id === r.id), 'the old unassigned request is listed');
  assert.ok(list.items.every((x) => x.waiting_long && !x.mechanic_id));
  assert.equal(list.unassignedAlertMinutes, 20, 'before the 60-minute automatic close');
  const stats = (await call('GET', '/dashboard/summary', { cookie })).json.stats;
  assert.equal(stats.waitingRequests, list.total);
});
