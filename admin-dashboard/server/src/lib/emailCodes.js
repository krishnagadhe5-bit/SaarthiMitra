// One-time codes sent by email for the driver app. Only a hash of the code is stored and the code is
// never written to a log. It is returned to the app only by the test setting below.
import { randomInt } from 'node:crypto';
import { getDb, nowIso } from '../db/index.js';
import { AppError } from './mobile.js';
import { sendMail, emailConfigured } from './email.js';
import { sha256 } from './security.js';

export const CODE_MINUTES = 10;
export const RESEND_SECONDS = 60;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 5;
const HOUR_MS = 3600000;
const NEVER = new Date(0).toISOString();

export const normalizeEmail = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');

// Testing without an email service: SM_DEMO_EMAIL_CODE=on shows each code in the app instead of sending it,
// so anyone who can reach the server can log in with any email. Ignored in production and once email is set up.
export const demoCodes = () => process.env.SM_DEMO_EMAIL_CODE === 'on' && process.env.NODE_ENV !== 'production' && !emailConfigured();

const cooldown = (retryAfter) => new AppError(429, `Please wait ${retryAfter} seconds before asking for a new code.`, 'OTP_COOLDOWN', { retryAfter });

const SUBJECTS = { LOGIN: 'Your SaarthiMitra login code', REGISTER: 'Verify your email for SaarthiMitra', DELETE_ACCOUNT: 'Confirm deleting your SaarthiMitra account' };

/** Creates a new code for this address (replacing any earlier one) and emails it (or, for testing, returns it). */
export async function createEmailCode(email, purpose, payload = null) {
  const demo = demoCodes();
  if (!demo && !emailConfigured()) throw new AppError(503, 'Email verification is not set up on the server yet. Please try again later.', 'EMAIL_NOT_CONFIGURED');
  const db = getDb();
  const now = Date.now();
  const prev = await db.prepare('SELECT sent_at, window_start, send_count FROM app_email_codes WHERE email = ?').get(email);
  const since = prev ? now - Date.parse(prev.sent_at) : Infinity;
  if (since < RESEND_SECONDS * 1000) throw cooldown(Math.ceil((RESEND_SECONDS * 1000 - since) / 1000));
  const sameWindow = !!prev && now - Date.parse(prev.window_start) < HOUR_MS;
  if (sameWindow && prev.send_count >= MAX_SENDS_PER_HOUR) {
    throw new AppError(429, 'Too many codes were requested for this email. Please try again in an hour.', 'OTP_RATE_LIMIT');
  }

  const code = String(randomInt(0, 1000000)).padStart(6, '0');
  // The WHERE makes the cooldown hold even when two requests arrive together.
  const saved = await db.prepare(`INSERT INTO app_email_codes (email, purpose, code_hash, payload, attempts, sent_at, expires_at, verified_at, window_start, send_count)
      VALUES (?,?,?,?,0,?,?,NULL,?,?)
      ON CONFLICT (email) DO UPDATE SET purpose = excluded.purpose, code_hash = excluded.code_hash,
        payload = COALESCE(excluded.payload, app_email_codes.payload), attempts = 0, sent_at = excluded.sent_at,
        expires_at = excluded.expires_at, verified_at = NULL, window_start = excluded.window_start, send_count = excluded.send_count
      WHERE app_email_codes.sent_at <= ?
      RETURNING id`)
    .get(email, purpose, sha256(`${email}:${code}`), payload ? JSON.stringify(payload) : null,
      new Date(now).toISOString(), new Date(now + CODE_MINUTES * 60000).toISOString(),
      sameWindow ? prev.window_start : new Date(now).toISOString(), sameWindow ? prev.send_count + 1 : 1,
      new Date(now - RESEND_SECONDS * 1000).toISOString());
  if (!saved) throw cooldown(RESEND_SECONDS);

  const result = { sent: !demo, channel: 'email', expiresInSeconds: CODE_MINUTES * 60, resendAfterSeconds: RESEND_SECONDS };
  if (demo) return { ...result, devOtp: code };

  try {
    await sendMail({
      to: email,
      subject: SUBJECTS[purpose] ?? SUBJECTS.LOGIN,
      text: `Your SaarthiMitra verification code is ${code}.\n\nIt is valid for ${CODE_MINUTES} minutes. Do not share it with anyone.\n\nIf you did not ask for this code, you can ignore this email.`,
    });
  } catch (e) {
    // Nothing arrived: cancel the code and let the driver retry at once (it still counts toward the hourly limit).
    await db.prepare('UPDATE app_email_codes SET sent_at = ?, expires_at = ? WHERE id = ?').run(NEVER, NEVER, saved.id);
    throw e;
  }
  return result;
}

/** Checks a code. Each code works once; returns its row with the parsed payload. */
export async function verifyEmailCode(email, purpose, code) {
  const db = getDb();
  const row = await db.prepare('SELECT * FROM app_email_codes WHERE email = ?').get(email);
  const missing = () => new AppError(400, 'Please request a new code.', 'OTP_MISSING');
  if (!row || row.verified_at || row.purpose !== purpose) throw missing();
  if (Date.parse(row.expires_at) < Date.now()) throw new AppError(400, 'This code has expired. Request a new one.', 'OTP_EXPIRED');
  // Counted before comparing, so parallel guesses cannot get more than the limit.
  const counted = await db.prepare('UPDATE app_email_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < ? RETURNING attempts').get(row.id, MAX_ATTEMPTS);
  if (!counted) throw new AppError(429, 'Too many wrong attempts. Request a new code.', 'OTP_LOCKED');
  if (row.code_hash !== sha256(`${email}:${String(code ?? '').trim()}`)) {
    throw new AppError(400, 'That code is not correct.', 'OTP_INVALID', { attemptsLeft: MAX_ATTEMPTS - counted.attempts });
  }
  const used = await db.prepare('UPDATE app_email_codes SET verified_at = ? WHERE id = ? AND verified_at IS NULL RETURNING id').get(nowIso(), row.id);
  if (!used) throw missing();
  return { ...row, payload: row.payload ? JSON.parse(row.payload) : null };
}
