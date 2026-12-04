import { HttpError } from './http.js';

// Per-IP throttle (in-memory; per server instance).
const ipHits = new Map();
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
