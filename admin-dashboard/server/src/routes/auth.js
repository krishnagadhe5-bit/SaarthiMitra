import { Router } from 'express';
import { track } from '../lib/analytics.js';
import { getDb, nowIso, tx } from '../db/index.js';
import {
  verifyPassword, burnPasswordCheck, hashPassword, randomToken, sha256, passwordPolicyError,
} from '../lib/security.js';
import { createSession, destroySession, requireAuth } from '../lib/session.js';
import { HttpError, badRequest, str } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { throttle } from '../lib/throttle.js';

const router = Router();

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const RESET_TOKEN_MINUTES = 30;

const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

async function logLogin(req, staffId, email, success, reason) {
  await getDb()
    .prepare(`INSERT INTO login_history (staff_id, email, success, reason, ip, user_agent, created_at)
              VALUES (?,?,?,?,?,?,?)`)
    .run(staffId, email, success ? 1 : 0, reason ?? null, req.ip ?? null,
      String(req.get('user-agent') ?? '').slice(0, 300), nowIso());
}

const INVALID = 'Incorrect email or password.';

// Wrong passwords are counted per email AND network address, for real and unknown emails alike. So the answer never
// shows whether an email belongs to staff, and nobody can lock a staff member out from another network. (Each network
// is also limited by throttle(). In memory: a restart forgets the counts.)
const failures = new Map(); // `${email}|${ip}` -> { count, until }
const lockedMinutes = (key) => {
  const f = failures.get(key);
  if (!f?.until) return 0;
  if (f.until <= Date.now()) { failures.delete(key); return 0; }
  return Math.ceil((f.until - Date.now()) / 60000);
};
function countFailure(key) {
  if (failures.size > 50_000) for (const [k, f] of failures) if (!f.until || f.until <= Date.now()) failures.delete(k);
  const f = failures.get(key) ?? { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= MAX_FAILED) { f.count = 0; f.until = Date.now() + LOCK_MINUTES * 60000; }
  failures.set(key, f);
  return lockedMinutes(key);
}
const tooMany = (mins) => new HttpError(423, `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`, 'locked');
/** Tests only. */
export const clearLoginFailures = () => failures.clear();

router.post('/login', async (req, res) => {
  throttle(req);
  const email = str(req.body?.email, 'Email', { required: true, max: 200 }).toLowerCase();
  const password = req.body?.password;
  if (typeof password !== 'string' || !password) throw badRequest('Password is required.');
  if (!validEmail(email)) throw badRequest('Enter a valid email address.');
  const remember = req.body?.remember === true;

  const db = getDb();
  const staff = await db.prepare('SELECT * FROM staff WHERE email = ?').get(email);
  const key = `${email}|${req.ip ?? ''}`;
  const waiting = lockedMinutes(key);
  if (waiting) {
    await burnPasswordCheck(password); // the same time as a real check
    await logLogin(req, staff?.id ?? null, email, false, 'locked');
    throw tooMany(waiting);
  }
  const ok = staff ? await verifyPassword(password, staff.password_hash) : (await burnPasswordCheck(password), false);
  if (!ok) {
    const locked = countFailure(key);
    await logLogin(req, staff?.id ?? null, email, false, !staff ? 'unknown_email' : locked ? 'bad_password_locked' : 'bad_password');
    if (locked) throw tooMany(locked);
    throw new HttpError(401, INVALID, 'invalid_credentials');
  }
  failures.delete(key);
  if (staff.status !== 'active') {
    await logLogin(req, staff.id, email, false, 'disabled');
    throw new HttpError(403, 'This staff account is disabled. Contact a Super Admin.', 'disabled');
  }

  await db.prepare('UPDATE staff SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?')
    .run(nowIso(), staff.id);
  await logLogin(req, staff.id, email, true);
  await createSession(req, res, staff.id, remember);
  track('admin_console', staff.id, 'login', { method: 'password' });
  res.json({ ok: true });
});

router.post('/logout', async (req, res) => {
  if (req.staff) await audit(req, 'auth.logout', { entityType: 'staff', entityId: req.staff.id, summary: 'Signed out' });
  await destroySession(req, res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ staff: req.staff });
});

// Signed-in password change. Also clears a temporary password set by an admin.
router.post('/change-password', requireAuth, async (req, res) => {
  throttle(req, 10);
  const current = req.body?.currentPassword;
  const next = req.body?.newPassword;
  if (typeof current !== 'string' || !current) throw badRequest('Enter your current password.');
  const policy = passwordPolicyError(next);
  if (policy) throw badRequest(policy);
  if (current === next) throw badRequest('Choose a password different from your current one.');
  const db = getDb();
  const staff = await db.prepare('SELECT id, password_hash FROM staff WHERE id = ?').get(req.staff.id);
  if (!(await verifyPassword(current, staff.password_hash))) {
    throw new HttpError(400, 'Your current password is incorrect.', 'wrong_password');
  }
  const hash = await hashPassword(next);
  const keep = sha256(String(req.headers.cookie ?? '').match(/sm_admin_sid=([^;]+)/)?.[1] ?? '');
  await tx(async (d) => {
    await d.prepare('UPDATE staff SET password_hash = ?, password_changed_at = ?, must_change_password = 0 WHERE id = ?')
      .run(hash, nowIso(), staff.id);
    // Sign out every other session; keep this one.
    await d.prepare('DELETE FROM sessions WHERE staff_id = ? AND id_hash <> ?').run(staff.id, keep);
    await audit(req, 'auth.password_change', { entityType: 'staff', entityId: staff.id, summary: 'Changed own password' });
  });
  res.json({ ok: true });
});

// Forgot password. Always returns the same response so it cannot be used to
// discover staff emails. NOTE: no email provider is configured for this
// project yet; outside production the reset link is printed to the server
// console so the flow can be exercised end to end.
router.post('/forgot-password', async (req, res) => {
  throttle(req, 10);
  const email = str(req.body?.email, 'Email', { required: true, max: 200 }).toLowerCase();
  if (!validEmail(email)) throw badRequest('Enter a valid email address.');
  const db = getDb();
  const staff = await db.prepare("SELECT id FROM staff WHERE email = ? AND status = 'active'").get(email);
  if (staff) {
    const token = randomToken();
    await db.prepare('INSERT INTO password_resets (token_hash, staff_id, created_at, expires_at) VALUES (?,?,?,?)')
      .run(sha256(token), staff.id, nowIso(), new Date(Date.now() + RESET_TOKEN_MINUTES * 60000).toISOString());
    if (process.env.NODE_ENV !== 'production') {
      const base = process.env.SM_PUBLIC_URL ?? 'http://localhost:5174';
      console.log(`\n[password-reset] No email provider configured. Reset link for ${email} (valid ${RESET_TOKEN_MINUTES} min):\n  ${base}/reset-password?token=${token}\n`);
    }
  }
  const emailOn = !!process.env.SM_EMAIL_PROVIDER;
  res.json({
    ok: true,
    message: emailOn
      ? 'If that email belongs to an active staff account, a reset link has been issued.'
      : 'No email was sent: email delivery is not set up. A Super Admin, or whoever runs the server, can reset the password (npm run create-admin -- --reset-password --email ...).',
    emailDelivery: process.env.SM_EMAIL_PROVIDER ? 'configured' : 'not_configured',
  });
});

router.post('/reset-password', async (req, res) => {
  throttle(req, 10);
  const token = str(req.body?.token, 'Reset token', { required: true, max: 200 });
  const password = req.body?.password;
  const policy = passwordPolicyError(password);
  if (policy) throw badRequest(policy);

  const db = getDb();
  const row = await db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(sha256(token));
  if (!row || row.used_at || Date.parse(row.expires_at) <= Date.now()) {
    throw new HttpError(400, 'This reset link is invalid or has expired. Request a new one.', 'invalid_token');
  }
  const hash = await hashPassword(password);
  await tx(async (d) => {
    await d.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').run(nowIso(), row.token_hash);
    await d.prepare('UPDATE staff SET password_hash = ?, password_changed_at = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?')
      .run(hash, nowIso(), row.staff_id);
    await d.prepare('DELETE FROM sessions WHERE staff_id = ?').run(row.staff_id); // sign out everywhere
    await audit({ staff: { id: row.staff_id }, ip: req.ip }, 'auth.password_reset', {
      entityType: 'staff', entityId: row.staff_id, summary: 'Reset password via reset link',
    });
  });
  res.json({ ok: true });
});

export default router;
