// SMS delivery of one-time login codes, and the rule that decides whether a code may ever be shown.
//
// Provider: MSG91 (SM_SMS_PROVIDER=msg91), sending a DLT-approved template through MSG91's Flow API.
// This server creates and checks the codes itself (only a hash is stored); MSG91 only delivers the text.
//
//   MSG91_AUTH_KEY      MSG91 auth key (secret, server only)
//   MSG91_TEMPLATE_ID   the MSG91 template id of the OTP SMS (the template must be DLT approved)
//   MSG91_OTP_VAR       name of the template variable that holds the code (default "otp")
//   MSG91_FLOW_URL      Flow API address (default https://control.msg91.com/api/v5/flow/)
//
// The request format follows MSG91's Flow API as commonly documented; it has not been tried against a live
// MSG91 account from this codebase yet. Test one real SMS before relying on it.
//
// Security rules enforced here:
//  - In production (NODE_ENV=production, or running on Render) a code is NEVER returned in an API response.
//  - The code is never written to a log, and never put in a URL.
//  - Without a provider in production the server refuses to start (see assertSmsReady), unless
//    SM_ALLOW_START_WITHOUT_SMS=1 is set on purpose; login by phone code is then switched off, not opened up.

/** True on the live service. Render sets RENDER=true, so a missing NODE_ENV there still counts as production. */
export const isProduction = () => process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';

/** @typedef {(phoneDigits: string, code: string) => Promise<void>} Sender */
/** @type {Sender | null} set by tests only */
let testSender = null;
/** Tests only: replaces the SMS provider (null restores the configured one). */
export function setSmsSender(fn) { testSender = fn; }

function msg91() {
  const key = process.env.MSG91_AUTH_KEY?.trim();
  const template = process.env.MSG91_TEMPLATE_ID?.trim();
  if (!key || !template) return null;
  const url = process.env.MSG91_FLOW_URL?.trim() || 'https://control.msg91.com/api/v5/flow/';
  const variable = process.env.MSG91_OTP_VAR?.trim() || 'otp';
  return async (phone, code) => {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { authkey: key, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ template_id: template, short_url: '0', recipients: [{ mobiles: `91${phone}`, [variable]: code }] }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      throw new Error(`MSG91 could not be reached (${err.name})`);
    }
    const body = await res.json().catch(() => null);
    // The answer is logged without the request: it never contains the code.
    if (!res.ok || body?.type === 'error') throw new Error(`MSG91 refused the SMS: HTTP ${res.status} ${String(body?.message ?? '').slice(0, 200)}`);
  };
}

/** The configured sender, or null when no SMS provider is set up. */
export function smsSender() {
  if (testSender) return testSender;
  const provider = (process.env.SM_SMS_PROVIDER ?? '').trim().toLowerCase();
  if (provider === 'msg91') return msg91();
  return null;
}
export const smsConnected = () => !!smsSender();

/** Where a code may be shown on screen instead of sent: local development without a provider, never production. */
export const devCodesAllowed = () => !isProduction() && !smsConnected();

/** App login by OTP is off: production without a provider, explicitly allowed to start that way. */
export const appLoginDisabled = () => isProduction() && !smsConnected();

/** Called at startup. Production without an SMS provider would either leak codes or lock everyone out silently. */
export function assertSmsReady() {
  const provider = (process.env.SM_SMS_PROVIDER ?? '').trim().toLowerCase();
  if (provider && provider !== 'msg91') throw new Error(`SM_SMS_PROVIDER="${provider}" is not supported. Use "msg91".`);
  if (provider === 'msg91' && !smsSender()) throw new Error('SM_SMS_PROVIDER=msg91 needs MSG91_AUTH_KEY and MSG91_TEMPLATE_ID.');
  if (!isProduction()) return smsConnected() ? 'MSG91' : 'off (development: login codes are shown on screen)';
  if (smsConnected()) return 'MSG91';
  if (process.env.SM_ALLOW_START_WITHOUT_SMS === '1') return 'OFF: no SMS provider, so login by phone code (mechanics, and the older driver phone login) is switched off; driver email login is not affected';
  throw new Error('No SMS provider is configured for production (set SM_SMS_PROVIDER=msg91, MSG91_AUTH_KEY and MSG91_TEMPLATE_ID). '
    + 'Refusing to start, because app login would otherwise be impossible. To start anyway with login by phone code switched off, set SM_ALLOW_START_WITHOUT_SMS=1.');
}
