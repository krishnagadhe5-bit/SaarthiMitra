// Demo login: listed emails sign in with a demo password instead of an emailed code (lib/demoLogin.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { getDb } = ctx;
const { setMailSender } = await import('../src/lib/email.js');
const { demoLoginStatus } = await import('../src/lib/demoLogin.js');

const app = (method, path, opts = {}) => ctx.call(method, `/v1${path}`, { csrf: false, ...opts });
const mails = [];
setMailSender(async (m) => { mails.push(m); });
const PASSWORD = 'Demo-Drive-2026';
const form = (phone, email) => ({ fullName: 'Demo Driver', phone, email, address: 'Belapur', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'en' });
const register = (body) => app('POST', '/auth/email/register', { body });
const sendCode = (email, purpose = 'LOGIN') => app('POST', '/auth/email/send-code', { body: { email, purpose } });
const verify = (email, code, purpose = 'LOGIN') => app('POST', '/auth/email/verify', { body: { email, code, purpose } });
function setDemo(password, emails) {
  if (password === undefined) delete process.env.SM_DEMO_PASSWORD; else process.env.SM_DEMO_PASSWORD = password;
  if (emails === undefined) delete process.env.SM_DEMO_LOGIN_EMAILS; else process.env.SM_DEMO_LOGIN_EMAILS = emails;
}

test('off unless a long enough password and a list of emails are both set', async () => {
  setDemo(undefined, undefined);
  assert.equal(demoLoginStatus(), 'off');
  setDemo('short', 'a@example.com');
  assert.match(demoLoginStatus(), /at least 8 characters/);
  setDemo(PASSWORD, '');
  assert.match(demoLoginStatus(), /lists no email/);
  setDemo(undefined, 'off.demo@example.com');
  const r = await register(form('9031100001', 'off.demo@example.com'));
  assert.equal(r.json.channel, 'email', 'without the password the normal emailed code is used');
  assert.equal(mails.at(-1).to, 'off.demo@example.com');
});

test('a listed email registers and logs in with the demo password; no email is sent; the dashboard loads', async () => {
  setDemo(PASSWORD, ' Demo.Driver@Example.com , other.demo@example.com');
  assert.match(demoLoginStatus(), /ON for 2 listed email/);
  const before = mails.length;
  const reg = await register(form('9031100010', 'demo.driver@example.com'));
  assert.equal(reg.status, 200);
  assert.equal(reg.json.channel, 'demo');
  assert.equal(mails.length, before, 'no email sent');
  assert.equal(JSON.stringify(reg.json).includes(PASSWORD), false);

  const wrong = await verify('demo.driver@example.com', 'not-the-password', 'REGISTER');
  assert.equal(wrong.json.error.code, 'OTP_INVALID');
  assert.equal(JSON.stringify(wrong.json).includes(PASSWORD), false);
  const ok = await verify('demo.driver@example.com', PASSWORD, 'REGISTER');
  assert.equal(ok.status, 200);
  assert.equal(ok.json.isNewUser, true);
  const me = await app('GET', '/drivers/me', { token: ok.json.accessToken });
  assert.deepEqual([me.status, me.json.fullName, me.json.email], [200, 'Demo Driver', 'demo.driver@example.com']);

  const send = await sendCode('Demo.Driver@example.com');
  assert.equal(send.json.channel, 'demo');
  const login = await verify('demo.driver@example.com', PASSWORD);
  assert.equal(login.status, 200);
  assert.equal(login.json.isNewUser, false);
  assert.equal((await app('GET', '/trucks', { token: login.json.accessToken })).status, 200);
  assert.equal(mails.length, before, 'still no email');
});

test('the demo password never opens an email that is not listed', async () => {
  setDemo(PASSWORD, 'demo.driver@example.com');
  assert.equal((await register(form('9031100020', 'real.driver@example.com'))).json.channel, 'email', 'a real driver gets an emailed code');
  const tried = await verify('real.driver@example.com', PASSWORD, 'REGISTER');
  assert.equal(tried.status, 400);
  assert.equal(tried.json.error.code, 'VALIDATION_ERROR', 'only a 6-digit code is accepted for it');
  // An email removed from the list stops working at once, even mid sign-in.
  await sendCode('demo.driver@example.com');
  setDemo(PASSWORD, 'someone.else@example.com');
  assert.notEqual((await verify('demo.driver@example.com', PASSWORD)).status, 200);
});

test('wrong passwords are limited: 5 tries per attempt, 5 attempts per hour', async () => {
  setDemo(PASSWORD, 'limit.demo@example.com');
  await register(form('9031100030', 'limit.demo@example.com'));
  for (let i = 0; i < 5; i++) assert.equal((await verify('limit.demo@example.com', `wrong-${i}`, 'REGISTER')).json.error.code, 'OTP_INVALID');
  assert.equal((await verify('limit.demo@example.com', PASSWORD, 'REGISTER')).json.error.code, 'OTP_LOCKED', 'even the right password after 5 wrong tries');
  for (let i = 0; i < 4; i++) assert.equal((await register(form('9031100030', 'limit.demo@example.com'))).status, 200);
  assert.equal((await register(form('9031100030', 'limit.demo@example.com'))).json.error.code, 'OTP_RATE_LIMIT');
  await getDb().prepare('UPDATE app_email_codes SET expires_at = ? WHERE email = ?').run(new Date(Date.now() - 1000).toISOString(), 'limit.demo@example.com');
  setDemo(undefined, undefined);
});
