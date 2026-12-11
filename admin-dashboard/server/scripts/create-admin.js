// Create a staff account.
//   npm run create-admin -- --email you@company.com --name "Your Name" [--role super_admin]
//   npm run create-admin -- --reset-password --email you@company.com     (existing account: new password, unlocks it, signs it out everywhere)
// Password: taken from the SM_ADMIN_PASSWORD environment variable, or generated and printed once.
import { parseArgs } from 'node:util';
import { initDb, nowIso } from '../src/db/index.js';
import { hashPassword, generatePassword, passwordPolicyError } from '../src/lib/security.js';
import { ROLES, isRole } from '../src/lib/rbac.js';

const { values } = parseArgs({
  options: { email: { type: 'string' }, name: { type: 'string' }, role: { type: 'string', default: 'super_admin' }, 'reset-password': { type: 'boolean', default: false } },
});

const fail = (msg) => { console.error(`Error: ${msg}`); process.exit(1); };
const email = values.email?.trim().toLowerCase();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('--email is required and must be valid.');
if (!values['reset-password'] && !values.name?.trim()) fail('--name is required.');
if (!values['reset-password'] && !isRole(values.role)) fail(`--role must be one of: ${Object.keys(ROLES).join(', ')}`);

const provided = process.env.SM_ADMIN_PASSWORD;
const password = provided || generatePassword();
const policy = passwordPolicyError(password);
if (policy) fail(policy);

const db = await initDb();
if (values['reset-password']) {
  const row = await db.prepare('SELECT id FROM staff WHERE email = ?').get(email);
  if (!row) fail(`No staff account for ${email}.`);
  await db.prepare("UPDATE staff SET password_hash = ?, password_changed_at = ?, failed_attempts = 0, locked_until = NULL, status = 'active', must_change_password = ? WHERE id = ?")
    .run(await hashPassword(password), nowIso(), provided ? 0 : 1, row.id);
  await db.prepare('DELETE FROM sessions WHERE staff_id = ?').run(row.id);
  await db.prepare(`INSERT INTO audit_logs (staff_id, action, entity_type, entity_id, summary, details, ip, created_at) VALUES (?,?,?,?,?,?,?,?)`)
    .run(row.id, 'auth.password_reset', 'staff', String(row.id), 'Password reset from the server command line', null, null, nowIso());
  console.log(`Password reset for ${email}; the account is active and unlocked.`);
  if (!provided) console.log(`Temporary password (shown once, must be changed at next sign-in): ${password}`);
  await db.close();
  process.exit(0);
}
if (await db.prepare('SELECT 1 FROM staff WHERE email = ?').get(email)) fail(`A staff account for ${email} already exists.`);
await db.prepare(`INSERT INTO staff (email, name, role, password_hash, created_at, password_changed_at) VALUES (?,?,?,?,?,?)`)
  .run(email, values.name.trim(), values.role, await hashPassword(password), nowIso(), nowIso());

console.log(`Created ${ROLES[values.role].label} account: ${email}`);
if (!provided) console.log(`Temporary password (shown once): ${password}`);
await db.close();
