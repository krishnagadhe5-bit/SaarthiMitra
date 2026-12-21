import { createApp } from './app.js';
import { initDb, dbTarget } from './db/index.js';
import { ensureAdminFromEnv } from './lib/bootstrapAdmin.js';
import { initPush } from './lib/push.js';
import { initAnalytics } from './lib/analytics.js';
import { storage } from './lib/storage.js';
import { assertSmsReady } from './lib/sms.js';
import { demoLoginStatus } from './lib/demoLogin.js';
import { runMigrations } from './db/migrations.js';
import { expireOpenRequests } from './lib/mobile.js';
import { migrateMechanicMedia } from './lib/mechanicMedia.js';
import { loadFoodPlaces } from './lib/foodPlaces.js';

const port = Number(process.env.PORT) || 4000;
// --lan listens on every network interface so phones on the same Wi-Fi can reach the app API.
const host = process.env.HOST || (process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1');

// Checked first: production without SMS would leak or block login codes, so the server does not start.
const sms = assertSmsReady();
await initDb(); // open the database and create missing tables
for (const line of await runMigrations()) console.log(`[migration] ${line}`);
const media = await migrateMechanicMedia();
if (media.done || media.failed) {
  console.log(`[migration] mechanic photos and documents moved to file storage: ${media.done} account(s)${media.failed ? `, ${media.failed} to retry on the next start` : ''}`);
}
const app = createApp();
await ensureAdminFromEnv();
const push = await initPush();
const analytics = initAnalytics();

// Requests nobody accepted within OPEN_REQUEST_TTL_MINUTES are closed here (started only by the real server, never by tests).
const sweep = async () => { try { await expireOpenRequests(); } catch (err) { console.error(`[expiry] ${err.message}`); } };
setInterval(sweep, 2 * 60000).unref();
sweep();

app.listen(port, host, () => {
  console.log(`SaarthiMitra Admin API listening on http://${host}:${port}  (db: ${dbTarget()})`);
  console.log(`  files: ${storage.describe}\n  push:  ${push}\n  analytics: ${analytics}\n  sms:   ${sms}\n  demo login: ${demoLoginStatus()}`);
});

// After the server is up, so a new data file never delays or stops a start; until it is in, drivers get the previous list.
loadFoodPlaces().then((r) => console.log(`  food places: ${r}`), (err) => console.error(`[food places] not loaded: ${err.message}`));
