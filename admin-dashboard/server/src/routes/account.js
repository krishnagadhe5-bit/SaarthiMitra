import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requireAuth } from '../lib/session.js';
import { str, notFound, conflict } from '../lib/http.js';
import { audit } from '../lib/audit.js';

// The signed-in staff member's own profile, sessions and sign-in history.
const router = Router();
router.use(requireAuth);

const handleOf = (idHash) => idHash.slice(0, 16); // opaque handle; the full hash never leaves the server

router.patch('/profile', (req, res) => {
  const name = str(req.body?.name, 'Name', { required: true, min: 2, max: 100 });
  if (name === req.staff.name) return res.json({ ok: true });
  tx((db) => {
    db.prepare('UPDATE staff SET name = ? WHERE id = ?').run(name, req.staff.id);
    audit(req, 'account.profile', { entityType: 'staff', entityId: req.staff.id, summary: `Changed display name: ${req.staff.name} → ${name}` });
  });
  res.json({ ok: true });
});

router.get('/sessions', (req, res) => {
  const rows = getDb().prepare(`SELECT id_hash, remember, created_at, last_seen_at, expires_at, ip, user_agent
    FROM sessions WHERE staff_id = ? AND expires_at > ? ORDER BY last_seen_at DESC`).all(req.staff.id, nowIso());
  res.json({
    items: rows.map((s) => ({
      id: handleOf(s.id_hash), current: s.id_hash === req.sessionId, remember: !!s.remember,
      created_at: s.created_at, last_seen_at: s.last_seen_at, expires_at: s.expires_at, ip: s.ip, user_agent: s.user_agent,
    })),
  });
});

router.post('/sessions/:id/revoke', (req, res) => {
  const handle = str(req.params.id, 'Session', { required: true, max: 16 });
  tx((db) => {
    const s = db.prepare('SELECT id_hash FROM sessions WHERE staff_id = ? AND substr(id_hash, 1, 16) = ?').get(req.staff.id, handle);
    if (!s) throw notFound('Session');
    if (s.id_hash === req.sessionId) throw conflict('That is this session. Use Sign out instead.');
    db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(s.id_hash);
    audit(req, 'account.session_revoke', { entityType: 'staff', entityId: req.staff.id, summary: 'Signed out one other session' });
  });
  res.json({ ok: true });
});

router.post('/sessions/revoke-others', (req, res) => {
  const n = tx((db) => {
    const r = db.prepare('DELETE FROM sessions WHERE staff_id = ? AND id_hash <> ?').run(req.staff.id, req.sessionId);
    audit(req, 'account.session_revoke_all', { entityType: 'staff', entityId: req.staff.id, summary: `Signed out ${r.changes} other session(s)` });
    return r.changes;
  });
  res.json({ ok: true, revoked: n });
});

router.get('/logins', (req, res) => {
  const items = getDb().prepare(`SELECT id, success, reason, ip, user_agent, created_at FROM login_history
    WHERE staff_id = ? ORDER BY created_at DESC LIMIT 50`).all(req.staff.id);
  res.json({ items });
});

export default router;
