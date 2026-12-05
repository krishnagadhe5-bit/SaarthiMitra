// Every read endpoint of the staff API answers (with common filters) on seeded data, and counts arrive as numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const { call, login, getDb } = await setup();

test('all staff read endpoints respond', async () => {
  const cookie = await login('super_admin');
  const db = getDb();
  const one = async (sql) => Object.values(await db.prepare(sql).get())[0];
  const user = await one('SELECT id FROM users LIMIT 1');
  const mech = await one("SELECT id FROM mechanics WHERE verification_status = 'verified' LIMIT 1");
  const pending = await one("SELECT id FROM requests WHERE status = 'pending' LIMIT 1");
  const done = await one("SELECT id FROM requests WHERE status = 'completed' LIMIT 1");
  const ticket = await one('SELECT id FROM support_tickets LIMIT 1');
  const staff = await one('SELECT id FROM staff LIMIT 1');
  const kb = await one('SELECT id FROM kb_articles LIMIT 1');
  const paths = [
    '/auth/me', '/meta', '/categories', '/dashboard/summary', '/dashboard/analytics',
    '/users', '/users?q=an&status=active&sort=name&page=2', '/users?q=AN&city=Pune&blocked=1', `/users/${user}`,
    '/mechanics', '/mechanics?q=sh&status=verified&sort=name', '/mechanics?availability=online&category=engine&city=Pune&sort=rating',
    '/mechanics/verification-summary', `/mechanics/${mech}`,
    '/requests', '/requests?q=sm-r&group=active&sort=oldest',
    '/requests?status=completed&category=engine&priority=high&city=Pune&from=2026-01-01&to=2026-12-31&unassigned=1&sort=updated',
    `/requests/${pending}`, `/requests/${done}`, `/requests/${pending}/candidates`,
    '/tracking', '/support/meta', '/support/tickets?type=complaint', '/support/tickets?type=support&q=app&status=open&priority=high&category=account',
    `/support/tickets/${ticket}`,
    '/reviews/summary', '/reviews/mechanics', '/reviews/mechanics?q=a&sort=lowest', '/reviews', '/reviews?q=good&rating=5&flagged=1', '/reviews?rating=low',
    '/notifications', '/staff/roles', '/staff', `/staff/${staff}`, '/settings', '/settings/integration-keys',
    '/account/sessions', '/account/logins', '/audit', '/audit?q=a&action=auth.*&entityType=user', '/audit/facets', '/audit/export',
    '/finance/transactions', '/finance/transactions?q=a&status=success&method=upi', '/finance/transactions/export', '/finance/payable-requests',
    '/finance/payable-requests?q=sm', '/finance/revenue', '/finance/balances', `/finance/balances/${mech}`,
    '/kb/meta', '/kb', '/kb?q=tyre&category=faq&status=published&language=en', `/kb/${kb}`,
    '/reports/overview', '/reports/overview?from=2026-06-01&to=2026-12-05', '/reports/performance', '/reports/exports',
    '/reports/export?type=requests', '/reports/export?type=mechanic_performance', '/reports/export?type=daily', '/reports/export?type=by_category',
    '/reports/export?type=by_city',
    '/ai/analytics', '/ai/conversations', '/ai/conversations?outcome=failed&topic=Uncategorised',
    '/data/options', '/data/summary', `/data/summary?userId=${user}&mechanicId=${mech}`, '/data/export.xlsx',
  ];
  for (const p of paths) assert.equal((await call('GET', p, { cookie })).status, 200, p);

  const { stats } = (await call('GET', '/dashboard/summary', { cookie })).json;
  assert.equal(typeof stats.totalUsers, 'number', 'counts are numbers, not text');
  assert.ok(stats.totalUsers > 0 && stats.completedRequests > 0);
  const { overall } = (await call('GET', '/reviews/summary', { cookie })).json;
  assert.deepEqual([typeof overall.avg, typeof overall.count], ['number', 'number'], 'averages are numbers, not text');
});
