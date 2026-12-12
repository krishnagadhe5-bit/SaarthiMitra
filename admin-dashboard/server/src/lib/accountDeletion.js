// Driver account deletion. The `users` row is kept but anonymised, because service requests,
// payments and support tickets point at it and are business records that must stay readable for
// mechanics, finance and audit. Everything that identifies the person is removed or blanked.
import { getDb, tx, nowIso, afterCommit } from '../db/index.js';
import { ACTIVE_STATUSES } from './constants.js';
import { removeStoredFiles } from './storage.js';
import { AppError } from './mobile.js';
import { unusedPaths } from './mechanicMedia.js';

export const DELETE_PURPOSE = 'DELETE_ACCOUNT';
const VERIFIED_WINDOW_MS = 10 * 60000; // the OTP check stays valid this long

/** Things that must be finished before the account can go. Returns a user-readable message or null. */
export async function deletionBlocker(db, userId) {
  const active = (await db.prepare(`SELECT COUNT(*) AS n FROM requests WHERE user_id = ? AND status IN ${ACTIVE_STATUSES}`).get(userId)).n;
  if (active > 0) return { code: 'ACTIVE_REQUEST', message: 'You have a service request in progress. Please wait for it to finish or cancel it, then try again.' };
  const disputes = (await db.prepare("SELECT COUNT(*) AS n FROM support_tickets WHERE user_id = ? AND status IN ('open','in_progress','waiting')").get(userId)).n;
  if (disputes > 0) return { code: 'OPEN_DISPUTE', message: 'You have an open support case or complaint. Please let it be resolved first, then try again.' };
  return null;
}

/** True when this phone passed the deletion OTP check recently. Does not consume it. */
export async function hasVerifiedDeletionOtp(db, phone) {
  const row = await db.prepare("SELECT purpose, verified_at FROM app_otps WHERE actor_type = 'driver' AND phone = ?").get(phone);
  return !!row && row.purpose === DELETE_PURPOSE && !!row.verified_at && Date.now() - Date.parse(row.verified_at) <= VERIFIED_WINDOW_MS;
}

/** The same check for a driver whose code went to their verified email. */
export async function hasVerifiedDeletionEmail(db, email) {
  const row = await db.prepare('SELECT purpose, verified_at FROM app_email_codes WHERE email = ?').get(email);
  return !!row && row.purpose === DELETE_PURPOSE && !!row.verified_at && Date.now() - Date.parse(row.verified_at) <= VERIFIED_WINDOW_MS;
}

/**
 * Deletes (anonymises) the driver's account in one transaction. The caller is already signed in as this
 * user and has passed the deletion OTP. Safe to call again: a deleted account answers `already`.
 */
export async function deleteDriverAccount(userId, phone) {
  let filePaths = [];
  const out = await tx(async (db) => {
    const user = await db.prepare('SELECT id, deleted_at, email, email_verified_at FROM users WHERE id = ?').get(userId);
    if (!user) throw new AppError(404, 'Account not found.', 'NOT_FOUND');
    if (user.deleted_at) return { already: true };
    const email = String(user.email ?? '').trim().toLowerCase();
    const verified = user.email_verified_at ? await hasVerifiedDeletionEmail(db, email) : await hasVerifiedDeletionOtp(db, phone);
    if (!verified) throw new AppError(403, 'Please verify the OTP again to delete your account.', 'VERIFICATION_REQUIRED');
    const blocker = await deletionBlocker(db, userId);
    if (blocker) throw new AppError(409, blocker.message, blocker.code);

    filePaths = (await db.prepare("SELECT file_path FROM app_files WHERE actor_type = 'driver' AND actor_id = ?").all(userId)).map((f) => f.file_path);
    // Breakdown photos the driver attached to their requests (they show the truck, plate and place). The mechanic's
    // completion photos are the mechanic's own work record and stay.
    const photoRows = await db.prepare(`SELECT m.id, m.file_path FROM request_media m JOIN requests r ON r.id = m.request_id
      WHERE r.user_id = ? AND m.kind = 'request'`).all(userId);
    for (const p of photoRows) await db.prepare('DELETE FROM request_media WHERE id = ?').run(p.id);
    filePaths.push(...await unusedPaths(db, photoRows.map((p) => p.file_path)));
    const now = nowIso();

    // Personal data: removed.
    await db.prepare("DELETE FROM app_files WHERE actor_type = 'driver' AND actor_id = ?").run(userId);
    await db.prepare("DELETE FROM app_sessions WHERE actor_type = 'driver' AND actor_id = ?").run(userId);
    await db.prepare("DELETE FROM app_devices WHERE actor_type = 'driver' AND actor_id = ?").run(userId);
    await db.prepare("DELETE FROM app_notifications WHERE actor_type = 'driver' AND actor_id = ?").run(userId);
    await db.prepare("DELETE FROM app_otps WHERE actor_type = 'driver' AND phone = ?").run(phone);
    if (email) await db.prepare('DELETE FROM app_email_codes WHERE email = ?').run(email);
    await db.prepare('DELETE FROM driver_profiles WHERE user_id = ?').run(userId);
    await db.prepare('DELETE FROM driver_trucks WHERE user_id = ?').run(userId);
    await db.prepare('UPDATE driver_verification_history SET truck_reg = NULL WHERE user_id = ?').run(userId);
    await db.prepare('UPDATE ai_conversations SET user_id = NULL, first_question = NULL WHERE user_id = ?').run(userId);

    // Request records stay (mechanics' job history and payments depend on them) without where the driver was or what they drove.
    await db.prepare('UPDATE requests SET address = NULL, lat = NULL, lng = NULL, vehicle_number = NULL, vehicle_model = NULL, description = NULL WHERE user_id = ?').run(userId);
    await db.prepare('UPDATE request_app SET truck = NULL, location = NULL WHERE user_id = ?').run(userId);

    // The account row itself: anonymised, closed, and its phone number freed.
    await db.prepare(`UPDATE users SET name = 'Deleted account', email = NULL, email_verified_at = NULL, phone = ?, city = NULL, vehicle_type = NULL, vehicle_number = NULL,
      vehicle_model = NULL, status = 'inactive', blocked = 0, block_reason = NULL, last_active_at = NULL, deleted_at = ? WHERE id = ?`)
      .run(`deleted-${userId}`, now, userId);

    // Audit trail: who (by id only) and when. No personal details.
    await db.prepare(`INSERT INTO audit_logs (staff_id, action, entity_type, entity_id, summary, details, ip, created_at)
      VALUES (NULL, 'driver.account_deleted', 'user', ?, 'Driver deleted their own account', NULL, NULL, ?)`).run(String(userId), now);

    afterCommit(() => removeStoredFiles(filePaths));
    return { already: false, deletedAt: now };
  });
  return out;
}

export const userIsDeleted = async (userId) => !!(await getDb().prepare('SELECT deleted_at FROM users WHERE id = ?').get(userId))?.deleted_at;
