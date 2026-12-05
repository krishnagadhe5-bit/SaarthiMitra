// Create a staff account.
//   npm run create-admin -- --email you@company.com --name "Your Name" [--role super_admin]
// Password: taken from the SM_ADMIN_PASSWORD environment variable, or generated and printed once.
import { parseArgs } from 'node:util';
import { initDb, nowIso } from '../src/db/index.js';
import { hashPassword, generatePassword, passwordPolicyError } from '../src/lib/security.js';
import { ROLES, isRole } from '../src/lib/rbac.js';

const { values } = parseArgs({
  options: { email: { type: 'string' }, name: { type: 'string' }, role: { type: 'string', default: 'super_admin' } },
});

const fail = (msg) => { console.error(`Error: ${msg}`); process.exit(1); };
const email = values.email?.trim().toLowerCase();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('--email is required and must be valid.');
if (!values.name?.trim()) fail('--name is required.');
if (!isRole(values.role)) fail(`--role must be one of: ${Object.keys(ROLES).join(', ')}`);

const provided = process.env.SM_ADMIN_PASSWORD;
const password = provided || generatePassword();
const policy = passwordPolicyError(password);
if (policy) fail(policy);

const db = await initDb();
if (await db.prepare('SELECT 1 FROM staff WHERE email = ?').get(email)) fail(`A staff account for ${email} already exists.`);
await db.prepare(`INSERT INTO staff (email, name, role, password_hash, created_at, password_changed_at) VALUES (?,?,?,?,?,?)`)
  .run(email, values.name.trim(), values.role, await hashPassword(password), nowIso(), nowIso());

console.log(`Created ${ROLES[values.role].label} account: ${email}`);
if (!provided) console.log(`Temporary password (shown once): ${password}`);
await db.close();
