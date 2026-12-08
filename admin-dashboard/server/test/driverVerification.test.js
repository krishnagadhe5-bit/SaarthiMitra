// Driver verification: licence and truck documents sent from the driver app, reviewed by staff.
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
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });
const photo = (fields) => {
  const form = new FormData();
  form.append('file', new Blob([PNG_BYTES], { type: 'image/png' }), 'doc.png');
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return form;
};

async function driverWithDocuments(phone, name, reg) {
  const r = await app('POST', '/auth/register', { body: { fullName: name, phone, address: '12 Market Road', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'en' } });
  const v = await app('POST', '/auth/verify-otp', { body: { phone, otp: r.json.devOtp, purpose: 'REGISTER' } });
  const token = v.json.accessToken;
  const id = Number(v.json.userId);
  assert.equal((await app('PUT', '/drivers/me', { token, body: { licence: { number: 'MH1220110012345', type: 'HGMV', issuingState: 'Maharashtra', expiryDate: '2031-05-01' } } })).status, 200);
  assert.equal((await app('POST', '/drivers/documents', { token, form: photo({ docType: 'LICENCE_FRONT' }) })).status, 200);
  const submitted = await app('POST', '/drivers/kyc/submit', { token });
  assert.equal(submitted.json.kyc.status, 'PENDING_VERIFICATION');
  const truck = await app('POST', '/trucks', { token, body: { registrationNumber: reg, manufacturer: 'Tata', model: 'Prima' } });
  assert.equal((await app('POST', `/trucks/${truck.json.id}/documents`, { token, form: photo({ docType: 'RC' }) })).json.verificationStatus, 'PENDING_VERIFICATION');
  return { token, id, truckId: truck.json.id };
}

test('a driver who submits a licence and an RC appears in the queue, with the documents', async () => {
  const d = await driverWithDocuments('9855500001', 'Queue Driver', 'MH12QD1001');
  const staff = await login('operations_manager');
  const list = await call('GET', '/driver-verification', { cookie: staff });
  assert.equal(list.status, 200);
  const row = list.json.items.find((x) => x.id === d.id);
  assert.ok(row, 'the driver is in the Pending tab');
  assert.deepEqual([row.licence_status, row.trucks_pending, row.truck_count], ['PENDING_VERIFICATION', 1, 1]);
  assert.match(row.phone, /•/, 'the list masks the phone number');
  assert.ok((await call('GET', '/driver-verification/summary', { cookie: staff })).json.counts.pending >= 1);
  assert.ok((await call('GET', '/dashboard/summary', { cookie: staff })).json.pendingDriverVerification >= 1);
  assert.equal((await call('GET', '/driver-verification?q=MH12QD1001', { cookie: staff })).json.items.length, 1, 'search by truck number');

  const detail = (await call('GET', `/driver-verification/${d.id}`, { cookie: staff })).json;
  assert.equal(detail.licence.number, 'MH1220110012345');
  assert.equal(detail.licence.status, 'PENDING_VERIFICATION');
  assert.equal(detail.licence.expired, false);
  assert.equal(detail.licence.documents[0].docType, 'LICENCE_FRONT');
  assert.equal(detail.trucks[0].registrationNumber, 'MH12QD1001');
  assert.ok(detail.trucks[0].rc, 'the RC file is listed');

  const file = await fetch(`${ctx.base}/driver-verification/${d.id}/files/${detail.trucks[0].rc.id}`, { headers: { cookie: staff, 'x-sm-admin': '1' } });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'image/png');
  const other = await driverWithDocuments('9855500002', 'Other Driver', 'MH12QD1002');
  assert.equal((await call('GET', `/driver-verification/${other.id}/files/${detail.trucks[0].rc.id}`, { cookie: staff })).status, 404, 'a file is only served under its own driver');
  assert.ok(await getDb().prepare("SELECT 1 FROM audit_logs WHERE action = 'driver.document_view'").get(), 'opening a document is audited');
});

test('approve and reject: the driver app shows the result, the driver is notified, and the decision is recorded', async () => {
  const d = await driverWithDocuments('9855500003', 'Decision Driver', 'MH12QD1003');
  const staff = await login('support_executive');
  const url = `/driver-verification/${d.id}`;

  assert.equal((await call('POST', `${url}/licence`, { cookie: staff, body: { action: 'reject', reason: 'short' } })).status, 400, 'a rejection needs a real reason');
  assert.equal((await call('POST', `${url}/licence`, { cookie: staff, body: { action: 'approve' } })).status, 200);
  assert.equal((await call('POST', `${url}/licence`, { cookie: staff, body: { action: 'approve' } })).status, 409, 'it is no longer waiting');
  const reason = 'The RC photo is blurred, please upload a clear one.';
  assert.equal((await call('POST', `${url}/trucks/${d.truckId}`, { cookie: staff, body: { action: 'reject', reason } })).status, 200);

  const me = (await app('GET', '/drivers/me', { token: d.token })).json;
  assert.equal(me.kyc.status, 'VERIFIED');
  const truck = (await app('GET', `/trucks/${d.truckId}`, { token: d.token })).json;
  assert.deepEqual([truck.verificationStatus, truck.verificationRemarks], ['REJECTED', reason]);
  const notes = (await app('GET', '/notifications', { token: d.token })).json.items.map((n) => n.title);
  assert.ok(notes.includes('Licence verified') && notes.includes('Truck documents not approved'));

  const detail = (await call('GET', url, { cookie: staff })).json;
  assert.deepEqual(detail.history.map((h) => [h.subject, h.to_status]), [['truck', 'REJECTED'], ['licence', 'VERIFIED']]);
  assert.equal(detail.history[0].staff_name !== null, true);
  for (const a of ['driver.licence_approve', 'driver.truck_reject']) assert.ok(await getDb().prepare('SELECT 1 FROM audit_logs WHERE action = ?').get(a), a);
  const rejectedTab = (await call('GET', '/driver-verification?tab=rejected', { cookie: staff })).json.items;
  assert.ok(rejectedTab.some((x) => x.id === d.id), 'a driver with a rejected truck and nothing waiting is in the Rejected tab');

  // A new RC puts the truck back in the queue, with the old remark cleared.
  const again = await app('POST', `/trucks/${d.truckId}/documents`, { token: d.token, form: photo({ docType: 'RC' }) });
  assert.deepEqual([again.json.verificationStatus, again.json.verificationRemarks], ['PENDING_VERIFICATION', null]);
  assert.equal((await call('POST', `${url}/trucks/${d.truckId}`, { cookie: staff, body: { action: 'approve' } })).status, 200);
  assert.ok((await call('GET', '/driver-verification?tab=verified', { cookie: staff })).json.items.some((x) => x.id === d.id));

  // Changing what was verified sends it back for review.
  const changed = await app('PUT', `/trucks/${d.truckId}`, { token: d.token, body: { registrationNumber: 'MH12QD1999' } });
  assert.equal(changed.json.verificationStatus, 'PENDING_VERIFICATION');
  assert.equal((await app('POST', '/drivers/documents', { token: d.token, form: photo({ docType: 'LICENCE_BACK' }) })).json.kyc.status, 'RESUBMISSION_REQUIRED');
});

test('only staff allowed to verify drivers can approve or open documents', async () => {
  const d = await driverWithDocuments('9855500004', 'Permission Driver', 'MH12QD1004');
  const detail = (await call('GET', `/driver-verification/${d.id}`, { cookie: await login('operations_manager') })).json;
  for (const role of ['mechanic_manager', 'finance_manager', 'analyst']) {
    const cookie = await login(role);
    assert.equal((await call('GET', '/driver-verification', { cookie })).status, 403, role);
    assert.equal((await call('POST', `/driver-verification/${d.id}/licence`, { cookie, body: { action: 'approve' } })).status, 403, role);
    assert.equal((await call('GET', `/driver-verification/${d.id}/files/${detail.trucks[0].rc.id}`, { cookie })).status, 403, role);
  }
  assert.equal((await call('GET', '/driver-verification')).status, 401);
  assert.equal((await call('GET', `/driver-verification/${d.id}`, { cookie: await login('super_admin') })).status, 200);
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM driver_verification_history WHERE user_id = ?').get(d.id)).n, 0, 'nothing was changed');
});
