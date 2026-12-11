// Driver email codes through Supabase Auth: /auth/email/supabase/start and /finish.
// A stand-in Supabase answers GET /auth/v1/user for the tokens it knows, like the real one.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, getDb } = ctx;

// token -> the user Supabase would return for it
const users = new Map();
const seen = [];
const fake = createServer((req, res) => {
  const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
  seen.push({ path: req.url, apikey: req.headers.apikey });
  if (req.url === '/auth/v1/user' && users.has(token)) {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(users.get(token)));
  } else res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ code: 401, msg: 'invalid JWT' }));
}).listen(0, '127.0.0.1');
await new Promise((r) => fake.once('listening', r));
after(() => fake.close());
// Set after the app has loaded, so file storage stays on the local test folder.
process.env.SUPABASE_URL = `http://127.0.0.1:${fake.address().port}/`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_only';

const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });
const form = (phone, email) => ({ fullName: 'Supa Driver', phone, email, address: 'Belapur', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'en' });
let n = 0;
/** A token for which Supabase reports this email (confirmed unless said otherwise). */
function tokenFor(email, { confirmed = true } = {}) {
  const token = `test-access-token-${++n}-${'x'.repeat(30)}`;
  users.set(token, { id: `u${n}`, aud: 'authenticated', email, email_confirmed_at: confirmed ? new Date().toISOString() : null });
  return token;
}
const start = (body) => app('POST', '/auth/email/supabase/start', { body });
const finish = (accessToken, purpose = 'LOGIN') => app('POST', '/auth/email/supabase/finish', { body: { accessToken, purpose } });

test('register: the form is checked and kept, Supabase confirms the email, the account is created once', async () => {
  const email = 'supa.driver@example.com';
  const s = await start({ purpose: 'REGISTER', ...form('9051100001', 'Supa.Driver@Example.com') });
  assert.equal(s.status, 200);
  assert.equal(s.json.channel, 'supabase');
  assert.equal(JSON.stringify(s.json).match(/\d{6}/), null, 'no code from this server');

  const f = await finish(tokenFor(email), 'REGISTER');
  assert.equal(f.status, 200);
  assert.equal(f.json.isNewUser, true);
  const me = await app('GET', '/drivers/me', { token: f.json.accessToken });
  assert.deepEqual([me.status, me.json.fullName, me.json.phone, me.json.email], [200, 'Supa Driver', '9051100001', email]);
  assert.ok((await getDb().prepare('SELECT email_verified_at FROM users WHERE email = ?').get(email)).email_verified_at);
  assert.equal(seen.at(-1).apikey, 'sb_secret_test_only', 'checked with the server key, never sent to the app');

  assert.equal((await finish(tokenFor(email), 'REGISTER')).json.error.code, 'REGISTRATION_MISSING', 'the kept form is used once');
  const dupPhone = await start({ purpose: 'REGISTER', ...form('9051100001', 'other@example.com') });
  assert.equal(dupPhone.status, 409);
  const dupEmail = await start({ purpose: 'REGISTER', ...form('9051100002', email) });
  assert.equal(dupEmail.status, 409);
  assert.equal((await start({ purpose: 'REGISTER', ...form('123', 'bad') })).status, 400);
});

test('login: only an existing account; Supabase decides which email it is', async () => {
  const email = 'supa.driver@example.com';
  const missing = await start({ purpose: 'LOGIN', email: 'nobody@example.com' });
  assert.equal(missing.json.error.code, 'USER_NOT_FOUND', 'clear answer before any email is sent');
  assert.equal((await start({ purpose: 'LOGIN', email })).json.channel, 'supabase');
  const ok = await finish(tokenFor(email));
  assert.equal(ok.status, 200);
  assert.equal(ok.json.isNewUser, false);
  assert.equal((await app('GET', '/drivers/me', { token: ok.json.accessToken })).json.email, email);
  // A confirmed Supabase token for an email with no SaarthiMitra account opens nothing.
  assert.equal((await finish(tokenFor('stranger@example.com'))).json.error.code, 'USER_NOT_FOUND');
});

test('tokens Supabase does not vouch for are refused', async () => {
  assert.equal((await finish('not-a-real-token-but-long-enough-xx')).json.error.code, 'EMAIL_NOT_CONFIRMED');
  assert.equal((await finish(tokenFor('supa.driver@example.com', { confirmed: false }))).json.error.code, 'EMAIL_NOT_CONFIRMED', 'email not confirmed in Supabase');
  assert.equal((await finish('')).json.error.code, 'EMAIL_NOT_CONFIRMED');
  assert.equal((await finish(undefined)).status, 401);
});

test('an account staff gave an email (phone-registered driver) logs in through Supabase', async () => {
  const r = await app('POST', '/auth/register', { body: { fullName: 'Phone Only', phone: '9051100010', address: 'Belapur', state: 'Maharashtra', city: 'Pune', preferredLanguage: 'en' } });
  const v = await app('POST', '/auth/verify-otp', { body: { phone: '9051100010', otp: r.json.devOtp, purpose: 'REGISTER' } });
  const id = Number(v.json.userId);
  await getDb().prepare('UPDATE users SET email = ? WHERE id = ?').run('phone.only@example.com', id);
  const ok = await finish(tokenFor('phone.only@example.com'));
  assert.deepEqual([ok.status, Number(ok.json.userId)], [200, id], 'the same account');
});

test('without Supabase settings the routes say so; demo-listed emails still use the demo password', async () => {
  process.env.SM_DEMO_PASSWORD = 'Demo-Drive-2026';
  process.env.SM_DEMO_LOGIN_EMAILS = 'demo.supa@example.com';
  assert.equal((await start({ purpose: 'REGISTER', ...form('9051100020', 'demo.supa@example.com') })).json.channel, 'demo');
  delete process.env.SM_DEMO_PASSWORD;
  delete process.env.SM_DEMO_LOGIN_EMAILS;
  const saved = process.env.SUPABASE_URL;
  delete process.env.SUPABASE_URL;
  try {
    assert.equal((await start({ purpose: 'LOGIN', email: 'supa.driver@example.com' })).json.error.code, 'EMAIL_NOT_CONFIGURED');
    assert.equal((await finish(tokenFor('supa.driver@example.com'))).json.error.code, 'EMAIL_NOT_CONFIGURED');
  } finally { process.env.SUPABASE_URL = saved; }
});

test('local test setup: public settings only (SUPABASE_AUTH_URL + SUPABASE_PUBLISHABLE_KEY) also work', async () => {
  const url = process.env.SUPABASE_URL;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_AUTH_URL = url;
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_only';
  try {
    const ok = await finish(tokenFor('supa.driver@example.com'));
    assert.equal(ok.status, 200);
    assert.equal(seen.at(-1).apikey, 'sb_publishable_test_only');
  } finally {
    delete process.env.SUPABASE_AUTH_URL;
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    process.env.SUPABASE_URL = url;
    process.env.SUPABASE_SERVICE_ROLE_KEY = secret;
  }
});
