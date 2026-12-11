// Short-lived links to private files, for places where the app cannot send its sign-in token with the
// request (an <Image uri="..."> in React Native). A link names one file, expires, and is signed with a
// server secret, so it cannot be changed to point at another file or used after it expires.
//
// SM_FILE_LINK_SECRET keeps links valid across restarts. Without it a random secret is made at startup,
// and links stop working after a restart (the app then simply loads its profile again).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const LINK_SECONDS = 60 * 60;
let fallback;
const secret = () => process.env.SM_FILE_LINK_SECRET || (fallback ??= randomBytes(32).toString('hex'));
const sign = (scope, id, exp) => createHmac('sha256', secret()).update(`${scope}:${id}:${exp}`).digest('base64url');

/** Query string that lets the holder open file `id` in `scope` until it expires. */
export function linkQuery(scope, id, seconds = LINK_SECONDS) {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  return `e=${exp}&s=${sign(scope, id, exp)}`;
}

/** True when `e` and `s` are a valid, unexpired signature for file `id` in `scope`. */
export function linkValid(scope, id, e, s) {
  const exp = Number(e);
  if (!Number.isInteger(exp) || exp < Date.now() / 1000 || typeof s !== 'string') return false;
  const want = Buffer.from(sign(scope, id, exp));
  const got = Buffer.from(s);
  return want.length === got.length && timingSafeEqual(want, got);
}
