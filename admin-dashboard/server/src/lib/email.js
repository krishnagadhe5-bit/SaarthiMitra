// Outgoing email, through Brevo's HTTPS API (SMTP ports are blocked on some hosts).
// Needs BREVO_API_KEY and MAIL_FROM (a sender address verified in Brevo). Without them no email
// can be sent and the email login says so. Message bodies are never logged: they carry codes.
import { AppError } from './mobile.js';

let override = null;
/** Tests replace the sender so no real email leaves the machine. Pass null to undo. */
export const setMailSender = (fn) => { override = fn; };
export const emailConfigured = () => !!override || !!(process.env.BREVO_API_KEY && process.env.MAIL_FROM);

const failed = () => new AppError(502, 'We could not send the email right now. Please try again in a moment.', 'EMAIL_SEND_FAILED');

export async function sendMail({ to, subject, text }) {
  if (override) {
    try { await override({ to, subject, text }); } catch { throw failed(); }
    return;
  }
  let res;
  try {
    res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'SaarthiMitra', email: process.env.MAIL_FROM }, to: [{ email: to }], subject, textContent: text }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    console.error(`Email was not sent: the email service could not be reached (${e.name}).`);
    throw failed();
  }
  if (!res.ok) {
    console.error(`Email was not sent: the email service answered ${res.status}. Check BREVO_API_KEY and MAIL_FROM.`);
    throw failed();
  }
}
