// Regression tests for two security fixes:
//  1. Login codes (OTP) are never returned by the API in production, never logged, and cannot be guessed
//     around the attempt limits. Production does not start without an SMS provider.
//  2. Mechanic photos and government ID documents are never returned as file content: the account JSON keeps
//     only references to private files, and the app gets short-lived signed links to its own files only.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const uploads = mkdtempSync(join(tmpdir(), 'sm-admin-uploads-'));
process.env.SM_UPLOAD_DIR = uploads;
for (const k of ['NODE_ENV', 'RENDER', 'SM_SMS_PROVIDER', 'MSG91_AUTH_KEY', 'MSG91_TEMPLATE_ID', 'SM_ALLOW_START_WITHOUT_SMS']) delete process.env[k];
after(() => rmSync(uploads, { recursive: true, force: true }));

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, login, getDb } = ctx;
const { setSmsSender, assertSmsReady } = await import('../src/lib/sms.js');
const { runMigrations } = await import('../src/db/migrations.js');
const { migrateMechanicMedia } = await import('../src/lib/mechanicMedia.js');
const { linkQuery } = await import('../src/lib/signedLinks.js');

const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const B64 = PNG_BYTES.toString('base64');
const PNG = `data:image/png;base64,${B64}`;
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });

/** Runs fn as the production server would (NODE_ENV=production), then restores the environment. */
async function asProduction(fn, extra = {}) {
  const keys = ['NODE_ENV', ...Object.keys(extra)];
  const before = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  process.env.NODE_ENV = 'production';
  Object.assign(process.env, extra);
  try { return await fn(); } finally {
    for (const k of keys) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; }
  }
}
/** Stands in for MSG91: records the codes "sent", so the test can type them like a phone owner would. */
function smsRecorder() {
  const sent = [];
  setSmsSender(async (phone, code) => { sent.push({ phone, code }); });
  return { sent, last: (phone) => [...sent].reverse().find((s) => s.phone === phone)?.code, stop: () => setSmsSender(null) };
}
/** Everything written to the console while fn runs. */
async function captureLogs(fn) {
  const lines = [];
  const orig = {};
  for (const level of ['log', 'info', 'warn', 'error']) {
    orig[level] = console[level];
    console[level] = (...args) => lines.push(args.map(String).join(' '));
  }
  try { await fn(); } finally { Object.assign(console, orig); }
  return lines.join('\n');
}
const ageOtp = (phone, seconds) => getDb().prepare('UPDATE app_otps SET sent_at = ? WHERE phone = ?').run(new Date(Date.now() - seconds * 1000).toISOString(), phone);

/* ============================ 1. OTP ============================ */

test('production refuses to start without an SMS provider; Render counts as production', () => {
  assert.match(assertSmsReady(), /development/);
  return asProduction(async () => {
    assert.throws(() => assertSmsReady(), /No SMS provider is configured for production/);
    process.env.SM_ALLOW_START_WITHOUT_SMS = '1';
    assert.match(assertSmsReady(), /login by phone code .* is switched off/);
    delete process.env.SM_ALLOW_START_WITHOUT_SMS;
    process.env.SM_SMS_PROVIDER = 'msg91';
    assert.throws(() => assertSmsReady(), /MSG91_AUTH_KEY and MSG91_TEMPLATE_ID/);
    process.env.MSG91_AUTH_KEY = 'k';
    process.env.MSG91_TEMPLATE_ID = 't';
    assert.equal(assertSmsReady(), 'MSG91');
    process.env.SM_SMS_PROVIDER = 'twilio';
    assert.throws(() => assertSmsReady(), /not supported/);
    for (const k of ['SM_SMS_PROVIDER', 'MSG91_AUTH_KEY', 'MSG91_TEMPLATE_ID']) delete process.env[k];
  }).then(() => {
    process.env.RENDER = 'true';
    try { assert.throws(() => assertSmsReady(), /No SMS provider/, 'a missing NODE_ENV on Render is still production'); } finally { delete process.env.RENDER; }
  });
});

test('production without SMS (started on purpose): app login is off and no code is ever returned', async () => {
  await asProduction(async () => {
    const reg = await app('POST', '/auth/register', { body: { fullName: 'Nobody', phone: '9866600001', address: '12 Road', state: 'Maharashtra', city: 'Pune' } });
    assert.equal(reg.status, 503);
    assert.equal(reg.json.error.code, 'SMS_UNAVAILABLE');
    const m = await app('POST', '/mechanic/otp/send', { body: { mobile: '9866600002' } });
    assert.equal(m.status, 503);
    for (const r of [reg, m]) assert.doesNotMatch(JSON.stringify(r.json), /\d{6}/, 'no six-digit code anywhere');
    assert.equal((await app('GET', '/auth/config')).json.otpMode, 'unavailable');
  }, { SM_ALLOW_START_WITHOUT_SMS: '1' });
});

test('production with SMS: responses and logs never contain the code; the phone owner can sign in with it', async () => {
  const sms = smsRecorder();
  try {
    let driverToken;
    const logs = await captureLogs(() => asProduction(async () => {
      const phone = '9866600010';
      const reg = await app('POST', '/auth/register', { body: { fullName: 'Prod Driver', phone, address: '12 Road', state: 'Maharashtra', city: 'Pune' } });
      assert.equal(reg.status, 200);
      const code = sms.last(phone);
      assert.match(code, /^\d{6}$/, 'the code went to the SMS provider');
      assert.equal('devOtp' in reg.json, false);
      assert.equal(JSON.stringify(reg.json).includes(code), false, 'the code is not in the response');
      assert.deepEqual([reg.json.sent, reg.json.smsDelivered], [true, true]);
      const v = await app('POST', '/auth/verify-otp', { body: { phone, otp: code, purpose: 'REGISTER' } });
      assert.equal(v.status, 200);
      driverToken = v.json.accessToken;

      const mobile = '9866600011';
      const sent = await app('POST', '/mechanic/otp/send', { body: { mobile } });
      assert.deepEqual(sent.json, {}, 'no demoCode for mechanics either');
      assert.equal((await app('POST', '/mechanic/otp/verify', { body: { mobile, code: sms.last(mobile) } })).status, 200);
      assert.equal((await app('GET', '/auth/config')).json.otpMode, 'sms');

      // Login of an existing driver, a second time.
      await ageOtp(phone, 60);
      const again = await app('POST', '/auth/send-otp', { body: { phone, purpose: 'LOGIN' } });
      assert.equal(JSON.stringify(again.json).includes(sms.last(phone)), false);
    }));
    assert.ok(driverToken);
    for (const { code } of sms.sent) assert.equal(logs.includes(code), false, 'no code in the logs');
  } finally { sms.stop(); }
});

test('an SMS that cannot be sent: clear error, the code is withdrawn, and the failure log has no code', async () => {
  let code;
  setSmsSender(async (_p, c) => { code = c; throw new Error('provider down'); });
  try {
    const logs = await captureLogs(() => asProduction(async () => {
      const r = await app('POST', '/mechanic/otp/send', { body: { mobile: '9866600020' } });
      assert.equal(r.status, 502);
      assert.equal(r.json.error.code, 'SMS_FAILED');
    }));
    assert.match(logs, /could not send a login code to ••••0020/);
    assert.equal(logs.includes(code), false);
    setSmsSender(async () => {});
    const v = await app('POST', '/mechanic/otp/verify', { body: { mobile: '9866600020', code } });
    assert.notEqual(v.status, 200, 'the code that was never delivered does not work');
  } finally { setSmsSender(null); }
});

test('MSG91 request: auth key in a header, the code only in the JSON body (never in the URL); a refusal is an error', async () => {
  const { createServer } = await import('node:http');
  const seen = [];
  let answer = { status: 200, body: { type: 'success', message: 'queued' } };
  const fake = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ url: req.url, method: req.method, key: req.headers.authkey, body: JSON.parse(body) });
      res.writeHead(answer.status, { 'content-type': 'application/json' }).end(JSON.stringify(answer.body));
    });
  }).listen(0, '127.0.0.1');
  await new Promise((r) => fake.once('listening', r));
  try {
    await asProduction(async () => {
      const mobile = '9866600050';
      const sent = await app('POST', '/mechanic/otp/send', { body: { mobile } });
      assert.equal(sent.status, 200);
      assert.deepEqual(sent.json, {});
      const [r] = seen;
      assert.equal(r.method, 'POST');
      assert.equal(r.key, 'test-auth-key');
      assert.equal(r.body.template_id, 'tmpl-1');
      assert.equal(r.body.recipients[0].mobiles, `91${mobile}`);
      const code = r.body.recipients[0].otp;
      assert.match(code, /^\d{6}$/);
      assert.equal(r.url.includes(code), false, 'the code is not in the URL');
      assert.equal((await app('POST', '/mechanic/otp/verify', { body: { mobile, code } })).status, 200, 'the code MSG91 delivers works');

      answer = { status: 200, body: { type: 'error', message: 'Invalid template' } };
      await ageOtp('9866600051', 60);
      const refused = await app('POST', '/mechanic/otp/send', { body: { mobile: '9866600051' } });
      assert.equal(refused.json.error.code, 'SMS_FAILED');
    }, { SM_SMS_PROVIDER: 'msg91', MSG91_AUTH_KEY: 'test-auth-key', MSG91_TEMPLATE_ID: 'tmpl-1', MSG91_FLOW_URL: `http://127.0.0.1:${fake.address().port}/api/v5/flow/` });
  } finally {
    fake.close();
  }
});

test('development keeps on-screen codes only while no SMS provider is set', async () => {
  const dev = await app('POST', '/mechanic/otp/send', { body: { mobile: '9866600030' } });
  assert.match(dev.json.demoCode, /^\d{6}$/);
  const sms = smsRecorder();
  try {
    const withSms = await app('POST', '/mechanic/otp/send', { body: { mobile: '9866600031' } });
    assert.deepEqual(withSms.json, {}, 'a configured provider means no on-screen code, even in development');
  } finally { sms.stop(); }
});

test('attempt limits: 5 tries per code, parallel guesses counted, expiry enforced, resending does not reset the hourly limit', async () => {
  const sms = smsRecorder();
  try {
    const mobile = '9866600040';
    const send = async () => { await ageOtp(mobile, 60); return app('POST', '/mechanic/otp/send', { body: { mobile } }); };
    const verify = (code) => app('POST', '/mechanic/otp/verify', { body: { mobile, code } });
    const wrong = () => { const c = sms.last(mobile); return c === '000000' ? '111111' : '000000'; };

    assert.equal((await app('POST', '/mechanic/otp/send', { body: { mobile } })).status, 200);
    // Ten guesses at once: only five are ever compared.
    const results = await Promise.all(Array.from({ length: 10 }, () => verify(wrong())));
    assert.equal(results.filter((r) => r.json?.error?.code === 'OTP_INVALID').length, 5);
    assert.equal((await getDb().prepare('SELECT attempts FROM app_otps WHERE phone = ?').get(mobile)).attempts, 5);
    assert.equal((await verify(sms.last(mobile))).status, 429, 'after five tries even the right code is refused');

    // A new code, but the hour's wrong tries add up: five more wrong tries lock the number.
    assert.equal((await send()).status, 200);
    for (let i = 0; i < 5; i++) await verify(wrong());
    assert.equal((await send()).json.error.code, 'OTP_LOCKED', 'no new code once 10 wrong tries were made this hour');
    assert.equal((await verify(sms.last(mobile))).status, 429);

    // At most five codes per hour.
    const other = '9866600041';
    for (let i = 0; i < 5; i++) { await ageOtp(other, 60); assert.equal((await app('POST', '/mechanic/otp/send', { body: { mobile: other } })).status, 200); }
    await ageOtp(other, 60);
    assert.equal((await app('POST', '/mechanic/otp/send', { body: { mobile: other } })).json.error.code, 'OTP_LOCKED');
    // After the hour, the number works again.
    await getDb().prepare('UPDATE app_otps SET window_started_at = ? WHERE phone = ?').run(new Date(Date.now() - 61 * 60000).toISOString(), other);
    assert.equal((await app('POST', '/mechanic/otp/send', { body: { mobile: other } })).status, 200);

    // Expired codes do not work.
    await getDb().prepare('UPDATE app_otps SET expires_at = ? WHERE phone = ?').run(new Date(Date.now() - 1000).toISOString(), other);
    const expired = await app('POST', '/mechanic/otp/verify', { body: { mobile: other, code: sms.last(other) } });
    assert.equal(expired.json.error.code, 'OTP_EXPIRED');

    // The resend wait applies to registration too (it used to be skipped there).
    const reg = { fullName: 'Rate Test', phone: '9866600042', address: '12 Road', state: 'Maharashtra', city: 'Pune' };
    assert.equal((await app('POST', '/auth/register', { body: reg })).status, 200);
    assert.equal((await app('POST', '/auth/register', { body: reg })).json.error.code, 'OTP_TOO_SOON');
  } finally { sms.stop(); }
});

/* ============================ 2. Mechanic documents ============================ */

async function mechanic(mobile, name) {
  const otp = await app('POST', '/mechanic/otp/send', { body: { mobile } });
  await app('POST', '/mechanic/otp/verify', { body: { mobile, code: otp.json.demoCode } });
  const reg = await app('POST', '/mechanic/register', { body: { personal: { fullName: name, photo: PNG, mobile, email: '', language: 'Hindi', experienceYears: '5', bio: '' } } });
  assert.equal(reg.status, 201);
  return { token: reg.json.token, id: Number(reg.json.mechanic.id), reg };
}
const patchBody = (mobile) => ({
  garage: { type: 'own', name: 'Secure Garage', address: 'Katraj Bypass, NH-48', city: 'Pune', district: 'Pune', state: 'Maharashtra', pin: '411046', location: { lat: 18.46, lng: 73.85 }, photos: [PNG, PNG], phone: mobile, staffCount: '2' },
  skills: { selected: ['engine'], experience: {}, vehicleTypes: ['Heavy truck'], tools: '', roadside: true, hasServiceVehicle: false },
  availability: { days: ['Mon'], from: '08:00', to: '20:00', emergency247: false, serviceAreas: 'Pune', maxDistanceKm: 30, available: true },
  documents: { idType: 'Aadhaar', idProof: { name: 'aadhaar.png', data: PNG }, certificates: [{ name: 'iti.png', data: PNG }] },
  bank: { holder: 'Secure Mechanic', upi: 'secure@upi' },
});
/** No response may carry file content: no data URL and no base64 of the uploaded image. */
const noFileContent = (json, what) => {
  const text = JSON.stringify(json);
  assert.equal(text.includes('data:image'), false, `${what}: data URL in the response`);
  assert.equal(text.includes(B64.slice(0, 40)), false, `${what}: base64 content in the response`);
};
const accountData = async (id) => (await getDb().prepare('SELECT data FROM mechanic_accounts WHERE id = ?').get(id)).data;
const fileCount = async (id) => (await getDb().prepare("SELECT COUNT(*) AS n FROM app_files WHERE actor_type = 'mechanic' AND actor_id = ?").get(id)).n;

test('no mechanic response contains photos or ID documents, and the stored JSON keeps none either', async () => {
  const mobile = '9877700001';
  const m = await mechanic(mobile, 'Secure Mechanic');
  noFileContent(m.reg.json, 'register');
  assert.match(m.reg.json.mechanic.personal.photo, /^http:\/\/127\.0\.0\.1:\d+\/api\/v1\/mechanic\/files\/[A-Za-z0-9_-]+\?e=\d+&s=/);

  const patched = await app('PATCH', '/mechanic/me', { token: m.token, body: { patch: patchBody(mobile), completedStep: 5 } });
  assert.equal(patched.status, 200);
  noFileContent(patched.json, 'update');
  const view = patched.json;
  assert.equal(view.garage.photos.length, 2);
  assert.equal(view.documents.idProof.name, 'aadhaar.png');
  assert.equal(view.bank.upi, 'secure@upi', 'the mechanic still sees their own payment details to edit them');
  noFileContent((await app('GET', '/mechanic/me', { token: m.token })).json, 'me');

  const stored = await accountData(m.id);
  assert.equal(stored.includes('data:'), false, 'no data URL left in mechanic_accounts.data');
  assert.equal(stored.includes(B64.slice(0, 40)), false);
  assert.equal(await fileCount(m.id), 5, 'photo, 2 garage photos, ID proof and certificate are private files');

  // The app sends back the links it received: the same files are kept, nothing is duplicated or lost.
  const roundTrip = await app('PATCH', '/mechanic/me', { token: m.token, body: { patch: { documents: view.documents, garage: view.garage, personal: view.personal } } });
  noFileContent(roundTrip.json, 'round trip');
  assert.equal(await fileCount(m.id), 5);
  assert.equal(roundTrip.json.documents.idProof.name, 'aadhaar.png');

  // Submission for review uses the stored files; staff still see the documents.
  const sub = await app('POST', '/mechanic/submit', { token: m.token });
  assert.equal(sub.status, 200);
  noFileContent(sub.json, 'submit');
  const mechanicId = (await getDb().prepare('SELECT mechanic_id FROM mechanic_accounts WHERE id = ?').get(m.id)).mechanic_id;
  const detail = (await call('GET', `/mechanics/${mechanicId}`, { cookie: await login('mechanic_manager') })).json;
  assert.deepEqual(detail.documents.map((d) => d.doc_type).sort(), ['certification', 'id_proof', 'workshop_photo', 'workshop_photo']);
  const idDoc = detail.documents.find((d) => d.doc_type === 'id_proof');
  const staffFile = await fetch(`${ctx.base}/mechanics/${mechanicId}/documents/${idDoc.id}/file`, { headers: { cookie: await login('mechanic_manager'), 'x-sm-admin': '1' } });
  assert.equal(staffFile.status, 200, 'staff who verify mechanics can open the ID');
  assert.equal((await call('GET', `/mechanics/${mechanicId}/documents/${idDoc.id}/file`, { cookie: await login('support_executive') })).status, 403, 'other staff roles cannot');

  // Approved: the remaining account responses are clean too.
  assert.equal((await call('POST', `/mechanics/${mechanicId}/verification`, { cookie: await login('mechanic_manager'), body: { action: 'approve' } })).status, 200);
  noFileContent((await app('POST', '/mechanic/availability', { token: m.token, body: { available: true } })).json, 'availability');
  await getDb().prepare("DELETE FROM app_otps WHERE phone = ?").run(mobile);
  const otp = await app('POST', '/mechanic/otp/send', { body: { mobile } });
  await app('POST', '/mechanic/otp/verify', { body: { mobile, code: otp.json.demoCode } });
  noFileContent((await app('POST', '/mechanic/login', { body: { mobile } })).json, 'login');

  // Replacing the ID after submission: the new file is used; the reviewed copy staff hold is not deleted.
  const idPath = (await getDb().prepare('SELECT file_path FROM mechanic_documents WHERE id = ?').get(idDoc.id)).file_path;
  await app('PATCH', '/mechanic/me', { token: m.token, body: { patch: { documents: { ...view.documents, idProof: { name: 'new.png', data: PNG } } } } });
  assert.ok(existsSync(join(uploads, idPath)), 'the document staff reviewed is still stored');
});

test('signed links: only the right file, only until they expire; a mechanic cannot claim another mechanic’s file', async () => {
  const a = await mechanic('9877700010', 'Owner Mechanic');
  const link = a.reg.json.mechanic.personal.photo;
  const ok = await fetch(link);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()), PNG_BYTES);
  assert.equal(ok.headers.get('cache-control'), 'private, no-store');

  const url = new URL(link);
  const fileId = url.pathname.split('/').pop();
  const raw = `${ctx.base}/v1/mechanic/files/${fileId}`;
  assert.equal((await fetch(raw)).status, 403, 'no signature');
  assert.equal((await fetch(`${raw}?e=${url.searchParams.get('e')}&s=${url.searchParams.get('s')}x`)).status, 403, 'changed signature');
  assert.equal((await fetch(`${raw}?e=${Number(url.searchParams.get('e')) + 60}&s=${url.searchParams.get('s')}`)).status, 403, 'changed expiry');
  assert.equal((await fetch(`${raw}?${linkQuery('mechanic-file', fileId, -10)}`)).status, 403, 'expired');
  assert.equal((await fetch(`${raw}?${linkQuery('other-scope', fileId)}`)).status, 403, 'a link made for something else');

  // Mechanic B sends A's link as their own photo: it is not accepted, and B gets no link to A's file.
  const b = await mechanic('9877700011', 'Other Mechanic');
  const before = await fileCount(b.id);
  const stolen = await app('PATCH', '/mechanic/me', { token: b.token, body: { patch: { personal: { ...b.reg.json.mechanic.personal, photo: link } } } });
  assert.equal(stolen.status, 200);
  assert.equal(stolen.json.personal.photo, undefined, "another mechanic's file is dropped");
  assert.equal(JSON.stringify(stolen.json).includes(fileId), false);
  assert.equal((await accountData(b.id)).includes(fileId), false);
  assert.equal(await fileCount(b.id), before - 1, "B's own replaced photo is removed, nothing of A's is added");
  assert.ok((await getDb().prepare('SELECT 1 FROM app_files WHERE id = ?').get(fileId)), "A's file is untouched");
});

test('accounts created before the fix: data URLs are moved to private files once, nothing is lost', async () => {
  const id = Number((await getDb().prepare(`INSERT INTO mechanic_accounts (mobile, data, progress, created_at) VALUES (?,?,5,?) RETURNING id`).run('9877700020', JSON.stringify({
    personal: { fullName: 'Legacy Mechanic', photo: PNG, mobile: '9877700020', email: '', language: 'Hindi', experienceYears: '4', bio: '' },
    garage: { type: 'own', name: 'Old', address: 'Old Road 12', city: 'Pune', district: 'Pune', state: 'MH', pin: '411001', photos: [PNG], phone: '9877700020', staffCount: '1' },
    skills: { selected: ['engine'], experience: {}, vehicleTypes: ['Truck'], tools: '', roadside: true, hasServiceVehicle: false },
    availability: { days: ['Mon'], from: '08:00', to: '20:00', emergency247: false, serviceAreas: 'Pune', maxDistanceKm: 30, available: false },
    documents: { idType: 'Aadhaar', idProof: { name: 'aadhaar.png', data: PNG }, certificates: [{ name: 'c.png', data: PNG }] },
    bank: { holder: 'L', upi: 'l@upi' }, settings: { notifyPush: true, notifySms: true, notifyEmail: false, notifySound: true },
  }), new Date().toISOString())).lastInsertRowid);

  const first = await migrateMechanicMedia();
  assert.ok(first.done >= 1 && first.failed === 0);
  const data = await accountData(id);
  assert.equal(data.includes('data:'), false);
  const parsed = JSON.parse(data);
  assert.match(parsed.personal.photo, /^file:/);
  assert.equal(parsed.documents.idProof.name, 'aadhaar.png');
  assert.match(parsed.documents.idProof.file, /^file:/);
  assert.equal(parsed.documents.certificates.length, 1);
  assert.equal(parsed.bank.upi, 'l@upi', 'everything else is unchanged');
  assert.equal(await fileCount(id), 4);
  assert.deepEqual(await migrateMechanicMedia(), { done: 0, failed: 0 }, 'running again changes nothing');
});

test('one-time migration ends every app session and withdraws pending codes, exactly once', async () => {
  const sms = smsRecorder();
  let token;
  try {
    const phone = '9866600090';
    await app('POST', '/auth/register', { body: { fullName: 'Session Driver', phone, address: '12 Road', state: 'Maharashtra', city: 'Pune' } });
    token = (await app('POST', '/auth/verify-otp', { body: { phone, otp: sms.last(phone), purpose: 'REGISTER' } })).json.accessToken;
  } finally { sms.stop(); }
  assert.equal((await app('GET', '/drivers/me', { token })).status, 200);
  const applied = await runMigrations();
  assert.equal(applied.length, 1);
  assert.match(applied[0], /^2026-12-09-end-app-sessions-after-otp-fix: ended \d+ app session/);
  assert.equal((await app('GET', '/drivers/me', { token })).status, 401, 'the old session no longer works');
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM app_sessions').get()).n, 0);
  assert.deepEqual(await runMigrations(), [], 'never runs twice');
  // Signing in again works normally.
  const d = await app('POST', '/auth/send-otp', { body: { phone: '9866600090', purpose: 'LOGIN' } });
  assert.equal((await app('POST', '/auth/verify-otp', { body: { phone: '9866600090', otp: d.json.devOtp, purpose: 'LOGIN' } })).status, 200);
});
