import { getDb, nowIso } from '../db/index.js';
import { hashPassword, passwordPolicyError } from './security.js';

/**
 * Creates the first Super Admin from SM_ADMIN_EMAIL and SM_ADMIN_PASSWORD when that account does
 * not exist yet. Meant for hosts where no shell is available to run `npm run create-admin`.
 * An existing account is never changed, so a password changed later in the console stays changed.
 */
export async function ensureAdminFromEnv() {
  const email = process.env.SM_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SM_ADMIN_PASSWORD;
  if (!email && !password) return;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('SM_ADMIN_EMAIL must be a valid email address.');
  if (!password) throw new Error('SM_ADMIN_PASSWORD must be set together with SM_ADMIN_EMAIL.');
  const policy = passwordPolicyError(password);
  if (policy) throw new Error(`SM_ADMIN_PASSWORD: ${policy}`);

  const db = getDb();
  if (await db.prepare('SELECT 1 FROM staff WHERE email = ?').get(email)) return;
  const now = nowIso();
  await db.prepare('INSERT INTO staff (email, name, role, password_hash, created_at, password_changed_at) VALUES (?,?,?,?,?,?)')
    .run(email, process.env.SM_ADMIN_NAME?.trim() || 'Administrator', 'super_admin', await hashPassword(password), now, now);
  console.log(`Created Super Admin account ${email} from SM_ADMIN_EMAIL.`);
}
