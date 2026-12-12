// Phase 3 API tests: settings, finance, knowledge base, AI ingestion/analytics, reports, account, audit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { toCsv } from '../src/lib/csv.js';

const ctx = await setup();
const { call, login, getDb } = ctx;
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

test('settings: everyone reads, only settings.manage writes, values validated and audited', async () => {
  const analyst = await login('analyst');
  const admin = await login('super_admin');
  const r = await call('GET', '/settings', { cookie: analyst });
  assert.equal(r.status, 200);
  assert.equal(r.json.items.find((s) => s.key === 'commission_percent').value, null, 'no invented default');
  assert.equal((await call('PUT', '/settings', { cookie: analyst, body: { commission_percent: 10 } })).status, 403);
  assert.equal((await call('PUT', '/settings', { cookie: admin, body: { commission_percent: 80 } })).status, 400);
  assert.equal((await call('PUT', '/settings', { cookie: admin, body: { nope: 1 } })).status, 400);
  assert.equal((await call('PUT', '/settings', { cookie: admin, body: { sla_assign_minutes: 15, sla_arrival_minutes: 40 } })).status, 200);
  assert.ok(await getDb().prepare("SELECT 1 FROM audit_logs WHERE action = 'settings.update' AND entity_id = 'sla_assign_minutes'").get());
});

test('finance: payments need a commission rate, a completed request and no duplicate; refunds; RBAC', async () => {
  const fin = await login('finance_manager');
  const admin = await login('super_admin');
  const db = getDb();
  const done = await db.prepare("SELECT id FROM requests WHERE status = 'completed' ORDER BY id LIMIT 2").all();
  const open = await db.prepare("SELECT id FROM requests WHERE status = 'pending' LIMIT 1").get();
  const pay = { requestId: done[0].id, amount: '850.50', method: 'upi', collectedBy: 'platform', reference: 'UTR123456', receivedAt: ago(30) };

  assert.equal((await call('POST', '/finance/transactions', { cookie: fin, body: pay })).status, 409, 'commission must be set first');
  await call('PUT', '/settings', { cookie: admin, body: { commission_percent: 12.5 } });
  assert.equal((await call('POST', '/finance/transactions', { cookie: fin, body: { ...pay, reference: undefined } })).status, 400, 'UPI needs a reference');
  assert.equal((await call('POST', '/finance/transactions', { cookie: fin, body: { ...pay, receivedAt: new Date(Date.now() + 3600e3).toISOString() } })).status, 400);
  assert.equal((await call('POST', '/finance/transactions', { cookie: fin, body: { ...pay, amount: '12.345' } })).status, 400);
  assert.equal((await call('POST', '/finance/transactions', { cookie: fin, body: { ...pay, requestId: open.id } })).status, 409);
  const ok = await call('POST', '/finance/transactions', { cookie: fin, body: pay });
  assert.equal(ok.status, 201);
  const t = await db.prepare('SELECT * FROM transactions WHERE id = ?').get(ok.json.id);
  assert.equal(t.amount_paise, 85050);
  assert.equal(t.commission_paise, 10631, '12.5% of ₹850.50, rounded');
  assert.equal(t.is_demo, 1, 'payment on a demo request is demo');
  assert.equal((await call('POST', '/finance/transactions', { cookie: fin, body: pay })).status, 409, 'no second successful payment');

  // Mechanic collected cash on another job: the mechanic owes commission.
  const cash = await call('POST', '/finance/transactions', { cookie: fin, body: { requestId: done[1].id, amount: 1000, method: 'cash', collectedBy: 'mechanic', receivedAt: ago(20) } });
  assert.equal(cash.status, 201);

  assert.equal((await call('GET', '/finance/transactions', { cookie: await login('analyst') })).status, 403);
  assert.equal((await call('POST', `/finance/transactions/${ok.json.id}/refund`, { cookie: fin, body: { reason: 'no' } })).status, 400);
  const rev1 = (await call('GET', '/finance/revenue', { cookie: fin })).json;
  assert.equal(rev1.totals.gross, 85050 + 100000);
  assert.equal((await call('POST', `/finance/transactions/${ok.json.id}/refund`, { cookie: fin, body: { reason: 'Customer charged twice' } })).status, 200);
  assert.equal((await call('POST', `/finance/transactions/${ok.json.id}/refund`, { cookie: fin, body: { reason: 'Customer charged twice' } })).status, 409);
  const rev2 = (await call('GET', '/finance/revenue', { cookie: fin })).json;
  assert.equal(rev2.totals.gross, 100000, 'refunds leave revenue');
  assert.equal(rev2.totals.refunded, 85050);
});

test('settlements: cannot pay out more than owed; balances move correctly; voiding restores', async () => {
  const fin = await login('finance_manager');
  const db = getDb();
  const req = await db.prepare(`SELECT r.id, r.mechanic_id FROM requests r WHERE r.status = 'completed'
    AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.request_id = r.id) ORDER BY r.id DESC LIMIT 1`).get();
  await call('POST', '/finance/transactions', { cookie: fin, body: { requestId: req.id, amount: 2000, method: 'card', reference: 'AUTH77', collectedBy: 'platform', receivedAt: ago(10) } });
  const bal = (await call('GET', `/finance/balances/${req.mechanic_id}`, { cookie: fin })).json.balance;
  assert.ok(bal.balance > 0, 'platform owes the mechanic their share');
  const base = { mechanicId: req.mechanic_id, method: 'upi', reference: 'UTR-PO-1', paidAt: ago(5) };
  assert.equal((await call('POST', '/finance/payouts', { cookie: fin, body: { ...base, direction: 'to_mechanic', amount: bal.balance / 100 + 1 } })).status, 409);
  assert.equal((await call('POST', '/finance/payouts', { cookie: fin, body: { ...base, direction: 'from_mechanic', amount: 1 } })).status, 409);
  const po = await call('POST', '/finance/payouts', { cookie: fin, body: { ...base, direction: 'to_mechanic', amount: bal.balance / 100 } });
  assert.equal(po.status, 201);
  assert.equal((await call('GET', `/finance/balances/${req.mechanic_id}`, { cookie: fin })).json.balance.balance, 0);
  assert.equal((await call('POST', `/finance/payouts/${po.json.id}/void`, { cookie: fin, body: { reason: 'Entered against wrong mechanic' } })).status, 200);
  assert.equal((await call('GET', `/finance/balances/${req.mechanic_id}`, { cookie: fin })).json.balance.balance, bal.balance);
});

test('knowledge base: live copy only changes on approval; safety-critical needs a second person', async () => {
  const support = await login('support_executive');
  const ops = await login('operations_manager');
  const admin = await login('super_admin');
  const body = { title: 'Changing a tyre on the roadside', body: 'Park on level ground, apply the handbrake and switch on hazard lights before anything else.', category: 'safety', language: 'en', safetyCritical: false };
  const c = await call('POST', '/kb', { cookie: support, body });
  assert.equal(c.status, 201);
  const id = c.json.id;
  let a = (await call('GET', `/kb/${id}`, { cookie: support })).json;
  assert.equal(a.article.safety_critical, true, 'safety category is always safety-critical');
  assert.equal((await call('POST', `/kb/${id}/approve`, { cookie: support })).status, 403);
  assert.equal((await call('POST', `/kb/${id}/approve`, { cookie: ops })).status, 409, 'must be in review');
  assert.equal((await call('POST', `/kb/${id}/submit`, { cookie: support })).status, 200);
  assert.equal((await call('POST', `/kb/${id}/reject`, { cookie: ops, body: {} })).status, 400, 'rejection needs a note');
  assert.equal((await call('POST', `/kb/${id}/approve`, { cookie: ops, body: { note: 'Checked' } })).status, 200);

  // A published article edited by a reviewer: live copy unchanged, and they can't approve their own edit.
  assert.equal((await call('PATCH', `/kb/${id}`, { cookie: ops, body: { body: `${body.body} Never work on the traffic side.` } })).status, 200);
  a = (await call('GET', `/kb/${id}`, { cookie: ops })).json;
  assert.equal(a.article.status, 'draft');
  assert.equal(a.live.body, body.body, 'readers still see the approved text');
  assert.equal(a.hasUnpublishedChanges, true);
  await call('POST', `/kb/${id}/submit`, { cookie: ops });
  assert.equal((await call('POST', `/kb/${id}/approve`, { cookie: ops })).status, 409, 'four-eyes rule');
  assert.equal((await call('POST', `/kb/${id}/approve`, { cookie: admin })).status, 200);
  a = (await call('GET', `/kb/${id}`, { cookie: admin })).json;
  assert.match(a.live.body, /traffic side/);
  assert.equal(a.live.version, 2);

  // Readers without kb.edit only see live content; analysts have no KB access.
  assert.equal((await call('GET', '/kb', { cookie: await login('analyst') })).status, 403);
  const drafts = await getDb().prepare("SELECT id FROM kb_articles WHERE status = 'draft' AND published_version IS NULL").all();
  assert.ok(drafts.length);
  assert.equal((await call('POST', `/kb/${id}/archive`, { cookie: support, body: { note: 'Outdated' } })).status, 403);
  assert.equal((await call('POST', `/kb/${id}/archive`, { cookie: admin, body: { note: 'Superseded by new guide' } })).status, 200);
});

test('AI ingestion: API key auth, idempotent upsert, revocation; analytics without personal data', async () => {
  const admin = await login('super_admin');
  const conv = { id: 'live-conv-1', language: 'hi', outcome: 'unresolved', topic: 'Payments', firstQuestion: 'Can I pay by UPI?', messageCount: 4, startedAt: ago(15) };
  const post = async (key, body) => {
    const r = await fetch(`${ctx.base}/integrations/ai/conversations`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body),
    });
    return { status: r.status, json: await r.json() };
  };
  assert.equal((await post(null, conv)).status, 401);
  const k = await call('POST', '/settings/integration-keys', { cookie: admin, body: { name: 'AI assistant (staging)', scope: 'ai.ingest' } });
  assert.equal(k.status, 201);
  assert.match(k.json.key, /^smk_[0-9a-f]{8}_/);
  assert.ok(!await getDb().prepare('SELECT 1 FROM integration_keys WHERE key_hash = ?').get(k.json.key), 'raw key is not stored');
  assert.equal((await post(k.json.key, { ...conv, outcome: 'maybe' })).status, 400);
  assert.equal((await post(k.json.key, conv)).status, 202);
  assert.equal((await post(k.json.key, { conversations: [{ ...conv, outcome: 'answered' }] })).status, 202);
  const row = await getDb().prepare("SELECT outcome, is_demo FROM ai_conversations WHERE id = 'live-conv-1'").get();
  assert.deepEqual({ ...row }, { outcome: 'answered', is_demo: 0 });

  const an = (await call('GET', '/ai/analytics', { cookie: await login('analyst') })).json;
  assert.equal(an.source.liveConnected, true);
  assert.ok(an.totals.conversations > 0);
  const list = (await call('GET', '/ai/conversations', { cookie: await login('analyst') })).json;
  assert.ok(list.items.length && list.items.every((i) => !('user_id' in i)), 'no customer identity');
  assert.equal((await call('GET', '/ai/analytics', { cookie: await login('support_executive') })).status, 403);

  await call('POST', `/settings/integration-keys/${k.json.id}/revoke`, { cookie: admin });
  assert.equal((await post(k.json.key, conv)).status, 401);
});

test('reports: aggregates for analysts, row-level exports need permissions, exports are audited', async () => {
  const analyst = await login('analyst');
  const o = (await call('GET', '/reports/overview?from=2000-01-01&to=2000-12-31', { cookie: analyst })).json;
  assert.equal(o.totals.requests, 0);
  const full = (await call('GET', '/reports/overview', { cookie: analyst })).json;
  // The console's day is the India day: the 30-day window starts at midnight IST, 18:30 UTC the evening before.
  const since = new Date(Date.now() + 330 * 60000 - 29 * 86400e3).toISOString().slice(0, 10);
  const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM requests WHERE created_at >= ?').get(new Date(Date.parse(`${since}T00:00:00Z`) - 330 * 60000).toISOString())).n;
  assert.equal(full.totals.requests, n);
  assert.equal((await call('GET', '/reports/overview?from=2026-01-10&to=2026-01-01', { cookie: analyst })).status, 400);
  const perf = (await call('GET', '/reports/performance', { cookie: analyst })).json;
  assert.equal(perf.namesHidden, true);
  assert.ok(perf.mechanics.every((m) => m.name.startsWith('Mechanic #')));
  assert.equal(perf.targets.assign, 15, 'uses the SLA setting');

  assert.equal((await call('GET', '/reports/export?type=requests', { cookie: analyst })).status, 403);
  const res = await fetch(`${ctx.base}/reports/export?type=by_city`, { headers: { cookie: analyst } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/csv/);
  const bytes = new Uint8Array(await res.arrayBuffer()); // .text() would strip the BOM while decoding
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM for Excel');
  assert.ok(await getDb().prepare("SELECT 1 FROM audit_logs WHERE action = 'export.by_city'").get());
});

test('csv: formula-like cells are neutralised', () => {
  const csv = toCsv([{ label: 'A', key: 'a' }, { label: 'B', key: 'b' }], [{ a: '=HYPERLINK("x")', b: -5 }, { a: '@cmd', b: 'plain, "quoted"' }]);
  assert.match(csv, /'=HYPERLINK\(""x""\)/);
  assert.match(csv, /,-5\r\n/, 'real numbers are left alone');
  assert.match(csv, /'@cmd,"plain, ""quoted"""/);
});

test('account: own sessions, revoke others, rename; audit log is super-admin only', async () => {
  const s1 = await login('mechanic_manager');
  const s2 = await login('mechanic_manager');
  const list = (await call('GET', '/account/sessions', { cookie: s1 })).json.items;
  assert.ok(list.length >= 2);
  const cur = list.find((s) => s.current);
  assert.equal((await call('POST', `/account/sessions/${cur.id}/revoke`, { cookie: s1 })).status, 409);
  assert.equal((await call('POST', '/account/sessions/revoke-others', { cookie: s1 })).status, 200);
  assert.equal((await call('GET', '/auth/me', { cookie: s2 })).status, 401);
  assert.equal((await call('GET', '/auth/me', { cookie: s1 })).status, 200);
  assert.equal((await call('PATCH', '/account/profile', { cookie: s1, body: { name: 'M' } })).status, 400);
  assert.equal((await call('PATCH', '/account/profile', { cookie: s1, body: { name: 'Meera Joshi' } })).status, 200);
  assert.equal((await call('GET', '/auth/me', { cookie: s1 })).json.staff.name, 'Meera Joshi');

  assert.equal((await call('GET', '/audit', { cookie: s1 })).status, 403);
  const admin = await login('super_admin');
  const a = (await call('GET', '/audit?action=finance.*', { cookie: admin })).json;
  assert.ok(a.total >= 3 && a.items.every((i) => i.action.startsWith('finance.')));
  const entry = (await call('GET', `/audit/${a.items[0].id}`, { cookie: admin })).json;
  assert.ok(entry.details && typeof entry.details === 'object');
});

