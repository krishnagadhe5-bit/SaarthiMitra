// Driver login and registration with a code sent by email. A stand-in sender captures the messages,
// so no real email leaves the machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const ctx = await setup();
// Imported after setup(), which points the database at a throwaway folder: loading it earlier would use data/pg.
const { setMailSender } = await import('../src/lib/email.js');
const { call, getDb } = ctx;
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });

const mails = [];
let mailDown = false;
const send = async (m) => {
  if (mailDown) throw new Error('down');
  mails.push(m);
};
setMailSender(send);
const codeFor = (email) => /\b(\d{6})\b/.exec(mails.filter((m) => m.to === email).at(-1).text)[1];
const wrongCode = (c) => (c === '000000' ? '111111' : '000000');
// Stands in for waiting out the resend cooldown.
const cooledDown = (email) => getDb().prepare('UPDATE app_email_codes SET sent_at = ? WHERE email = ?').run(new Date(Date.now() - 61000).toISOString(), email);

const form = (phone, email, fullName = 'Email Driver') => ({ fullName, phone, email, address: '12 Market Road', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'en' });
const register = (body) => app('POST', '/auth/email/register', { body });
const sendCode = (email, purpose = 'LOGIN') => app('POST', '/auth/email/send-code', { body: { email, purpose } });
const verify = (email, code, purpose = 'LOGIN') => app('POST', '/auth/email/verify', { body: { email, code, purpose } });
const errorOf = (r) => [r.status, r.json.error?.code];

test('register with an email code, then log in with another', async () => {
  const email = 'new@example.test';
  const reg = await register(form('9200000001', 'New@Example.test'));
  assert.equal(reg.status, 200);
  assert.equal(reg.json.resendAfterSeconds, 60);
  assert.ok(!('devOtp' in reg.json), 'the code is never returned to the app');
  assert.ok(!JSON.stringify(reg.json).includes(codeFor(email)));
  assert.equal(await getDb().prepare('SELECT id FROM users WHERE email = ?').get(email), undefined, 'no account before the code is checked');

  assert.deepEqual(errorOf(await verify(email, wrongCode(codeFor(email)), 'REGISTER')), [400, 'OTP_INVALID']);
  assert.deepEqual(errorOf(await verify(email, codeFor(email), 'LOGIN')), [400, 'OTP_MISSING'], 'a registration code does not log in');
  const done = await verify(email, codeFor(email), 'REGISTER');
  assert.equal(done.status, 200);
  assert.equal(done.json.isNewUser, true);
  const user = await getDb().prepare('SELECT * FROM users WHERE email = ?').get(email);
  assert.ok(user.email_verified_at);
  assert.equal(user.phone, '+91 92000 00001');
  assert.deepEqual(errorOf(await verify(email, codeFor(email), 'REGISTER')), [400, 'OTP_MISSING'], 'a code works once');

  await cooledDown(email);
  assert.equal((await sendCode(email)).status, 200);
  assert.deepEqual(errorOf(await sendCode(email)), [429, 'OTP_COOLDOWN']);
  const login = await verify(email, codeFor(email));
  assert.equal(login.status, 200);
  assert.equal(login.json.userId, done.json.userId, 'same account, no duplicate');
  const me = await app('GET', '/drivers/me', { token: login.json.accessToken });
  assert.equal(me.json.email, email);

  // The login email cannot be swapped; saving the profile with it unchanged still works.
  const token = login.json.accessToken;
  assert.equal((await app('PUT', '/drivers/me', { token, body: { email: 'other@example.test' } })).status, 400);
  assert.equal((await app('PUT', '/drivers/me', { token, body: { email: 'NEW@example.test', city: 'Nashik' } })).status, 200);

  assert.deepEqual(errorOf(await register(form('9200000009', email))), [409, 'ALREADY_REGISTERED']);
  assert.deepEqual(errorOf(await register(form('9200000001', 'fresh@example.test'))), [409, 'ALREADY_REGISTERED']);

  assert.equal((await app('POST', '/auth/refresh', { body: { refreshToken: login.json.refreshToken } })).status, 200);
});

test('expired codes, attempt limit, hourly limit, bad input and a failing mail service', async () => {
  assert.deepEqual(errorOf(await sendCode('not-an-email')), [400, 'VALIDATION_ERROR']);
  assert.deepEqual(errorOf(await sendCode('nobody@example.test')), [404, 'USER_NOT_FOUND']);

  const email = 'limits@example.test';
  assert.equal((await register(form('9200000002', email))).status, 200);
  await getDb().prepare('UPDATE app_email_codes SET expires_at = ? WHERE email = ?').run(new Date(Date.now() - 1000).toISOString(), email);
  assert.deepEqual(errorOf(await verify(email, codeFor(email), 'REGISTER')), [400, 'OTP_EXPIRED']);

  await cooledDown(email);
  assert.equal((await sendCode(email, 'REGISTER')).status, 200);
  const code = codeFor(email);
  for (let i = 0; i < 5; i += 1) assert.equal((await verify(email, wrongCode(code), 'REGISTER')).json.error.code, 'OTP_INVALID');
  assert.deepEqual(errorOf(await verify(email, code, 'REGISTER')), [429, 'OTP_LOCKED'], 'even the right code is refused');

  for (let i = 0; i < 3; i += 1) {
    await cooledDown(email);
    assert.equal((await sendCode(email, 'REGISTER')).status, 200);
  }
  await cooledDown(email);
  assert.deepEqual(errorOf(await sendCode(email, 'REGISTER')), [429, 'OTP_RATE_LIMIT']);

  mailDown = true;
  assert.deepEqual(errorOf(await register(form('9200000003', 'down@example.test'))), [502, 'EMAIL_SEND_FAILED']);
  mailDown = false;
  assert.equal((await register(form('9200000003', 'down@example.test'))).status, 200, 'can retry at once after a failure');

  setMailSender(null);
  assert.deepEqual(errorOf(await register(form('9200000004', 'off@example.test'))), [503, 'EMAIL_NOT_CONFIGURED']);
  setMailSender(send);
});

test('demo codes: only when switched on, without email set up, outside production', async () => {
  const email = 'demo@example.test';
  setMailSender(null);
  const saved = { key: process.env.BREVO_API_KEY, from: process.env.MAIL_FROM, env: process.env.NODE_ENV };
  delete process.env.BREVO_API_KEY;
  delete process.env.MAIL_FROM;
  process.env.SM_DEMO_EMAIL_CODE = 'on';
  try {
    process.env.NODE_ENV = 'production';
    assert.deepEqual(errorOf(await register(form('9200000030', email))), [503, 'EMAIL_NOT_CONFIGURED']);
    process.env.NODE_ENV = '';
    const reg = await register(form('9200000030', email));
    assert.equal(reg.status, 200);
    assert.equal(reg.json.sent, false);
    assert.equal((await verify(email, reg.json.devOtp, 'REGISTER')).status, 200);
    setMailSender(send);
    await cooledDown(email);
    assert.ok(!('devOtp' in (await sendCode(email)).json), 'a working email service wins over the test setting');
  } finally {
    delete process.env.SM_DEMO_EMAIL_CODE;
    for (const [name, value] of [['BREVO_API_KEY', saved.key], ['MAIL_FROM', saved.from], ['NODE_ENV', saved.env]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    setMailSender(send);
  }
});

test('existing phone accounts: saved email works once verified; shared or missing email does not', async () => {
  const add = (phone, email) => getDb().prepare('INSERT INTO users (name, email, phone, registered_at) VALUES (?,?,?,?) RETURNING id')
    .run('Old Driver', email, phone, new Date().toISOString());
  const id = Number((await add('+91 92000 00010', 'Old.Driver@example.test')).lastInsertRowid);
  await add('+91 92000 00011', 'shared@example.test');
  await add('+91 92000 00012', 'shared@example.test');

  assert.equal((await sendCode('old.driver@example.test')).status, 200);
  const login = await verify('old.driver@example.test', codeFor('old.driver@example.test'));
  assert.equal(login.status, 200);
  assert.equal(Number(login.json.userId), id);
  assert.equal(login.json.isNewUser, false);
  assert.ok((await getDb().prepare('SELECT email_verified_at FROM users WHERE id = ?').get(id)).email_verified_at);

  assert.deepEqual(errorOf(await sendCode('shared@example.test')), [409, 'EMAIL_SHARED']);
});

test('delete account sends its code by email, and phone login can be switched off', async () => {
  const email = 'delete@example.test';
  await register(form('9200000020', email));
  const reg = await verify(email, codeFor(email), 'REGISTER');
  const token = reg.json.accessToken;

  await cooledDown(email);
  const sent = await app('POST', '/drivers/me/deletion/otp', { token });
  assert.equal(sent.status, 200);
  assert.equal(sent.json.channel, 'email');
  assert.ok(!('devOtp' in sent.json));
  assert.equal((await app('POST', '/drivers/me/deletion/confirm', { token, body: { confirm: true } })).status, 403);
  assert.equal((await app('POST', '/drivers/me/deletion/verify', { token, body: { otp: codeFor(email) } })).status, 200);
  assert.equal((await app('POST', '/drivers/me/deletion/confirm', { token, body: { confirm: true } })).status, 200);
  assert.equal(await getDb().prepare('SELECT id FROM app_email_codes WHERE email = ?').get(email), undefined);
  assert.deepEqual(errorOf(await sendCode(email)), [404, 'USER_NOT_FOUND']);

  process.env.SM_DRIVER_PHONE_LOGIN = 'off';
  try {
    for (const path of ['/auth/register', '/auth/send-otp', '/auth/verify-otp']) {
      assert.deepEqual(errorOf(await app('POST', path, { body: { phone: '9200000010' } })), [403, 'PHONE_LOGIN_DISABLED']);
    }
  } finally {
    delete process.env.SM_DRIVER_PHONE_LOGIN;
  }
});
