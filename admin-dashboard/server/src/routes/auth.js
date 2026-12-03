import { Router } from 'express';
import { getDb, nowIso, tx } from '../db/index.js';
import {
  verifyPassword, burnPasswordCheck, hashPassword, randomToken, sha256, passwordPolicyError,
} from '../lib/security.js';
import { createSession, destroySession, requireAuth } from '../lib/session.js';
import { HttpError, badRequest, str } from '../lib/http.js';
import { audit } from '../lib/audit.js';

const router = Router();

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const RESET_TOKEN_MINUTES = 30;

// Per-IP throttle for login / reset endpoints (in-memory; per server instance).
const ipHits = new Map();
function throttle(req, limit = 20, windowMs = 15 * 60000) {
  const key = `${req.path}:${req.ip}`;
  const now = Date.now();
  const hit = ipHits.get(key);
  if (!hit || now - hit.start > windowMs) {
    ipHits.set(key, { start: now, count: 1 });
    return;
  }
  hit.count += 1;
  if (hit.count > limit) {
    throw new HttpError(429, 'Too many attempts from this network. Please wait a few minutes and try again.', 'rate_limited');
  }
}

const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

function logLogin(req, staffId, email, success, reason) {
  getDb()
    .prepare(`INSERT INTO login_history (staff_id, email, success, reason, ip, user_agent, created_at)
              VALUES (?,?,?,?,?,?,?)`)
    .run(staffId, email, success ? 1 : 0, reason ?? null, req.ip ?? null,
      String(req.get('user-agent') ?? '').slice(0, 300), nowIso());
}

const INVALID = 'Incorrect email or password.';

router.post('/login', async (req, res) => {
  throttle(req);
  const email = str(req.body?.email, 'Email', { required: true, max: 200 }).toLowerCase();
  const password = req.body?.password;
  if (typeof password !== 'string' || !password) throw badRequest('Password is required.');
  if (!validEmail(email)) throw badRequest('Enter a valid email address.');
  const remember = req.body?.remember === true;

  const db = getDb();
  const staff = db.prepare('SELECT * FROM staff WHERE email = ?').get(email);
  if (!staff) {
    await burnPasswordCheck(password);
    logLogin(req, null, email, false, 'unknown_email');
    throw new HttpError(401, INVALID, 'invalid_credentials');
  }
  if (staff.locked_until && Date.parse(staff.locked_until) > Date.now()) {
    logLogin(req, staff.id, email, false, 'locked');
    const mins = Math.ceil((Date.parse(staff.locked_until) - Date.now()) / 60000);
    throw new HttpError(423, `Too many failed attempts. This account is locked for ${mins} more minute${mins === 1 ? '' : 's'}.`, 'locked');
  }
  const ok = await verifyPassword(password, staff.password_hash);
  if (!ok) {
    const attempts = staff.failed_attempts + 1;
    const lock = attempts >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null;
    db.prepare('UPDATE staff SET failed_attempts = ?, locked_until = ? WHERE id = ?')
      .run(lock ? 0 : attempts, lock, staff.id);
    logLogin(req, staff.id, email, false, lock ? 'bad_password_locked' : 'bad_password');
    if (lock) throw new HttpError(423, `Too many failed attempts. This account is locked for ${LOCK_MINUTES} minutes.`, 'locked');
    throw new HttpError(401, INVALID, 'invalid_credentials');
  }
  if (staff.status !== 'active') {
    logLogin(req, staff.id, email, false, 'disabled');
    throw new HttpError(403, 'This staff account is disabled. Contact a Super Admin.', 'disabled');
  }

  db.prepare('UPDATE staff SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?')
    .run(nowIso(), staff.id);
  logLogin(req, staff.id, email, true);
  createSession(req, res, staff.id, remember);
  res.json({ ok: true });
});

router.post('/logout', (req, res) => {
  if (req.staff) audit(req, 'auth.logout', { entityType: 'staff', entityId: req.staff.id, summary: 'Signed out' });
  destroySession(req, res);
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
  const staff = db.prepare('SELECT id, password_hash FROM staff WHERE id = ?').get(req.staff.id);
  if (!(await verifyPassword(current, staff.password_hash))) {
    throw new HttpError(400, 'Your current password is incorrect.', 'wrong_password');
  }
  const hash = await hashPassword(next);
  const keep = sha256(String(req.headers.cookie ?? '').match(/sm_admin_sid=([^;]+)/)?.[1] ?? '');
  tx((d) => {
    d.prepare('UPDATE staff SET password_hash = ?, password_changed_at = ?, must_change_password = 0 WHERE id = ?')
      .run(hash, nowIso(), staff.id);
    // Sign out every other session; keep this one.
    d.prepare('DELETE FROM sessions WHERE staff_id = ? AND id_hash <> ?').run(staff.id, keep);
    audit(req, 'auth.password_change', { entityType: 'staff', entityId: staff.id, summary: 'Changed own password' });
  });
  res.json({ ok: true });
});

// Forgot password. Always returns the same response so it cannot be used to
// discover staff emails. NOTE: no email provider is configured for this
// project yet; outside production the reset link is printed to the server
// console so the flow can be exercised end to end.
router.post('/forgot-password', (req, res) => {
  throttle(req, 10);
  const email = str(req.body?.email, 'Email', { required: true, max: 200 }).toLowerCase();
  if (!validEmail(email)) throw badRequest('Enter a valid email address.');
  const db = getDb();
  const staff = db.prepare("SELECT id FROM staff WHERE email = ? AND status = 'active'").get(email);
  if (staff) {
    const token = randomToken();
    db.prepare('INSERT INTO password_resets (token_hash, staff_id, created_at, expires_at) VALUES (?,?,?,?)')
      .run(sha256(token), staff.id, nowIso(), new Date(Date.now() + RESET_TOKEN_MINUTES * 60000).toISOString());
    if (process.env.NODE_ENV !== 'production') {
      const base = process.env.SM_PUBLIC_URL ?? 'http://localhost:5174';
      console.log(`\n[password-reset] No email provider configured. Reset link for ${email} (valid ${RESET_TOKEN_MINUTES} min):\n  ${base}/reset-password?token=${token}\n`);
    }
  }
  res.json({
    ok: true,
    message: 'If that email belongs to an active staff account, a reset link has been issued.',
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
  const row = db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(sha256(token));
  if (!row || row.used_at || Date.parse(row.expires_at) <= Date.now()) {
    throw new HttpError(400, 'This reset link is invalid or has expired. Request a new one.', 'invalid_token');
  }
  const hash = await hashPassword(password);
  tx((d) => {
    d.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').run(nowIso(), row.token_hash);
    d.prepare('UPDATE staff SET password_hash = ?, password_changed_at = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?')
      .run(hash, nowIso(), row.staff_id);
    d.prepare('DELETE FROM sessions WHERE staff_id = ?').run(row.staff_id); // sign out everywhere
    audit({ staff: { id: row.staff_id }, ip: req.ip }, 'auth.password_reset', {
      entityType: 'staff', entityId: row.staff_id, summary: 'Reset password via reset link',
    });
  });
  res.json({ ok: true });
});

export default router;
