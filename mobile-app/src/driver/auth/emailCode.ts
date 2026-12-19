/**
 * Driver email codes. Two ways, chosen automatically:
 *
 *  - Supabase (when EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY are set): Supabase Auth creates
 *    and emails the 6-digit code through the SMTP set in the Supabase dashboard, and checks it. The SaarthiMitra
 *    server first checks the form (/auth/email/supabase/start) and afterwards receives Supabase's access token
 *    (/auth/email/supabase/finish), confirms it with Supabase and logs the driver in.
 *  - Otherwise: the SaarthiMitra server sends and checks the code itself (/auth/email/*).
 *
 * Only Supabase's PUBLIC key (publishable / anon) is used here; it is meant to be in apps. The secret
 * service-role key stays on the server.
 */
import { api, type RegisterInput } from '../api/endpoints';
import { ApiError } from '../api/errors';
import { LOCAL_MODE } from '../local/config';
import type { AuthTokens, OtpResponse } from '../types';

type Purpose = 'LOGIN' | 'REGISTER';
export type CodeChannel = 'email' | 'demo' | 'supabase';

const supabase = (): { url: string; key: string } | null => {
  const url = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/$/, '');
  const key = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
  return !LOCAL_MODE && /^https:\/\//.test(url) && key ? { url, key } : null;
};
export const supabaseEmailEnabled = () => supabase() !== null;

async function supabaseCall<T>(path: string, body: unknown): Promise<T> {
  const s = supabase();
  if (!s) throw new ApiError('Email codes are not set up in this app.', 0, 'EMAIL_NOT_CONFIGURED');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  let res: Response;
  try {
    res = await fetch(`${s.url}/auth/v1/${path}`, {
      method: 'POST',
      headers: { apikey: s.key, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError('Cannot reach the email service. Check your internet connection and try again.', 0, 'NETWORK', undefined, true);
  } finally {
    clearTimeout(timer);
  }
  const json = (await res.json().catch(() => null)) as (T & { error_code?: string; code?: string | number; msg?: string; message?: string }) | null;
  if (!res.ok) {
    const code = String(json?.error_code ?? json?.code ?? '');
    if (res.status === 429 || /rate_limit/.test(code)) throw new ApiError('Too many codes were requested. Please wait a minute and try again.', 429, 'OTP_COOLDOWN', { retryAfter: 60 });
    if (path === 'verify') throw new ApiError('That code is not correct or has expired. Check the latest email or request a new code.', res.status, 'OTP_INVALID');
    throw new ApiError('We could not send the code right now. Please try again in a moment.', res.status, 'EMAIL_SEND_FAILED');
  }
  return json as T;
}

/** Asks Supabase to email a 6-digit code. New addresses are created in Supabase Auth on the way. */
export const supabaseSend = (email: string) => supabaseCall<object>('otp', { email, create_user: true });

/** Checks the code with Supabase and returns its access token, which the SaarthiMitra server confirms. */
export async function supabaseVerify(email: string, code: string): Promise<string> {
  const session = await supabaseCall<{ access_token?: string }>('verify', { type: 'email', email, token: code });
  if (!session?.access_token) throw new ApiError('That code is not correct or has expired.', 400, 'OTP_INVALID');
  return session.access_token;
}

/** Starts a registration: checks the form with the server, then sends the code. */
export async function startRegistration(form: RegisterInput): Promise<OtpResponse & { channel?: CodeChannel }> {
  if (!supabaseEmailEnabled()) return api.register(form);
  const r = await api.supabaseEmailStart({ purpose: 'REGISTER', ...form });
  if (r.channel === 'supabase') await supabaseSend(form.email ?? '');
  return r;
}

/** Starts a login: the server confirms an account uses this email, then the code is sent. */
export async function startLogin(email: string): Promise<OtpResponse & { channel?: CodeChannel }> {
  if (!supabaseEmailEnabled()) return api.sendEmailCode(email, 'LOGIN');
  const r = await api.supabaseEmailStart({ purpose: 'LOGIN', email });
  if (r.channel === 'supabase') await supabaseSend(email);
  return r;
}

/** Sends a new code for the same sign-in. */
export async function resendCode(email: string, purpose: Purpose, channel?: CodeChannel): Promise<OtpResponse> {
  if (channel !== 'supabase') return api.sendEmailCode(email, purpose);
  await supabaseSend(email);
  return { sent: true, expiresInSeconds: 600, resendAfterSeconds: 60 };
}

/** Checks the code (with Supabase, or with the server) and returns the SaarthiMitra session. */
export async function verifyCode(email: string, code: string, purpose: Purpose, channel?: CodeChannel): Promise<AuthTokens & { isNewUser: boolean }> {
  if (channel !== 'supabase') return api.verifyEmailCode(email, code, purpose);
  return api.supabaseEmailFinish(await supabaseVerify(email, code), purpose);
}
