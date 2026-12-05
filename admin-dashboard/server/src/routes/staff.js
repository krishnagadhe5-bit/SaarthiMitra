import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str, oneOf, intParam, likeTerm, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { ROLES, PERMISSIONS, PERMISSION_GROUPS, isRole } from '../lib/rbac.js';
import { hashPassword, generatePassword } from '../lib/security.js';

const router = Router();
router.use(requirePermission('staff.manage'));

const PUBLIC = `id, email, name, role, status, last_login_at, created_at, locked_until, must_change_password, is_demo`;
const shape = (s) => s && ({ ...s, roleLabel: ROLES[s.role]?.label ?? s.role, must_change_password: !!s.must_change_password,
  locked: !!s.locked_until && Date.parse(s.locked_until) > Date.now() });

async function activeSuperAdmins(db) {
  return (await db.prepare("SELECT COUNT(*) AS n FROM staff WHERE role = 'super_admin' AND status = 'active'").get()).n;
}

router.get('/roles', async (_req, res) => {
  const counts = Object.fromEntries((await getDb().prepare("SELECT role, COUNT(*) AS n FROM staff WHERE status = 'active' GROUP BY role").all()).map((r) => [r.role, r.n]));
  res.json({
    roles: Object.entries(ROLES).map(([id, r]) => ({ id, label: r.label, description: r.description, permissions: r.permissions, activeStaff: counts[id] ?? 0 })),
    permissions: PERMISSIONS,
    groups: PERMISSION_GROUPS,
  });
});

router.get('/', async (req, res) => {
  const db = getDb();
  const where = [];
  const params = [];
  const q = str(req.query.q, 'Search', { max: 100 });
  if (q) { const l = likeTerm(q); where.push(`(name ILIKE ? ESCAPE '\\' OR email ILIKE ? ESCAPE '\\')`); params.push(l, l); }
  const role = oneOf(req.query.role, 'Role', Object.keys(ROLES));
  if (role) { where.push('role = ?'); params.push(role); }
  const status = oneOf(req.query.status, 'Status', ['active', 'disabled']);
  if (status) { where.push('status = ?'); params.push(status); }
  const items = await db.prepare(`SELECT ${PUBLIC} FROM staff ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY status, name`).all(...params);
  res.json({ items: items.map(shape) });
});

router.get('/:id', async (req, res) => {
  const db = getDb();
  const id = intParam(req.params.id, 'staff id');
  const s = await db.prepare(`SELECT ${PUBLIC} FROM staff WHERE id = ?`).get(id);
  if (!s) throw notFound('Staff member');
  const logins = await db.prepare('SELECT id, success, reason, ip, user_agent, created_at FROM login_history WHERE staff_id = ? ORDER BY created_at DESC LIMIT 50').all(id);
  const actions = await db.prepare('SELECT id, action, summary, created_at FROM audit_logs WHERE staff_id = ? ORDER BY created_at DESC LIMIT 25').all(id);
  const sessions = (await db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE staff_id = ? AND expires_at > ?').get(id, nowIso())).n;
  res.json({ staff: shape(s), logins, actions, activeSessions: sessions, isSelf: id === req.staff.id });
});

router.post('/', async (req, res) => {
  const name = str(req.body?.name, 'Name', { required: true, min: 2, max: 100 });
  const email = str(req.body?.email, 'Email', { required: true, max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Enter a valid email address.');
  const role = oneOf(req.body?.role, 'Role', Object.keys(ROLES), { required: true });
  const temp = generatePassword();
  const hash = await hashPassword(temp);
  const id = await tx(async (db) => {
    if (await db.prepare('SELECT 1 FROM staff WHERE email = ?').get(email)) throw conflict('A staff account with that email already exists.');
    const newId = Number((await db.prepare(`INSERT INTO staff (email, name, role, password_hash, must_change_password, created_at) VALUES (?,?,?,?,1,?) RETURNING id`)
      .run(email, name, role, hash, nowIso())).lastInsertRowid);
    await audit(req, 'staff.create', { entityType: 'staff', entityId: newId, summary: `Created ${ROLES[role].label} account for ${name} (${email})` });
    return newId;
  });
  // The temporary password is returned exactly once and never stored in plain text.
  res.status(201).json({ ok: true, id, temporaryPassword: temp });
});

router.patch('/:id', async (req, res) => {
  const id = intParam(req.params.id, 'staff id');
  const role = req.body?.role === undefined ? undefined : oneOf(req.body.role, 'Role', Object.keys(ROLES), { required: true });
  const status = req.body?.status === undefined ? undefined : oneOf(req.body.status, 'Status', ['active', 'disabled'], { required: true });
  if (role === undefined && status === undefined) throw badRequest('Nothing to change.');
  if (id === req.staff.id) throw conflict("You can't change your own role or status. Ask another Super Admin.");

  await tx(async (db) => {
    const s = await db.prepare('SELECT id, name, role, status FROM staff WHERE id = ?').get(id);
    if (!s) throw notFound('Staff member');
    const losesSuper = s.role === 'super_admin' && s.status === 'active'
      && ((role && role !== 'super_admin') || status === 'disabled');
    if (losesSuper && await activeSuperAdmins(db) <= 1) throw conflict('There must always be at least one active Super Admin.');
    if (role && role !== s.role) {
      if (!isRole(role)) throw badRequest('Unknown role.');
      await db.prepare('UPDATE staff SET role = ? WHERE id = ?').run(role, id);
      await audit(req, 'staff.role', { entityType: 'staff', entityId: id, summary: `Changed ${s.name}'s role: ${ROLES[s.role]?.label} → ${ROLES[role].label}`, details: { from: s.role, to: role } });
    }
    if (status && status !== s.status) {
      await db.prepare('UPDATE staff SET status = ? WHERE id = ?').run(status, id);
      if (status === 'disabled') await db.prepare('DELETE FROM sessions WHERE staff_id = ?').run(id); // immediate sign-out
      await audit(req, status === 'disabled' ? 'staff.disable' : 'staff.enable', { entityType: 'staff', entityId: id, summary: `${status === 'disabled' ? 'Disabled' : 'Re-enabled'} ${s.name}` });
    }
  });
  res.json({ ok: true });
});

router.post('/:id/reset-password', async (req, res) => {
  const id = intParam(req.params.id, 'staff id');
  if (id === req.staff.id) throw conflict('Use "Change password" to change your own password.');
  const temp = generatePassword();
  const hash = await hashPassword(temp);
  await tx(async (db) => {
    const s = await db.prepare('SELECT id, name FROM staff WHERE id = ?').get(id);
    if (!s) throw notFound('Staff member');
    await db.prepare('UPDATE staff SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL, password_changed_at = ? WHERE id = ?')
      .run(hash, nowIso(), id);
    await db.prepare('DELETE FROM sessions WHERE staff_id = ?').run(id);
    await audit(req, 'staff.reset_password', { entityType: 'staff', entityId: id, summary: `Issued a temporary password for ${s.name}` });
  });
  res.json({ ok: true, temporaryPassword: temp });
});

router.post('/:id/unlock', async (req, res) => {
  const id = intParam(req.params.id, 'staff id');
  await tx(async (db) => {
    const s = await db.prepare('SELECT id, name, locked_until FROM staff WHERE id = ?').get(id);
    if (!s) throw notFound('Staff member');
    if (!s.locked_until || Date.parse(s.locked_until) <= Date.now()) throw conflict('This account is not locked.');
    await db.prepare('UPDATE staff SET locked_until = NULL, failed_attempts = 0 WHERE id = ?').run(id);
    await audit(req, 'staff.unlock', { entityType: 'staff', entityId: id, summary: `Unlocked ${s.name}'s account` });
  });
  res.json({ ok: true });
});

export default router;
