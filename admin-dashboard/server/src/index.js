import { createApp } from './app.js';
import { initDb, DB_TARGET } from './db/index.js';
import { ensureAdminFromEnv } from './lib/bootstrapAdmin.js';
import { initPush } from './lib/push.js';
import { initAnalytics } from './lib/analytics.js';
import { storage } from './lib/storage.js';

const port = Number(process.env.PORT) || 4000;
// --lan listens on every network interface so phones on the same Wi-Fi can reach the app API.
const host = process.env.HOST || (process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1');

await initDb(); // open the database and create missing tables
const app = createApp();
await ensureAdminFromEnv();
const push = await initPush();
const analytics = initAnalytics();

app.listen(port, host, () => {
  console.log(`SaarthiMitra Admin API listening on http://${host}:${port}  (db: ${DB_TARGET})`);
  console.log(`  files: ${storage.describe}\n  push:  ${push}\n  analytics: ${analytics}`);
});
