import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { getDb, tx, nowIso } from '../db/index.js';
import { requireAuth, requirePermission } from '../lib/session.js';
import { str, oneOf, intParam, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { sha256 } from '../lib/security.js';
import { SETTINGS, allSettings, getSetting, writeSetting } from '../lib/settings.js';

const router = Router();

// Any signed-in staff member can read settings (they're not secret); only settings.manage can change them.
router.get('/', requireAuth, async (req, res) => {
  const warnings = [];
  if (!process.env.SM_TRUST_PROXY && req.headers['x-forwarded-for']) {
    warnings.push({ code: 'proxy_untrusted', message: 'The server is behind a proxy but SM_TRUST_PROXY is not set, so every visitor shows the same IP address (audit and sign-in history are not useful and attempt limits are shared). Set SM_TRUST_PROXY=1 on the host.' });
  }
  res.json({ items: await allSettings(), warnings });
});

router.put('/', requirePermission('settings.manage'), async (req, res) => {
  const body = req.body ?? {};
  const keys = Object.keys(body);
  if (!keys.length) throw badRequest('Nothing to change.');
  const changes = (await Promise.all(keys.map(async (k) => {
    if (!Object.hasOwn(SETTINGS, k)) throw badRequest(`Unknown setting "${k}".`);
    const raw = body[k];
    const value = raw === null || raw === '' ? null : SETTINGS[k].parse(raw);
    return { key: k, from: await getSetting(k), to: value };
  }))).filter((c) => c.from !== c.to);
  if (!changes.length) return res.json({ ok: true, changed: 0 });
  await tx(async (db) => {
    for (const c of changes) {
      if (c.to === null) await db.prepare('DELETE FROM settings WHERE key = ?').run(c.key);
      else await writeSetting(db, c.key, c.to, req.staff.id);
      await audit(req, 'settings.update', {
        entityType: 'setting', entityId: c.key,
        summary: `${SETTINGS[c.key].label}: ${c.from ?? 'not set'} → ${c.to ?? 'not set'}`, details: c,
      });
    }
  });
  res.json({ ok: true, changed: changes.length });
});

/* ---------------- Integration keys ---------------- */
const SCOPES = { 'ai.ingest': 'Send AI assistant conversation summaries' };

router.get('/integration-keys', requirePermission('settings.manage'), async (_req, res) => {
  const items = await getDb().prepare(`SELECT k.id, k.name, k.scope, k.prefix, k.created_at, k.last_used_at, k.revoked_at, s.name AS created_by_name
    FROM integration_keys k LEFT JOIN staff s ON s.id = k.created_by ORDER BY k.revoked_at IS NOT NULL, k.created_at DESC`).all();
  res.json({ items, scopes: SCOPES });
});

router.post('/integration-keys', requirePermission('settings.manage'), async (req, res) => {
  const name = str(req.body?.name, 'Name', { required: true, min: 3, max: 80 });
  const scope = oneOf(req.body?.scope, 'Scope', Object.keys(SCOPES), { required: true });
  const prefix = randomBytes(4).toString('hex');
  const key = `smk_${prefix}_${randomBytes(24).toString('base64url')}`;
  const id = await tx(async (db) => {
    const newId = Number((await db.prepare('INSERT INTO integration_keys (name, scope, prefix, key_hash, created_by, created_at) VALUES (?,?,?,?,?,?) RETURNING id')
      .run(name, scope, prefix, sha256(key), req.staff.id, nowIso())).lastInsertRowid);
    await audit(req, 'integration_key.create', { entityType: 'integration_key', entityId: newId, summary: `Created ${scope} key "${name}" (smk_${prefix}…)` });
    return newId;
  });
  // Shown once. Only the hash is kept.
  res.status(201).json({ ok: true, id, key });
});

router.post('/integration-keys/:id/revoke', requirePermission('settings.manage'), async (req, res) => {
  const id = intParam(req.params.id, 'key id');
  await tx(async (db) => {
    const k = await db.prepare('SELECT id, name, revoked_at FROM integration_keys WHERE id = ?').get(id);
    if (!k) throw notFound('Integration key');
    if (k.revoked_at) throw conflict('This key is already revoked.');
    await db.prepare('UPDATE integration_keys SET revoked_at = ? WHERE id = ?').run(nowIso(), id);
    await audit(req, 'integration_key.revoke', { entityType: 'integration_key', entityId: id, summary: `Revoked integration key "${k.name}"` });
  });
  res.json({ ok: true });
});

export default router;
