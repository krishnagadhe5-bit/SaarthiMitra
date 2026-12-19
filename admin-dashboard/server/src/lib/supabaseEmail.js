// Driver email codes sent and checked by Supabase Auth (the app asks Supabase for the code; Supabase
// emails it through the SMTP set up in the Supabase dashboard). This server never sends that email.
//
// Flow: the app calls /auth/email/supabase/start (this server checks the form and, for a registration,
// keeps it for 15 minutes), asks Supabase to email a code, checks the code with Supabase, and sends the
// Supabase access token to /auth/email/supabase/finish. Here the token is checked with Supabase itself
// (GET /auth/v1/user), and only an email Supabase has confirmed is trusted.
//
// On Render it uses SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, which the server already has for file storage.
// For a local test without the secret key: SUPABASE_AUTH_URL and SUPABASE_PUBLISHABLE_KEY (both public). That
// is enough, because Supabase itself checks the driver's token, and it keeps file storage on the computer
// (setting SUPABASE_URL locally would also move file storage to Supabase).
import { getDb, nowIso } from '../db/index.js';
import { AppError } from './mobile.js';

const MINUTES = 15;
const MAX_PER_HOUR = 5;
const HOUR_MS = 3600000;
const MARK = 'supabase'; // stored instead of a code hash: Supabase holds the code for this attempt

const base = () => (process.env.SUPABASE_AUTH_URL || process.env.SUPABASE_URL || '').replace(/\/$/, '');
const key = () => process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '';
export const supabaseEmailConfigured = () => !!(base() && key());

/** Records the start of a Supabase sign-in; for a registration the form waits here until the code is confirmed. */
export async function startSupabaseEmail(email, purpose, payload = null) {
  if (!supabaseEmailConfigured()) throw new AppError(503, 'Email verification is not set up on the server yet. Please try again later.', 'EMAIL_NOT_CONFIGURED');
  const db = getDb();
  const now = Date.now();
  const prev = await db.prepare('SELECT window_start, send_count FROM app_email_codes WHERE email = ?').get(email);
  const sameWindow = !!prev && now - Date.parse(prev.window_start) < HOUR_MS;
  if (sameWindow && prev.send_count >= MAX_PER_HOUR) {
    throw new AppError(429, 'Too many codes were requested for this email. Please try again in an hour.', 'OTP_RATE_LIMIT');
  }
  await db.prepare(`INSERT INTO app_email_codes (email, purpose, code_hash, payload, attempts, sent_at, expires_at, verified_at, window_start, send_count)
      VALUES (?,?,?,?,0,?,?,NULL,?,?)
      ON CONFLICT (email) DO UPDATE SET purpose = excluded.purpose, code_hash = excluded.code_hash,
        payload = COALESCE(excluded.payload, app_email_codes.payload), attempts = 0, sent_at = excluded.sent_at,
        expires_at = excluded.expires_at, verified_at = NULL, window_start = excluded.window_start, send_count = excluded.send_count`)
    .run(email, purpose, MARK, payload ? JSON.stringify(payload) : null, new Date(now).toISOString(),
      new Date(now + MINUTES * 60000).toISOString(), sameWindow ? prev.window_start : new Date(now).toISOString(), sameWindow ? prev.send_count + 1 : 1);
  return { sent: false, channel: 'supabase', expiresInSeconds: MINUTES * 60, resendAfterSeconds: 60 };
}

/** The email Supabase confirmed for this access token. Throws when the token is not a valid, confirmed sign-in. */
export async function confirmedEmailOf(accessToken) {
  if (!supabaseEmailConfigured()) throw new AppError(503, 'Email verification is not set up on the server yet. Please try again later.', 'EMAIL_NOT_CONFIGURED');
  const bad = () => new AppError(401, 'This sign-in could not be confirmed. Please request a new code.', 'EMAIL_NOT_CONFIRMED');
  if (typeof accessToken !== 'string' || accessToken.length < 20 || accessToken.length > 4096) throw bad();
  let res;
  try {
    res = await fetch(`${base()}/auth/v1/user`, {
      headers: { apikey: key(), authorization: `Bearer ${accessToken}`, accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    console.error(`Supabase sign-in could not be checked: Supabase could not be reached (${e.name}).`);
    throw new AppError(502, 'We could not confirm the code right now. Please try again in a moment.', 'EMAIL_CHECK_FAILED');
  }
  if (res.status === 401 || res.status === 403) throw bad();
  if (!res.ok) {
    console.error(`Supabase sign-in could not be checked: Supabase answered ${res.status}.`);
    throw new AppError(502, 'We could not confirm the code right now. Please try again in a moment.', 'EMAIL_CHECK_FAILED');
  }
  const user = await res.json().catch(() => null);
  const email = String(user?.email ?? '').trim().toLowerCase();
  // Only an address Supabase has confirmed (the code was entered) counts.
  if (!email || !(user.email_confirmed_at || user.confirmed_at)) throw bad();
  return email;
}

/** The registration form kept by startSupabaseEmail, once (it is cleared when the account is created). */
export async function pendingRegistration(email) {
  const row = await getDb().prepare('SELECT * FROM app_email_codes WHERE email = ?').get(email);
  if (!row || row.code_hash !== MARK || row.purpose !== 'REGISTER' || !row.payload) return null;
  if (Date.parse(row.expires_at) < Date.now()) return null;
  return JSON.parse(row.payload);
}

// A confirmed sign-in also restarts the hourly count: the limit stops strangers flooding an inbox with codes,
// and only the inbox owner can confirm one.
export const finishSupabaseEmail = async (db, email) => {
  const now = nowIso();
  await db.prepare("UPDATE app_email_codes SET payload = NULL, verified_at = ?, send_count = 0, window_start = ? WHERE email = ? AND code_hash = 'supabase'").run(now, now, email);
};
