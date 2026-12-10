// One-time data changes, each run once per database and recorded in schema_migrations.
// Schema changes that are safe to repeat stay in schema.sql / ADDED_COLUMNS (db/index.js).
import { getDb, tx, nowIso } from './index.js';

const MIGRATIONS = [
  {
    // Security fix (December 2026): login codes were returned by the API while no SMS provider was connected,
    // so a session could have been opened by someone who did not own the phone number. Every driver and
    // mechanic app session is ended and every pending code is withdrawn; users simply sign in again.
    id: '2026-12-09-end-app-sessions-after-otp-fix',
    run: async (db) => {
      const sessions = (await db.prepare('DELETE FROM app_sessions').run()).changes;
      const codes = (await db.prepare('DELETE FROM app_otps').run()).changes;
      return `ended ${sessions} app session(s), withdrew ${codes} pending code(s)`;
    },
  },
];

/** Runs the migrations this database has not had yet. Returns one line per migration applied. */
export async function runMigrations(list = MIGRATIONS) {
  const db = getDb();
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL, result TEXT); ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;');
  const out = [];
  for (const m of list) {
    const done = await tx(async (t) => {
      // The insert claims the migration first, so two servers starting together cannot both run it.
      const claimed = await t.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?,?) ON CONFLICT (id) DO NOTHING').run(m.id, nowIso());
      if (!claimed.changes) return null;
      const result = await m.run(t);
      await t.prepare('UPDATE schema_migrations SET result = ? WHERE id = ?').run(result ?? null, m.id);
      return result;
    });
    if (done !== null) out.push(`${m.id}: ${done}`);
  }
  return out;
}
