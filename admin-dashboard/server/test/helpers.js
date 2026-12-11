// Shared test setup: throwaway database seeded with demo data + an in-process server.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PASSWORD = 'TestPassword123';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'sm-admin-test-'));
  process.env.SM_DB_PATH = join(dir, 'pg');
  // The OTP dev escape hatches (off by default, never in production) so tests can read the codes.
  process.env.SM_DEV_RETURN_OTP = 'on';
  process.env.SM_DRIVER_PHONE_LOGIN = 'on';
  execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/seed-demo.js'], {
    cwd: root, env: { ...process.env, SM_DEMO_PASSWORD: PASSWORD }, stdio: 'ignore',
  });
  const { createApp } = await import('../src/app.js');
  const { getDb, initDb } = await import('../src/db/index.js');
  await initDb();
  const ctx = { getDb, base: '' };
  let server;
  before(async () => {
    server = createApp().listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    ctx.base = `http://127.0.0.1:${server.address().port}/api`;
  });
  after(async () => { server.close(); await getDb().close(); rmSync(dir, { recursive: true, force: true }); });

  ctx.call = async (method, path, { body, form, cookie, token, csrf = true } = {}) => {
    const res = await fetch(ctx.base + path, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(csrf ? { 'x-sm-admin': '1' } : {}),
        ...(cookie ? { cookie } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: form ?? (body ? JSON.stringify(body) : undefined),
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json, setCookie: res.headers.get('set-cookie') };
  };
  ctx.login = async (role) => {
    const r = await ctx.call('POST', '/auth/login', { body: { email: `${role.replace('_', '.')}@saarthimitra.demo`, password: PASSWORD } });
    assert.equal(r.status, 200, `login ${role}`);
    return r.setCookie.split(';')[0];
  };
  return ctx;
}
