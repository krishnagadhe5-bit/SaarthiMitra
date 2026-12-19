// Mechanic sign-in with an email code checked by Supabase Auth: /mechanic/auth/email/start, /finish and
// /mechanic/register with an access token. A stand-in Supabase answers GET /auth/v1/user like the real one.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const uploads = mkdtempSync(join(tmpdir(), 'sm-admin-uploads-'));
process.env.SM_UPLOAD_DIR = uploads;
after(() => rmSync(uploads, { recursive: true, force: true }));

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, getDb } = ctx;

const users = new Map();
const fake = createServer((req, res) => {
  const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
  if (req.url === '/auth/v1/user' && users.has(token)) {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(users.get(token)));
  } else res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ code: 401, msg: 'invalid JWT' }));
}).listen(0, '127.0.0.1');
await new Promise((r) => fake.once('listening', r));
after(() => fake.close());
// Set after the app has loaded, so file storage stays on the local test folder.
process.env.SUPABASE_AUTH_URL = `http://127.0.0.1:${fake.address().port}`;
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_only';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });
const personal = (mobile, email, fullName = 'Email Mechanic') => ({ fullName, photo: PNG, mobile, email, language: 'Marathi', experienceYears: '5', bio: '' });
let n = 0;
function tokenFor(email, { confirmed = true } = {}) {
  const token = `test-access-token-${++n}-${'x'.repeat(30)}`;
  users.set(token, { id: `u${n}`, aud: 'authenticated', email, email_confirmed_at: confirmed ? new Date().toISOString() : null });
  return token;
}
const start = (body) => app('POST', '/mechanic/auth/email/start', { body });
const finish = (accessToken) => app('POST', '/mechanic/auth/email/finish', { body: { accessToken } });
const register = (p, accessToken) => app('POST', '/mechanic/register', { body: { personal: p, accessToken } });

test('register: checked before the code is sent, then created with the email Supabase confirmed', async () => {
  const email = 'email.mech@example.com';
  const s = await start({ purpose: 'REGISTER', email: 'Email.Mech@Example.com', mobile: '9077700001' });
  assert.deepEqual([s.status, s.json.channel], [200, 'supabase']);
  assert.equal(JSON.stringify(s.json).match(/\d{6}/), null, 'no code from this server');

  // The email typed in the form does not matter: the account gets the one Supabase confirmed.
  const r = await register(personal('9077700001', 'typed@elsewhere.com'), tokenFor(email));
  assert.equal(r.status, 201);
  assert.equal(r.json.mechanic.personal.email, email);
  assert.equal((await getDb().prepare('SELECT email FROM mechanic_accounts WHERE mobile = ?').get('9077700001')).email, email);
  assert.equal((await app('GET', '/mechanic/me', { token: r.json.token })).json.status, 'profile_incomplete');

  // The sign-in email cannot be changed from the profile.
  await app('PATCH', '/mechanic/me', { token: r.json.token, body: { patch: { personal: personal('9077700001', 'other@example.com') } } });
  assert.equal((await app('GET', '/mechanic/me', { token: r.json.token })).json.personal.email, email);

  assert.equal((await start({ purpose: 'REGISTER', email, mobile: '9077700002' })).json.error.code, 'ALREADY_REGISTERED', 'email taken');
  assert.equal((await start({ purpose: 'REGISTER', email: 'new.one@example.com', mobile: '9077700001' })).json.error.code, 'ALREADY_REGISTERED', 'mobile taken');
  assert.equal((await register(personal('9077700002', email), tokenFor(email))).status, 409, 'one account per email');
  assert.equal((await register(personal('9077700001', 'x@example.com'), tokenFor('x@example.com'))).status, 409, 'one account per mobile');
  assert.equal((await start({ purpose: 'REGISTER', email: 'bad' })).status, 400);
  assert.equal((await start({ purpose: 'REGISTER', email: 'ok@example.com', mobile: '123' })).status, 400);
});

test('register: tokens Supabase does not vouch for create nothing', async () => {
  assert.equal((await register(personal('9077700010', 'a@example.com'), tokenFor('a@example.com', { confirmed: false }))).json.error.code, 'EMAIL_NOT_CONFIRMED');
  assert.equal((await register(personal('9077700010', 'a@example.com'), 'not-a-real-token-but-long-enough-xx')).json.error.code, 'EMAIL_NOT_CONFIRMED');
  assert.equal((await register(personal('9077700010', 'a@example.com'), '')).status, 401);
  assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM mechanic_accounts WHERE mobile = ?').get('9077700010')).n, 0);
});

test('login: only an existing account, and only with a confirmed email', async () => {
  const email = 'email.mech@example.com';
  assert.equal((await start({ purpose: 'LOGIN', email: 'nobody@example.com' })).json.error.code, 'USER_NOT_FOUND', 'clear answer before any email is sent');
  assert.equal((await start({ purpose: 'LOGIN', email })).json.channel, 'supabase');
  const ok = await finish(tokenFor(email));
  assert.equal(ok.status, 200);
  assert.equal(ok.json.mechanic.personal.email, email);
  assert.equal((await app('GET', '/mechanic/me', { token: ok.json.token })).status, 200);
  assert.equal((await finish(tokenFor('stranger@example.com'))).json.error.code, 'USER_NOT_FOUND');
  assert.equal((await finish(tokenFor(email, { confirmed: false }))).json.error.code, 'EMAIL_NOT_CONFIRMED');
});

test('an email account is not opened with an SMS code for its (unverified) mobile number', async () => {
  const sent = await app('POST', '/mechanic/otp/send', { body: { mobile: '9077700001' } });
  await app('POST', '/mechanic/otp/verify', { body: { mobile: '9077700001', code: sent.json.demoCode } });
  assert.equal((await app('POST', '/mechanic/login', { body: { mobile: '9077700001' } })).json.error.code, 'USE_EMAIL');
});

async function mobileMechanic(mobile, email) {
  const sent = await app('POST', '/mechanic/otp/send', { body: { mobile } });
  await app('POST', '/mechanic/otp/verify', { body: { mobile, code: sent.json.demoCode } });
  const r = await app('POST', '/mechanic/register', { body: { personal: personal(mobile, email, 'Mobile Mechanic') } });
  assert.equal(r.status, 201);
  return r.json.mechanic.id;
}

test('an older account registered with a mobile number signs in with the email saved in its profile', async () => {
  const id = await mobileMechanic('9077700020', 'Old.Mech@Example.com');
  assert.equal((await start({ purpose: 'LOGIN', email: 'old.mech@example.com' })).json.channel, 'supabase');
  const ok = await finish(tokenFor('old.mech@example.com'));
  assert.deepEqual([ok.status, ok.json.mechanic.id], [200, id], 'the same account');
  assert.equal((await getDb().prepare('SELECT email FROM mechanic_accounts WHERE id = ?').get(Number(id))).email, 'old.mech@example.com', 'now its sign-in email');

  await mobileMechanic('9077700021', 'shared@example.com');
  await mobileMechanic('9077700022', 'shared@example.com');
  assert.equal((await finish(tokenFor('shared@example.com'))).json.error.code, 'EMAIL_SHARED', 'never guesses between two accounts');
});

test('5 code requests per email an hour; a confirmed sign-in starts the count again', async () => {
  const email = 'limit.mech@example.com';
  for (let i = 0; i < 5; i++) assert.equal((await start({ purpose: 'REGISTER', email, mobile: '9077700030' })).status, 200);
  assert.equal((await start({ purpose: 'REGISTER', email, mobile: '9077700030' })).json.error.code, 'OTP_RATE_LIMIT');
  assert.equal((await register(personal('9077700030', email), tokenFor(email))).status, 201);
  assert.equal((await start({ purpose: 'LOGIN', email })).status, 200, 'logging in right after registering works');
});

test('without Supabase settings the routes say so', async () => {
  const saved = process.env.SUPABASE_AUTH_URL;
  delete process.env.SUPABASE_AUTH_URL;
  try {
    assert.equal((await start({ purpose: 'LOGIN', email: 'email.mech@example.com' })).json.error.code, 'EMAIL_NOT_CONFIGURED');
    assert.equal((await finish(tokenFor('email.mech@example.com'))).json.error.code, 'EMAIL_NOT_CONFIGURED');
  } finally { process.env.SUPABASE_AUTH_URL = saved; }
});
