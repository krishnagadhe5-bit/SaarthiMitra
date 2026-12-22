import { getDb, nowIso } from '../db/index.js';
import { randomToken, sha256 } from './security.js';
import { HttpError } from './http.js';
import { permissionsFor, ROLES } from './rbac.js';

export const COOKIE = 'sm_admin_sid';
const SESSION_HOURS = 12;          // absolute lifetime without "remember me"
const REMEMBER_DAYS = 30;          // absolute lifetime with "remember me"
const IDLE_MINUTES = 120;          // idle timeout without "remember me"
const TOUCH_EVERY_MS = 60_000;     // throttle last_seen writes

const secureCookies = () => process.env.NODE_ENV === 'production' || process.env.SM_SECURE_COOKIES === '1';

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      // A damaged cookie is ignored: the visitor is simply not signed in.
    }
  }
  return out;
}

export async function createSession(req, res, staffId, remember) {
  const token = randomToken();
  const now = Date.now();
  const expires = new Date(now + (remember ? REMEMBER_DAYS * 86400000 : SESSION_HOURS * 3600000));
  await getDb()
    .prepare(`INSERT INTO sessions (id_hash, staff_id, remember, created_at, last_seen_at, expires_at, ip, user_agent)
              VALUES (?,?,?,?,?,?,?,?)`)
    .run(sha256(token), staffId, remember ? 1 : 0, nowIso(), nowIso(), expires.toISOString(),
      req.ip ?? null, String(req.get('user-agent') ?? '').slice(0, 300));
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookies(),
    path: '/api',
    // Without "remember me" the cookie is a browser-session cookie; the server still enforces expiry.
    ...(remember ? { expires } : {}),
  });
}

export async function destroySession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) await getDb().prepare('DELETE FROM sessions WHERE id_hash = ?').run(sha256(token));
  res.clearCookie(COOKIE, { path: '/api', httpOnly: true, sameSite: 'strict', secure: secureCookies() });
}

/** Attaches req.staff when a valid session cookie is present. Never rejects. */
export async function loadSession(req, _res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return next();
  const db = getDb();
  const idHash = sha256(token);
  const row = await db.prepare(`
    SELECT s.id_hash, s.remember, s.last_seen_at, s.expires_at,
           st.id, st.email, st.name, st.role, st.status, st.must_change_password
    FROM sessions s JOIN staff st ON st.id = s.staff_id
    WHERE s.id_hash = ?`).get(idHash);
  if (!row) return next();

  const now = Date.now();
  const expired = Date.parse(row.expires_at) <= now
    || (!row.remember && now - Date.parse(row.last_seen_at) > IDLE_MINUTES * 60000)
    || row.status !== 'active';
  if (expired) {
    await db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(idHash);
    return next();
  }
  if (now - Date.parse(row.last_seen_at) > TOUCH_EVERY_MS) {
    await db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?').run(nowIso(), idHash);
  }
  req.sessionId = idHash;
  req.staff = {
    id: row.id, email: row.email, name: row.name, role: row.role,
    roleLabel: ROLES[row.role]?.label ?? row.role,
    permissions: permissionsFor(row.role),
    mustChangePassword: !!row.must_change_password,
  };
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.staff) return next(new HttpError(401, 'Your session has ended. Please sign in again.', 'unauthenticated'));
  next();
}

/** Requires ALL listed permissions. */
export const requirePermission = (...perms) => (req, _res, next) => {
  if (!req.staff) return next(new HttpError(401, 'Your session has ended. Please sign in again.', 'unauthenticated'));
  if (!perms.every((p) => req.staff.permissions.includes(p))) {
    return next(new HttpError(403, 'Your role does not have permission for this action.', 'forbidden'));
  }
  next();
};

/**
 * CSRF defence for cookie-authenticated, state-changing requests:
 * SameSite=Strict cookies + a required custom header (which a cross-site form
 * or simple request cannot set) + an Origin check when the browser sends one.
 */
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-sm-admin') !== '1') {
    return next(new HttpError(403, 'Request blocked: missing admin client header.', 'csrf'));
  }
  const origin = req.get('origin');
  if (origin) {
    const allowed = (process.env.SM_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    let host;
    try { host = new URL(origin).host; } catch { host = null; }
    if (host !== req.get('host') && !allowed.includes(origin)) {
      return next(new HttpError(403, 'Request blocked: cross-origin request.', 'csrf'));
    }
  }
  next();
}

/** Staff holding a temporary password may only use /auth endpoints until they set their own. */
export function passwordChangeGate(req, _res, next) {
  if (req.staff?.mustChangePassword && !req.path.startsWith('/auth/') && req.path !== '/health') {
    return next(new HttpError(403, 'Set a new password before continuing.', 'password_change_required'));
  }
  next();
}
