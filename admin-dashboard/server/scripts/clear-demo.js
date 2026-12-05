// Remove all DEMONSTRATION data so the console shows only real records sent by the apps.
//   npm run clear:demo
// Real (non-demo) records are never touched. Demo staff accounts are removed too, but only
// when a real, active Super Admin exists; otherwise nobody could sign in afterwards.
import { initDb, tx } from '../src/db/index.js';
import { deleteDemoRows } from './demo-rows.js';

const db = await initDb();
const count = async () => await db.prepare(`SELECT
  (SELECT COUNT(*) FROM users WHERE is_demo = 1) AS customers,
  (SELECT COUNT(*) FROM mechanics WHERE is_demo = 1) AS mechanics,
  (SELECT COUNT(*) FROM requests WHERE is_demo = 1) AS requests,
  (SELECT COUNT(*) FROM staff WHERE is_demo = 1) AS staff`).get();

const before = await count();
const realAdmin = await db.prepare("SELECT 1 FROM staff WHERE is_demo = 0 AND role = 'super_admin' AND status = 'active'").get();
await tx(async () => await deleteDemoRows(db, { staff: !!realAdmin }));
const after = await count();

console.log(`Removed demo data: ${before.customers} customers, ${before.mechanics} mechanics, ${before.requests} requests.`);
if (after.staff) {
  console.log(`Kept ${after.staff} demo staff accounts because no real Super Admin exists yet.`);
  console.log('Create one with "npm run create-admin", then run this again to remove them.');
} else if (before.staff) {
  console.log(`Removed ${before.staff} demo staff accounts.`);
}
await db.close();
