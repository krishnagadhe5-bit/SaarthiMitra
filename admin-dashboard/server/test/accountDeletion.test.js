// Driver "Delete account": OTP check, blockers, anonymisation, session revocation, admin view.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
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

async function newDriver(phone, fullName) {
  const reg = await app('POST', '/auth/register', { body: { fullName, countryCode: '+91', phone, email: `${phone}@example.test`, address: '12 Market Road', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'en' } });
  const v = await app('POST', '/auth/verify-otp', { body: { countryCode: '+91', phone, otp: reg.json.devOtp, purpose: 'REGISTER' } });
  assert.equal(v.status, 200);
  return { token: v.json.accessToken, refresh: v.json.refreshToken, id: Number(v.json.userId), phone };
}
const photo = (token) => {
  const form = new FormData();
  form.append('file', new Blob([PNG_BYTES], { type: 'image/png' }), 'photo.png');
  return app('POST', '/drivers/photo', { token, form });
};
const sendOtp = (d) => app('POST', '/drivers/me/deletion/otp', { token: d.token });
const verify = (d, otp) => app('POST', '/drivers/me/deletion/verify', { token: d.token, body: { otp } });
const confirm = (d, body = { confirm: true }) => app('POST', '/drivers/me/deletion/confirm', { token: d.token, body });
const sos = (token, id) => app('POST', '/requests/breakdown', {
  token, body: { clientRequestId: id, truckId: null, category: 'ENGINE', description: 'Engine stopped', location: { lat: 18.45, lng: 73.86, address: 'NH-48 near Katraj', city: 'Pune', state: 'Maharashtra', source: 'GPS' } },
});

test('delete account: needs a verified OTP, then anonymises the account and ends every session', async () => {
  const a = await newDriver('9100000001', 'Delete Me');
  const b = await newDriver('9100000002', 'Keep Me');
  assert.equal((await photo(a.token)).status, 200);
  const fileRow = await getDb().prepare("SELECT file_path FROM app_files WHERE actor_type = 'driver' AND actor_id = ?").get(a.id);
  assert.ok(fileRow && existsSync(join(uploads, fileRow.file_path)), 'the photo is stored');

  // A finished request and a payment-free history row stay as business records.
  const rid = (await sos(a.token, 'del-ref-1')).json.id;
  assert.equal((await app('POST', `/requests/${rid}/cancel`, { token: a.token })).status, 200);

  // No token, no deletion. Confirm without any OTP is refused.
  assert.equal((await app('POST', '/drivers/me/deletion/otp')).status, 401);
  assert.deepEqual([(await confirm(a)).status, (await confirm(a)).json.error.code], [403, 'VERIFICATION_REQUIRED']);
  assert.equal((await confirm(a, {})).status, 400, 'an explicit confirm: true is required');

  // Verify before asking for a code, then a wrong code, then the right one.
  assert.equal((await verify(a, '123456')).json.error.code, 'OTP_MISSING');
  const sent = await sendOtp(a);
  assert.equal(sent.status, 200);
  assert.match(sent.json.devOtp, /^\d{6}$/);
  const wrong = await verify(a, sent.json.devOtp === '000000' ? '111111' : '000000');
  assert.deepEqual([wrong.status, wrong.json.error.code], [400, 'OTP_INVALID']);
  assert.deepEqual([(await confirm(a)).status, (await confirm(a)).json.error.code], [403, 'VERIFICATION_REQUIRED'], 'a wrong code does not unlock it');
  assert.equal((await verify(a, sent.json.devOtp)).status, 200);

  // Another driver's token cannot use this verification.
  assert.equal((await confirm(b)).json.error.code, 'VERIFICATION_REQUIRED');
  assert.equal((await app('GET', '/drivers/me', { token: b.token })).status, 200);

  const done = await confirm(a);
  assert.equal(done.status, 200);
  assert.deepEqual([done.json.status, done.json.processed], ['DELETED', true]);

  // Sessions are gone: access, refresh, and every protected route.
  assert.equal((await app('GET', '/drivers/me', { token: a.token })).status, 401);
  assert.equal((await app('POST', '/auth/refresh', { body: { refreshToken: a.refresh } })).status, 401);
  assert.equal((await confirm(a)).status, 401, 'repeating the request cannot do anything');

  // The number can no longer log in, and can be registered again as a new account.
  assert.equal((await app('POST', '/auth/send-otp', { body: { phone: a.phone, purpose: 'LOGIN' } })).json.error.code, 'USER_NOT_FOUND');

  // Personal data removed; the row and its request history remain, anonymised.
  const db = getDb();
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(a.id);
  assert.equal(u.name, 'Deleted account');
  assert.equal(u.email, null);
  assert.equal(u.phone, `deleted-${a.id}`);
  assert.ok(u.deleted_at);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM driver_profiles WHERE user_id = ?').get(a.id)).n, 0);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM app_files WHERE actor_type = 'driver' AND actor_id = ?").get(a.id)).n, 0);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM app_sessions WHERE actor_type = 'driver' AND actor_id = ?").get(a.id)).n, 0);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(existsSync(join(uploads, fileRow.file_path)), false, 'the stored photo file is removed');
  const r = await db.prepare('SELECT status, address, lat FROM requests WHERE id = ?').get(rid);
  assert.deepEqual([r.status, r.address, r.lat], ['cancelled', null, null]);
  const log = await db.prepare("SELECT * FROM audit_logs WHERE action = 'driver.account_deleted' AND entity_id = ?").get(String(a.id));
  assert.ok(log && !/Delete Me|9100000001/.test(JSON.stringify(log)), 'audited without personal details');

  // The other driver is untouched.
  const other = await db.prepare('SELECT name, email FROM users WHERE id = ?').get(b.id);
  assert.deepEqual([other.name, other.email], ['Keep Me', '9100000002@example.test']);

  // Same number registers again as a brand new account.
  const again = await newDriver('9100000001', 'Fresh Start');
  assert.notEqual(again.id, a.id);

  // Console: deleted accounts are listed as deleted and cannot be reactivated or unblocked.
  const ops = await login('operations_manager');
  const list = await call('GET', '/users?status=deleted', { cookie: ops });
  assert.deepEqual(list.json.items.map((x) => x.id), [a.id]);
  assert.equal((await call('GET', '/users?status=active', { cookie: ops })).json.items.some((x) => x.id === a.id), false);
  const admin = await login('super_admin');
  const react = await call('POST', `/users/${a.id}/status`, { cookie: admin, body: { status: 'active' } });
  assert.equal(react.status, 409);
});

test('delete account: expired OTP, too many wrong codes, and unfinished business block deletion', async () => {
  const d = await newDriver('9100000003', 'Careful Driver');
  const db = getDb();

  // Expired code.
  const first = await sendOtp(d);
  await db.prepare("UPDATE app_otps SET expires_at = ? WHERE phone = '9100000003'").run(new Date(Date.now() - 1000).toISOString());
  assert.equal((await verify(d, first.json.devOtp)).json.error.code, 'OTP_EXPIRED');

  // Too many wrong codes lock the code.
  await db.prepare("DELETE FROM app_otps WHERE phone = '9100000003'").run();
  const second = await sendOtp(d);
  const bad = second.json.devOtp === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) assert.equal((await verify(d, bad)).json.error.code, 'OTP_INVALID');
  assert.equal((await verify(d, second.json.devOtp)).json.error.code, 'OTP_LOCKED');
  assert.equal((await sendOtp(d)).json.error.code, 'OTP_TOO_SOON', 'codes cannot be requested in a rapid loop');

  // A request in progress blocks the OTP and the deletion.
  await db.prepare("DELETE FROM app_otps WHERE phone = '9100000003'").run();
  const rid = (await sos(d.token, 'del-ref-2')).json.id;
  const blocked = await sendOtp(d);
  assert.deepEqual([blocked.status, blocked.json.error.code], [409, 'ACTIVE_REQUEST']);

  // Even with a verified code, a request that started afterwards still blocks the final step.
  assert.equal((await app('POST', `/requests/${rid}/cancel`, { token: d.token })).status, 200);
  const ok = await sendOtp(d);
  assert.equal((await verify(d, ok.json.devOtp)).status, 200);
  await sos(d.token, 'del-ref-3');
  assert.equal((await confirm(d)).json.error.code, 'ACTIVE_REQUEST');
  assert.equal((await app('GET', '/drivers/me', { token: d.token })).status, 200, 'the account is untouched');
  assert.equal((await db.prepare('SELECT deleted_at FROM users WHERE id = ?').get(d.id)).deleted_at, null);
});
