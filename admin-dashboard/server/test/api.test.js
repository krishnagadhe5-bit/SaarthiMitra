// End-to-end API tests: run with `npm test`. Uses a throwaway database seeded with demo data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'sm-admin-test-'));
process.env.SM_DB_PATH = join(dir, 'pg');
const PASSWORD = 'TestPassword123';
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/seed-demo.js'], {
  cwd: root, env: { ...process.env, SM_DEMO_PASSWORD: PASSWORD }, stdio: 'ignore',
});

const { createApp } = await import('../src/app.js');
const { getDb, initDb } = await import('../src/db/index.js');
await initDb();
const { sha256 } = await import('../src/lib/security.js');

let server, base;
before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server.close(); await getDb().close(); rmSync(dir, { recursive: true, force: true }); });

async function call(method, path, { body, cookie, csrf = true } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(csrf ? { 'x-sm-admin': '1' } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, setCookie: res.headers.get('set-cookie') };
}

async function login(role) {
  const email = `${role.replace('_', '.')}@saarthimitra.demo`;
  const r = await call('POST', '/auth/login', { body: { email, password: PASSWORD } });
  assert.equal(r.status, 200, `login ${role}`);
  return r.setCookie.split(';')[0];
}

test('rejects unauthenticated access', async () => {
  assert.equal((await call('GET', '/dashboard/summary')).status, 401);
  assert.equal((await call('GET', '/users')).status, 401);
});

test('session cookie is httpOnly + SameSite=Strict and logout ends the session', async () => {
  const r = await call('POST', '/auth/login', { body: { email: 'analyst@saarthimitra.demo', password: PASSWORD } });
  assert.match(r.setCookie, /HttpOnly/i);
  assert.match(r.setCookie, /SameSite=Strict/i);
  assert.doesNotMatch(r.setCookie, /Expires/i, 'no persistent cookie without remember me');
  const cookie = r.setCookie.split(';')[0];
  assert.equal((await call('GET', '/auth/me', { cookie })).status, 200);
  await call('POST', '/auth/logout', { cookie });
  assert.equal((await call('GET', '/auth/me', { cookie })).status, 401);
});

test('remember me issues a persistent cookie', async () => {
  const r = await call('POST', '/auth/login', { body: { email: 'analyst@saarthimitra.demo', password: PASSWORD, remember: true } });
  assert.match(r.setCookie, /Expires/i);
});

test('state-changing requests without the admin header are blocked (CSRF)', async () => {
  const r = await call('POST', '/auth/login', { body: { email: 'analyst@saarthimitra.demo', password: PASSWORD }, csrf: false });
  assert.equal(r.status, 403);
});

test('wrong password is rejected generically, then this network is paused for that email', async () => {
  const email = 'finance.manager@saarthimitra.demo';
  const unknown = await call('POST', '/auth/login', { body: { email: 'nobody@saarthimitra.demo', password: 'x' } });
  const wrong = await call('POST', '/auth/login', { body: { email, password: 'wrong-password-1' } });
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  assert.equal(unknown.json.error.message, wrong.json.error.message);
  let last;
  for (let i = 0; i < 4; i++) last = await call('POST', '/auth/login', { body: { email, password: 'wrong-password-1' } });
  assert.equal(last.status, 423);
  const correct = await call('POST', '/auth/login', { body: { email, password: PASSWORD } });
  assert.equal(correct.status, 423, 'paused even with the right password');
  // An unknown email gets exactly the same answers, so they do not show which emails belong to staff.
  let fake;
  for (let i = 0; i < 6; i++) fake = await call('POST', '/auth/login', { body: { email: 'not.staff@saarthimitra.demo', password: 'wrong-password-1' } });
  assert.deepEqual([fake.status, fake.json.error.message], [last.status, last.json.error.message]);
  // Someone on another network is not paused, and the staff account itself was never locked.
  const { clearLoginFailures } = await import('../src/routes/auth.js');
  const { clearThrottle } = await import('../src/lib/throttle.js');
  assert.equal((await getDb().prepare('SELECT locked_until FROM staff WHERE email = ?').get(email)).locked_until, null);
  clearLoginFailures();
  clearThrottle();
  assert.equal((await call('POST', '/auth/login', { body: { email, password: PASSWORD } })).status, 200);
});

test('password reset: generic response, token works once, old sessions end', async () => {
  const cookie = await login('operations_manager');
  const generic = await call('POST', '/auth/forgot-password', { body: { email: 'nobody@saarthimitra.demo' } });
  assert.equal(generic.status, 200);
  const staff = await getDb().prepare("SELECT id FROM staff WHERE email = 'operations.manager@saarthimitra.demo'").get();
  const token = 'test-reset-token-abc';
  await getDb().prepare('INSERT INTO password_resets (token_hash, staff_id, created_at, expires_at) VALUES (?,?,?,?)')
    .run(sha256(token), staff.id, new Date().toISOString(), new Date(Date.now() + 600000).toISOString());
  assert.equal((await call('POST', '/auth/reset-password', { body: { token, password: 'short' } })).status, 400);
  assert.equal((await call('POST', '/auth/reset-password', { body: { token, password: 'NewPassword456' } })).status, 200);
  assert.equal((await call('POST', '/auth/reset-password', { body: { token, password: 'NewPassword789' } })).status, 400);
  assert.equal((await call('GET', '/auth/me', { cookie })).status, 401);
  const relog = await call('POST', '/auth/login', { body: { email: 'operations.manager@saarthimitra.demo', password: 'NewPassword456' } });
  assert.equal(relog.status, 200);
});

test('RBAC is enforced by the API', async () => {
  const analyst = await login('analyst');
  assert.equal((await call('GET', '/dashboard/summary', { cookie: analyst })).status, 200);
  assert.equal((await call('GET', '/users', { cookie: analyst })).status, 403);
  assert.equal((await call('GET', '/requests', { cookie: analyst })).status, 403);
  const summary = (await call('GET', '/dashboard/summary', { cookie: analyst })).json;
  assert.equal(summary.recentRequests, undefined, 'analyst gets no request PII on the dashboard');

  const support = await login('support_executive');
  const userId = (await getDb().prepare("SELECT id FROM users WHERE status = 'active' AND blocked = 0 LIMIT 1").get()).id;
  assert.equal((await call('POST', `/users/${userId}/block`, { cookie: support, body: { blocked: true, reason: 'test reason' } })).status, 403);
  assert.equal((await call('POST', `/requests/SM-R-000001/cancel`, { cookie: support, body: { reason: 'not allowed here' } })).status, 403);
  const mm = await login('mechanic_manager');
  assert.equal((await call('GET', '/users', { cookie: mm })).status, 403);
});

test('lists mask contact details; profiles show them', async () => {
  const cookie = await login('super_admin');
  const list = (await call('GET', '/users?pageSize=5', { cookie })).json;
  assert.ok(list.items[0].phone.includes('•'));
  const detail = (await call('GET', `/users/${list.items[0].id}`, { cookie })).json;
  assert.ok(!detail.user.phone.includes('•'));
});

test('user activate / deactivate / block with validation and audit', async () => {
  const cookie = await login('super_admin');
  const id = (await getDb().prepare("SELECT id FROM users WHERE status = 'active' AND blocked = 0 LIMIT 1").get()).id;
  assert.equal((await call('POST', `/users/${id}/status`, { cookie, body: { status: 'inactive' } })).status, 400, 'reason required');
  assert.equal((await call('POST', `/users/${id}/status`, { cookie, body: { status: 'inactive', reason: 'Requested by customer' } })).status, 200);
  assert.equal((await call('POST', `/users/${id}/status`, { cookie, body: { status: 'inactive', reason: 'again please' } })).status, 409);
  assert.equal((await call('POST', `/users/${id}/block`, { cookie, body: { blocked: true, reason: 'Fraudulent requests' } })).status, 200);
  const log = await getDb().prepare("SELECT * FROM audit_logs WHERE entity_type = 'user' AND entity_id = ? ORDER BY id").all(String(id));
  assert.deepEqual(log.map((l) => l.action), ['user.deactivate', 'user.block']);
});

test('mechanic verification state machine', async () => {
  const cookie = await login('mechanic_manager');
  const db = getDb();
  const pending = await db.prepare(`SELECT m.id FROM mechanics m WHERE verification_status = 'pending'
    AND EXISTS (SELECT 1 FROM mechanic_documents d WHERE d.mechanic_id = m.id AND d.doc_type = 'id_proof') LIMIT 1`).get();
  const path = `/mechanics/${pending.id}/verification`;
  assert.equal((await call('POST', path, { cookie, body: { action: 'suspend', reason: 'not yet verified at all' } })).status, 409);
  assert.equal((await call('POST', path, { cookie, body: { action: 'start_review' } })).status, 200);
  assert.equal((await call('POST', path, { cookie, body: { action: 'reject' } })).status, 400, 'reject needs reason');
  assert.equal((await call('POST', path, { cookie, body: { action: 'approve' } })).status, 200);
  assert.equal((await call('POST', path, { cookie, body: { action: 'suspend', reason: 'Customer complaints under review' } })).status, 200);
  assert.equal((await call('POST', path, { cookie, body: { action: 'reactivate', reason: 'Investigation closed, cleared' } })).status, 200);
  const hist = (await db.prepare('SELECT to_status FROM mechanic_status_history WHERE mechanic_id = ? ORDER BY id').all(pending.id)).map((h) => h.to_status);
  assert.deepEqual(hist.slice(-4), ['under_review', 'verified', 'suspended', 'verified']);

  // Missing required document blocks approval.
  const noId = await db.prepare("SELECT id FROM mechanics WHERE verification_status = 'pending' AND id <> ? LIMIT 1").get(pending.id);
  await db.prepare("DELETE FROM mechanic_documents WHERE mechanic_id = ? AND doc_type = 'id_proof'").run(noId.id);
  const blocked = await call('POST', `/mechanics/${noId.id}/verification`, { cookie, body: { action: 'approve' } });
  assert.equal(blocked.status, 409);
  assert.match(blocked.json.error.message, /id proof/);

  // Cannot suspend a mechanic with an active job.
  const busy = await db.prepare(`SELECT mechanic_id AS id FROM requests WHERE status IN ('mechanic_assigned','on_the_way','arrived','in_progress') AND mechanic_id IS NOT NULL LIMIT 1`).get();
  const r = await call('POST', `/mechanics/${busy.id}/verification`, { cookie, body: { action: 'suspend', reason: 'test suspension reason' } });
  assert.equal(r.status, 409);
});

test('request assign → progress → complete, and cancel', async () => {
  const cookie = await login('super_admin');
  const db = getDb();
  const req = await db.prepare("SELECT id FROM requests WHERE status = 'pending' ORDER BY created_at DESC LIMIT 1").get();
  const cands = (await call('GET', `/requests/${req.id}/candidates`, { cookie })).json.items;
  const ineligible = cands.find((c) => !c.eligible);
  if (ineligible) {
    assert.equal((await call('POST', `/requests/${req.id}/assign`, { cookie, body: { mechanicId: ineligible.id } })).status, 409);
  }
  const ok = cands.find((c) => c.eligible);
  assert.ok(ok, 'an eligible mechanic exists');
  assert.equal((await call('POST', `/requests/${req.id}/status`, { cookie, body: { status: 'completed', note: 'skip ahead' } })).status, 409);
  assert.equal((await call('POST', `/requests/${req.id}/assign`, { cookie, body: { mechanicId: ok.id } })).status, 200);
  for (const s of ['on_the_way', 'arrived', 'in_progress', 'completed']) {
    // Completing from the console needs the final amount when the mechanic sent no completion report.
    if (s === 'completed') assert.equal((await call('POST', `/requests/${req.id}/status`, { cookie, body: { status: s, note: 'Confirmed by phone' } })).status, 409, 'amount needed');
    const r = await call('POST', `/requests/${req.id}/status`, { cookie, body: { status: s, note: 'Confirmed by phone', ...(s === 'completed' ? { finalAmount: 950 } : {}) } });
    assert.equal(r.status, 200, s);
  }
  assert.equal((await call('POST', `/requests/${req.id}/cancel`, { cookie, body: { reason: 'Too late to cancel' } })).status, 409);

  const other = await db.prepare("SELECT id FROM requests WHERE status = 'pending' LIMIT 1").get();
  assert.equal((await call('POST', `/requests/${other.id}/cancel`, { cookie, body: { reason: 'short' } })).status, 400);
  assert.equal((await call('POST', `/requests/${other.id}/cancel`, { cookie, body: { reason: 'Duplicate request from same customer' } })).status, 200);
  const detail = (await call('GET', `/requests/${other.id}`, { cookie })).json;
  assert.equal(detail.request.status, 'cancelled');
  assert.equal(detail.events.at(-1).actor_type, 'staff');
});

test('request detail masks customer contact for roles without customer access', async () => {
  const cookie = await login('mechanic_manager');
  const id = (await getDb().prepare('SELECT id FROM requests LIMIT 1').get()).id;
  const r = (await call('GET', `/requests/${id}`, { cookie })).json;
  assert.equal(r.customer.contact_masked, true);
  assert.ok(r.customer.phone.includes('•'));
});
