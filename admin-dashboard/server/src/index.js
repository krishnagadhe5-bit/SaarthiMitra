import { createApp } from './app.js';
import { DB_PATH } from './db/index.js';

const port = Number(process.env.PORT) || 4000;
const host = process.env.HOST || '127.0.0.1';

createApp().listen(port, host, () => {
  console.log(`SaarthiMitra Admin API listening on http://${host}:${port}  (db: ${DB_PATH})`);
});
