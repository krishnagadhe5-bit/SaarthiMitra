// The first Super Admin can be created from environment variables (for hosts without a shell).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'sm-admin-bootstrap-'));
process.env.SM_DB_PATH = join(dir, 'pg');
const { getDb, initDb } = await import('../src/db/index.js');
await initDb();
const { ensureAdminFromEnv } = await import('../src/lib/bootstrapAdmin.js');
const { verifyPassword } = await import('../src/lib/security.js');
after(async () => { await getDb().close(); rmSync(dir, { recursive: true, force: true }); });

const staff = async () => await getDb().prepare('SELECT email, role, password_hash, is_demo FROM staff').all();

test('creates the account once, validates the settings, and never overwrites an existing account', async () => {
  delete process.env.SM_ADMIN_EMAIL;
  delete process.env.SM_ADMIN_PASSWORD;
  await ensureAdminFromEnv();
  assert.equal((await staff()).length, 0, 'nothing happens when the variables are not set');

  process.env.SM_ADMIN_EMAIL = 'Owner@Example.com';
  process.env.SM_ADMIN_PASSWORD = 'short1';
  await assert.rejects(ensureAdminFromEnv(), /at least 10 characters/);
  delete process.env.SM_ADMIN_PASSWORD;
  await assert.rejects(ensureAdminFromEnv(), /SM_ADMIN_PASSWORD must be set/);

  process.env.SM_ADMIN_PASSWORD = 'FirstPassword1';
  await ensureAdminFromEnv();
  const [row] = await staff();
  assert.deepEqual([row.email, row.role, row.is_demo], ['owner@example.com', 'super_admin', 0]);
  assert.ok(await verifyPassword('FirstPassword1', row.password_hash));

  process.env.SM_ADMIN_PASSWORD = 'AnotherPassword2';
  await ensureAdminFromEnv();
  assert.equal((await staff()).length, 1);
  assert.ok(await verifyPassword('FirstPassword1', (await staff())[0].password_hash), 'an existing account keeps its password');
});
