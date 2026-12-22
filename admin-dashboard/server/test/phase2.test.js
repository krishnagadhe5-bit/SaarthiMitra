// Phase 2 API tests: tracking, support, reviews, notifications, staff & RBAC.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const { call, login, getDb } = await setup();

test('tracking: permission, demo mode label, positions only for sharing mechanics', async () => {
  assert.equal((await call('GET', '/tracking', { cookie: await login('support_executive') })).status, 403);
  const r = await call('GET', '/tracking', { cookie: await login('mechanic_manager') });
  assert.equal(r.status, 200);
  assert.equal(r.json.mode, 'demo');
  for (const m of r.json.mechanics) if (!m.sharing) assert.equal(m.position, null, 'no position without sharing');
  assert.ok(r.json.mechanics.some((m) => m.position?.fresh));
  assert.ok(r.json.mechanics.some((m) => m.position && !m.position.fresh), 'stale positions are reported as stale');
  assert.equal(r.json.requests[0].customer_name, null, 'no customer names without users.view');
});

test('request detail never exposes the registered base as a live position', async () => {
  const cookie = await login('super_admin');
  const rows = await getDb().prepare(`SELECT r.id, m.location_sharing FROM requests r JOIN mechanics m ON m.id = r.mechanic_id
    WHERE r.status IN ('mechanic_assigned','on_the_way','arrived','in_progress')`).all();
  assert.ok(rows.length);
  for (const row of rows) {
    const d = (await call('GET', `/requests/${row.id}`, { cookie })).json;
    assert.equal(d.mechanic.lat, undefined);
    if (!row.location_sharing) assert.equal(d.mechanic.live, null);
  }
});

test('support tickets: create, validate, assign, resolve, reopen', async () => {
  const cookie = await login('support_executive');
  const db = getDb();
  const r = await db.prepare("SELECT id, user_id FROM requests WHERE status = 'completed' LIMIT 1").get();
  const other = await db.prepare('SELECT id FROM users WHERE id <> ? LIMIT 1').get(r.user_id);
  const base = { type: 'complaint', category: 'service_delay', subject: 'Mechanic was very late', description: 'Customer waited 90 minutes on the highway.' };
  assert.equal((await call('POST', '/support/tickets', { cookie, body: { ...base, userId: other.id, requestId: r.id } })).status, 400, 'request must belong to customer');
  assert.equal((await call('POST', '/support/tickets', { cookie, body: { ...base, category: 'account', userId: r.user_id } })).status, 400, 'category must match type');
  const created = await call('POST', '/support/tickets', { cookie, body: { ...base, userId: r.user_id, requestId: r.id, priority: 'high' } });
  assert.equal(created.status, 201);
  const id = created.json.id;
  assert.equal((await db.prepare('SELECT is_demo FROM support_tickets WHERE id = ?').get(id)).is_demo, 1, 'ticket about a demo customer is demo');

  const analystId = (await db.prepare("SELECT id FROM staff WHERE role = 'analyst'").get()).id;
  assert.equal((await call('POST', `/support/tickets/${id}/assign`, { cookie, body: { staffId: analystId } })).status, 400);
  const me = (await call('GET', '/auth/me', { cookie })).json.staff.id;
  assert.equal((await call('POST', `/support/tickets/${id}/assign`, { cookie, body: { staffId: me } })).status, 200);
  assert.equal((await call('POST', `/support/tickets/${id}/notes`, { cookie, body: { body: 'Called the customer.' } })).status, 201);
  assert.equal((await call('POST', `/support/tickets/${id}/status`, { cookie, body: { status: 'resolved' } })).status, 400, 'resolution required');
  assert.equal((await call('POST', `/support/tickets/${id}/status`, { cookie, body: { status: 'resolved', note: 'Apologised and recorded it.' } })).status, 200);
  assert.equal((await call('POST', `/support/tickets/${id}/status`, { cookie, body: { status: 'waiting' } })).status, 409);
  assert.equal((await call('POST', `/support/tickets/${id}/status`, { cookie, body: { status: 'in_progress' } })).status, 400, 'reopen needs reason');
  assert.equal((await call('POST', `/support/tickets/${id}/status`, { cookie, body: { status: 'in_progress', note: 'Customer says it happened again' } })).status, 200);
  const detail = (await call('GET', `/support/tickets/${id}`, { cookie })).json;
  assert.deepEqual(detail.activity.map((a) => a.kind), ['created', 'assignment', 'note', 'status', 'status']);
  assert.equal(detail.ticket.resolved_at, null, 'reopening clears resolved_at');

  assert.equal((await call('GET', '/support/tickets', { cookie: await login('mechanic_manager') })).status, 403);
  assert.equal((await call('POST', `/support/tickets/${id}/notes`, { cookie: await login('operations_manager'), body: { body: 'read only role' } })).status, 403);
});

test('reviews: flag needs reason + permission; flagged reviews leave the averages', async () => {
  const db = getDb();
  const support = await login('support_executive');
  const mm = await login('mechanic_manager');
  const rv = await db.prepare('SELECT id, mechanic_id FROM reviews WHERE flagged = 0 AND rating = 1 LIMIT 1').get();
  assert.equal((await call('POST', `/reviews/${rv.id}/flag`, { cookie: support, body: { flagged: true, reason: 'Abusive language' } })).status, 403);
  assert.equal((await call('POST', `/reviews/${rv.id}/flag`, { cookie: mm, body: { flagged: true } })).status, 400);
  const before = (await call('GET', `/mechanics/${rv.mechanic_id}`, { cookie: mm })).json.rating;
  assert.equal((await call('POST', `/reviews/${rv.id}/flag`, { cookie: mm, body: { flagged: true, reason: 'Abusive language' } })).status, 200);
  const after = (await call('GET', `/mechanics/${rv.mechanic_id}`, { cookie: mm })).json.rating;
  assert.equal(after.count, before.count - 1);
  assert.ok((await call('GET', '/reviews?flagged=1', { cookie: mm })).json.items.some((x) => x.id === rv.id));
  assert.equal((await call('GET', '/reviews/summary', { cookie: await login('analyst') })).status, 403);
});

test('notifications: outbox only, emergency permission, audience validation', async () => {
  const support = await login('support_executive');
  const ops = await login('operations_manager');
  const msg = { title: 'Heavy rain advisory', body: 'Expect delays on the Mumbai–Pune Expressway tonight.' };
  const emergency = { ...msg, kind: 'emergency', audience: { type: 'city_users', city: 'Pune' } };
  assert.equal((await call('POST', '/notifications', { cookie: support, body: emergency })).status, 403);
  const preview = (await call('POST', '/notifications/preview', { cookie: ops, body: { audience: emergency.audience } })).json;
  const sent = await call('POST', '/notifications', { cookie: ops, body: emergency });
  assert.equal(sent.status, 201);
  assert.equal(sent.json.recipientCount, preview.total);
  assert.equal(sent.json.delivery, 'in_app', 'without push the announcement goes into the apps');
  const statuses = (await getDb().prepare('SELECT DISTINCT status FROM notification_recipients WHERE notification_id = ?').all(sent.json.id)).map((s) => s.status);
  assert.deepEqual(statuses, ['sent'], 'each driver has it in the in-app list');
  assert.equal((await call('POST', '/notifications', { cookie: ops, body: { ...msg, kind: 'general', audience: { type: 'city_users', city: 'Nowhere' } } })).status, 400);
  assert.equal((await call('GET', '/notifications', { cookie: await login('analyst') })).status, 403);
});

test('staff: temp password forces change; self guards; disable ends sessions; role change is immediate', async () => {
  const admin = await login('super_admin');
  const created = await call('POST', '/staff', { cookie: admin, body: { name: 'New Agent', email: 'new.agent@saarthimitra.demo', role: 'support_executive' } });
  assert.equal(created.status, 201);
  const temp = created.json.temporaryPassword;
  assert.equal((await call('POST', '/staff', { cookie: admin, body: { name: 'Dup', email: 'NEW.agent@saarthimitra.demo', role: 'analyst' } })).status, 409);

  const l = await call('POST', '/auth/login', { body: { email: 'new.agent@saarthimitra.demo', password: temp } });
  const agent = l.setCookie.split(';')[0];
  assert.equal((await call('GET', '/auth/me', { cookie: agent })).json.staff.mustChangePassword, true);
  const blocked = await call('GET', '/users', { cookie: agent });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.error.code, 'password_change_required');
  assert.equal((await call('POST', '/auth/change-password', { cookie: agent, body: { currentPassword: 'wrong-pass-1', newPassword: 'AgentPass1234' } })).status, 400);
  assert.equal((await call('POST', '/auth/change-password', { cookie: agent, body: { currentPassword: temp, newPassword: 'AgentPass1234' } })).status, 200);
  assert.equal((await call('GET', '/users', { cookie: agent })).status, 200, 'current session survives the change');

  const me = (await call('GET', '/auth/me', { cookie: admin })).json.staff.id;
  assert.equal((await call('PATCH', `/staff/${me}`, { cookie: admin, body: { status: 'disabled' } })).status, 409);
  assert.equal((await call('PATCH', `/staff/${created.json.id}`, { cookie: admin, body: { role: 'analyst' } })).status, 200);
  assert.equal((await call('GET', '/users', { cookie: agent })).status, 403, 'new role applies on the next request');
  assert.equal((await call('PATCH', `/staff/${created.json.id}`, { cookie: admin, body: { status: 'disabled' } })).status, 200);
  assert.equal((await call('GET', '/auth/me', { cookie: agent })).status, 401, 'disabled staff are signed out');

  const reset = await call('POST', `/staff/${created.json.id}/reset-password`, { cookie: admin });
  assert.equal(reset.status, 200);
  assert.ok(reset.json.temporaryPassword);
  assert.equal((await call('GET', '/staff', { cookie: await login('operations_manager') })).status, 403);
  const log = (await getDb().prepare("SELECT action FROM audit_logs WHERE entity_type = 'staff' AND entity_id = ? ORDER BY id").all(String(created.json.id))).map((a) => a.action);
  assert.deepEqual(log, ['staff.create', 'auth.password_change', 'staff.role', 'staff.disable', 'staff.reset_password']);
});
