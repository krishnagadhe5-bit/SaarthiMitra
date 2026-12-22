import { HttpError } from './http.js';

// Per-IP throttle (in-memory; per server instance).
const ipHits = new Map();
/** Tests only. */
export const clearThrottle = () => ipHits.clear();
export function throttle(req, limit = 20, windowMs = 15 * 60000) {
  const key = `${req.baseUrl}${req.path}:${req.ip}`;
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

// Daily cap on codes sent to unauthenticated callers from one address, whatever the number. The per-number limits
// (lib/mobile.js) stop one number being flooded; this stops one address from flooding many numbers. In memory, per server instance.
const dailySends = new Map();
const DAY_MS = 24 * 3600_000;
export function otpSendCap(req) {
  const limit = Number(process.env.SM_OTP_SENDS_PER_IP_DAY) || 150;
  const now = Date.now();
  if (dailySends.size > 50_000) for (const [k, v] of dailySends) if (now - v.start > DAY_MS) dailySends.delete(k);
  const hit = dailySends.get(req.ip);
  if (!hit || now - hit.start > DAY_MS) { dailySends.set(req.ip, { start: now, count: 1 }); return; }
  hit.count += 1;
  if (hit.count > limit) throw new HttpError(429, 'Too many codes were requested from this network today. Please try again tomorrow.', 'OTP_IP_LIMIT');
}
