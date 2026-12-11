// Demo login for the driver app: a listed email signs in with a shared demo password instead of a
// code sent by email. For demos before an email service is connected. OFF unless both are set:
//
//   SM_DEMO_PASSWORD      the demo password (at least 8 characters; a server secret, never in the app)
//   SM_DEMO_LOGIN_EMAILS  the email addresses allowed to use it, separated by commas
//
// Only the listed emails can use the password, so it never opens a real driver's account. Every
// other email keeps the normal email-code login. Tries are limited like codes (5 per attempt,
// 5 attempts per hour), and the password is never returned or logged.
import { createHash, timingSafeEqual } from 'node:crypto';
import { getDb, nowIso } from '../db/index.js';
import { AppError } from './mobile.js';

const MINUTES = 10;
const MAX_TRIES = 5;
const MAX_PER_HOUR = 5;
const HOUR_MS = 3600000;
const MARK = 'demo-password'; // stored instead of a code hash: this attempt is answered with the demo password

const password = () => process.env.SM_DEMO_PASSWORD ?? '';
const listed = () => new Set((process.env.SM_DEMO_LOGIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean));

/** True when this (lower-case) email may sign in with the demo password. */
export const demoLoginFor = (email) => password().length >= 8 && listed().has(email);

/** One line for the startup log. */
export function demoLoginStatus() {
  if (!process.env.SM_DEMO_PASSWORD && !process.env.SM_DEMO_LOGIN_EMAILS) return 'off';
  if (password().length < 8) return 'off (SM_DEMO_PASSWORD must have at least 8 characters)';
  if (!listed().size) return 'off (SM_DEMO_LOGIN_EMAILS lists no email)';
  return `ON for ${listed().size} listed email(s): they sign in with the demo password, no email is sent`;
}

/** Starts a demo sign-in (or registration, with its form in `payload`). Answers like a sent code, with channel "demo". */
export async function startDemoLogin(email, purpose, payload = null) {
  const db = getDb();
  const now = Date.now();
  const prev = await db.prepare('SELECT window_start, send_count FROM app_email_codes WHERE email = ?').get(email);
  const sameWindow = !!prev && now - Date.parse(prev.window_start) < HOUR_MS;
  if (sameWindow && prev.send_count >= MAX_PER_HOUR) {
    throw new AppError(429, 'Too many sign-in attempts for this email. Please try again in an hour.', 'OTP_RATE_LIMIT');
  }
  await db.prepare(`INSERT INTO app_email_codes (email, purpose, code_hash, payload, attempts, sent_at, expires_at, verified_at, window_start, send_count)
      VALUES (?,?,?,?,0,?,?,NULL,?,?)
      ON CONFLICT (email) DO UPDATE SET purpose = excluded.purpose, code_hash = excluded.code_hash,
        payload = COALESCE(excluded.payload, app_email_codes.payload), attempts = 0, sent_at = excluded.sent_at,
        expires_at = excluded.expires_at, verified_at = NULL, window_start = excluded.window_start, send_count = excluded.send_count`)
    .run(email, purpose, MARK, payload ? JSON.stringify(payload) : null, new Date(now).toISOString(),
      new Date(now + MINUTES * 60000).toISOString(), sameWindow ? prev.window_start : new Date(now).toISOString(), sameWindow ? prev.send_count + 1 : 1);
  return { sent: false, channel: 'demo', expiresInSeconds: MINUTES * 60, resendAfterSeconds: 0 };
}

/** True when the email's pending attempt is a demo one (so the app's answer is a password, not a code). */
export async function isDemoAttempt(email) {
  const row = await getDb().prepare('SELECT code_hash FROM app_email_codes WHERE email = ?').get(email);
  return row?.code_hash === MARK && demoLoginFor(email);
}

const digest = (s) => createHash('sha256').update(String(s)).digest();

/** Checks the demo password. Same result shape as verifyEmailCode: the row with its parsed payload. */
export async function verifyDemoPassword(email, purpose, given) {
  const db = getDb();
  const row = await db.prepare('SELECT * FROM app_email_codes WHERE email = ?').get(email);
  const again = () => new AppError(400, 'Please start again.', 'OTP_MISSING');
  if (!row || row.verified_at || row.purpose !== purpose || row.code_hash !== MARK || !demoLoginFor(email)) throw again();
  if (Date.parse(row.expires_at) < Date.now()) throw new AppError(400, 'This sign-in has expired. Please start again.', 'OTP_EXPIRED');
  const counted = await db.prepare('UPDATE app_email_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < ? RETURNING attempts').get(row.id, MAX_TRIES);
  if (!counted) throw new AppError(429, 'Too many wrong attempts. Please start again.', 'OTP_LOCKED');
  if (!timingSafeEqual(digest(given), digest(password()))) {
    throw new AppError(400, 'That password is not correct.', 'OTP_INVALID', { attemptsLeft: MAX_TRIES - counted.attempts });
  }
  const used = await db.prepare('UPDATE app_email_codes SET verified_at = ? WHERE id = ? AND verified_at IS NULL RETURNING id').get(nowIso(), row.id);
  if (!used) throw again();
  return { ...row, payload: row.payload ? JSON.parse(row.payload) : null };
}
