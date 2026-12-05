import { getDb, nowIso } from '../db/index.js';

/**
 * Record an administrative action. Call inside the same transaction as the
 * change it describes so the log can never disagree with the data.
 */
export async function audit(req, action, { entityType, entityId, summary, details } = {}) {
  await getDb()
    .prepare(`INSERT INTO audit_logs (staff_id, action, entity_type, entity_id, summary, details, ip, created_at)
              VALUES (?,?,?,?,?,?,?,?)`)
    .run(req.staff?.id ?? null, action, entityType ?? null, entityId == null ? null : String(entityId),
      summary ?? action, details ? JSON.stringify(details) : null, req.ip ?? null, nowIso());
}
