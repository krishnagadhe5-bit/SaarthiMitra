// A mechanic deleting their own account from the app. The sign-in account, its photos, documents, sessions, devices
// and notices are removed. The `mechanics` row goes too, unless payments or settlements point at it: finance records
// must stay readable, so then it is kept without anything that identifies the person and can never be used again.
import { tx, nowIso, afterCommit } from '../db/index.js';
import { ACTIVE_STATUSES } from './constants.js';
import { removeStoredFiles } from './storage.js';
import { AppError } from './mobile.js';
import { normalizeEmail } from './emailCodes.js';
import { unusedPaths } from './mechanicMedia.js';

/**
 * Deletes the account `accountId`. `confirmedEmail` is the address Supabase just confirmed with a fresh code: it must
 * be the account's own sign-in email.
 */
export async function deleteMechanicAccount(accountId, confirmedEmail) {
  return tx(async (db) => {
    const acc = await db.prepare('SELECT * FROM mechanic_accounts WHERE id = ? FOR UPDATE').get(accountId);
    if (!acc) throw new AppError(404, 'Account not found.', 'NOT_FOUND');
    if (!acc.email) throw new AppError(409, 'This account has no sign-in email. Contact SaarthiMitra support to delete it.', 'NO_EMAIL');
    if (normalizeEmail(confirmedEmail) !== acc.email) {
      throw new AppError(403, 'The code must be sent to the email you sign in with.', 'WRONG_EMAIL');
    }
    const mechanicId = acc.mechanic_id;
    if (mechanicId) {
      await db.prepare('SELECT id FROM mechanics WHERE id = ? FOR UPDATE').get(mechanicId); // no job can be assigned meanwhile
      const active = await db.prepare(`SELECT id FROM requests WHERE mechanic_id = ? AND status IN ${ACTIVE_STATUSES} LIMIT 1`).get(mechanicId);
      if (active) throw new AppError(409, `Finish or give back your current job (${active.id}) before deleting your account.`, 'ACTIVE_JOB');
    }

    const appFiles = (await db.prepare("SELECT file_path FROM app_files WHERE actor_type = 'mechanic' AND actor_id = ?").all(acc.id)).map((f) => f.file_path);
    for (const t of ['app_notifications', 'app_sessions', 'app_devices', 'app_files']) {
      await db.prepare(`DELETE FROM ${t} WHERE actor_type = 'mechanic' AND actor_id = ?`).run(acc.id);
    }
    await db.prepare("DELETE FROM app_otps WHERE actor_type = 'mechanic' AND phone = ?").run(acc.mobile);
    await db.prepare('DELETE FROM app_email_codes WHERE email = ?').run(acc.email);
    await db.prepare('DELETE FROM mechanic_accounts WHERE id = ?').run(acc.id);

    let docFiles = [];
    let kept = false;
    if (mechanicId) {
      docFiles = (await db.prepare('SELECT file_path FROM mechanic_documents WHERE mechanic_id = ?').all(mechanicId)).map((d) => d.file_path);
      await db.prepare("DELETE FROM notification_recipients WHERE recipient_type = 'mechanic' AND recipient_id = ?").run(mechanicId);
      kept = !!(await db.prepare('SELECT 1 FROM transactions WHERE mechanic_id = ?').get(mechanicId)
        || await db.prepare('SELECT 1 FROM payouts WHERE mechanic_id = ?').get(mechanicId));
      if (kept) {
        await db.prepare('DELETE FROM mechanic_documents WHERE mechanic_id = ?').run(mechanicId);
        await db.prepare('DELETE FROM mechanic_categories WHERE mechanic_id = ?').run(mechanicId);
        await db.prepare(`UPDATE mechanics SET name = 'Deleted mechanic', email = NULL, phone = ?, business_name = NULL, area = NULL, lat = NULL, lng = NULL,
          live_lat = NULL, live_lng = NULL, location_updated_at = NULL, location_sharing = 0, availability = 'offline', experience_years = NULL,
          verification_status = 'suspended', status_reason = 'The mechanic deleted their account', pending_change = NULL, pending_change_at = NULL WHERE id = ?`)
          .run(`deleted-${mechanicId}`, mechanicId);
      } else {
        // Past jobs stay in the history without a mechanic, as when staff delete a mechanic (routes/data.js).
        await db.prepare('UPDATE requests SET mechanic_id = NULL WHERE mechanic_id = ?').run(mechanicId);
        await db.prepare('DELETE FROM reviews WHERE mechanic_id = ?').run(mechanicId);
        await db.prepare('DELETE FROM mechanics WHERE id = ?').run(mechanicId); // documents, categories and status history cascade
      }
    }
    const now = nowIso();
    await db.prepare(`INSERT INTO audit_logs (staff_id, action, entity_type, entity_id, summary, details, ip, created_at)
      VALUES (NULL, 'mechanic.account_deleted', 'mechanic', ?, ?, NULL, NULL, ?)`)
      .run(String(mechanicId ?? `account-${acc.id}`), kept ? 'Mechanic deleted their own account (kept without personal details: it has payment records)' : 'Mechanic deleted their own account', now);
    const files = await unusedPaths(db, [...new Set([...appFiles, ...docFiles])]); // a file still used elsewhere stays
    afterCommit(() => removeStoredFiles(files));
    return { deletedAt: now };
  });
}
