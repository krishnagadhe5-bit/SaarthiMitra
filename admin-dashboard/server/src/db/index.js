// Database access (PostgreSQL).
//
//  - With DATABASE_URL set, the server uses that PostgreSQL database (for example Supabase).
//  - Without it, an embedded PostgreSQL (PGlite) keeps its files in SM_DB_PATH, so development
//    and the tests need nothing installed. Both speak the same SQL.
//
// Call `await initDb()` once at startup. After that `getDb()` returns a small handle:
//   await db.prepare(sql).get(...params)   first row or undefined
//   await db.prepare(sql).all(...params)   every row
//   await db.prepare(sql).run(...params)   { changes, lastInsertRowid } (the id only with `RETURNING id`)
// SQL is written with `?` placeholders; they are numbered for PostgreSQL here.
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// Read when the database is opened, not when this file is first imported: a test (or script) that imports
// a module using the database before it sets SM_DB_PATH must still get its own throwaway database, never
// the developer's real one.
let DATABASE_URL;
let LOCAL_PATH;
const readTarget = () => {
  DATABASE_URL = process.env.DATABASE_URL;
  LOCAL_PATH = process.env.SM_DB_PATH || resolve(here, '../../data/pg');
};
/** Where the data lives, for the startup log. Never includes credentials. */
export const dbTarget = () => { readTarget(); return DATABASE_URL ? `PostgreSQL at ${new URL(DATABASE_URL).host}` : `embedded PostgreSQL in ${LOCAL_PATH}`; };

// bigint (COUNT, SUM) and numeric (AVG, ROUND) arrive as text by default; the values used here are small.
const INT8 = 20;
const NUMERIC = 1700;

/** @typedef {{ query: (text: string, params: unknown[]) => Promise<{ rows: any[], rowCount: number }>, exec: (sql: string) => Promise<void> }} Runner */

/** @type {{ runner: Runner, transaction: <T>(fn: (r: Runner) => Promise<T>) => Promise<T>, close: () => Promise<void> } | undefined} */
let engine;
/** The transaction the current async call chain is inside, if any: its runner and what to do once it commits. */
const inTx = new AsyncLocalStorage();

async function openPostgres() {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(INT8, Number);
  pg.types.setTypeParser(NUMERIC, Number);
  // Hosted databases require TLS. Their pooler certificates are not signed by a public authority,
  // so the connection is encrypted but the certificate is checked only when SM_DB_CA provides the CA.
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(DATABASE_URL);
  const ssl = local ? false : process.env.SM_DB_CA ? { ca: process.env.SM_DB_CA } : { rejectUnauthorized: false };
  // An sslmode in the address would override the setting above, so it is dropped.
  const address = new URL(DATABASE_URL);
  address.searchParams.delete('sslmode');
  const pool = new pg.Pool({ connectionString: address.toString(), ssl, max: Number(process.env.SM_DB_POOL) || 5 });
  pool.on('error', (err) => console.error('[db] idle connection error', err.message));
  const wrap = (c) => ({
    query: async (text, params) => { const r = await c.query(text, params); return { rows: r.rows, rowCount: r.rowCount ?? 0 }; },
    exec: async (sql) => { await c.query(sql); },
  });
  return {
    runner: wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(wrap(client));
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function openEmbedded() {
  const { PGlite } = await import('@electric-sql/pglite');
  const memory = LOCAL_PATH === ':memory:';
  if (!memory) mkdirSync(LOCAL_PATH, { recursive: true });
  const db = new PGlite(memory ? 'memory://' : LOCAL_PATH, { parsers: { [INT8]: Number, [NUMERIC]: Number } });
  await db.waitReady;
  const wrap = (c) => ({
    query: async (text, params) => { const r = await c.query(text, params); return { rows: r.rows, rowCount: r.affectedRows ?? 0 }; },
    exec: async (sql) => { await c.exec(sql); },
  });
  return { runner: wrap(db), transaction: (fn) => db.transaction((t) => fn(wrap(t))), close: () => db.close() };
}

/** `?` placeholders -> $1, $2, ... (question marks inside quoted text are left alone). */
const numbered = new Map();
function toPg(sql) {
  let out = numbered.get(sql);
  if (out === undefined) {
    let n = 0;
    out = sql.replace(/'(?:[^']|'')*'|\?/g, (m) => (m === '?' ? `$${++n}` : m));
    numbered.set(sql, out);
  }
  return out;
}
// Flags are 0/1 integer columns, and a missing value means NULL.
const param = (v) => (v === undefined ? null : v === true ? 1 : v === false ? 0 : v);

const runner = () => {
  if (!engine) throw new Error('The database is not open yet: call initDb() first.');
  return inTx.getStore()?.runner ?? engine.runner;
};

const handle = {
  prepare(sql) {
    const text = toPg(sql);
    const query = (params) => runner().query(text, params.map(param));
    return {
      /** @returns {Promise<any>} */
      get: async (...params) => (await query(params)).rows[0],
      /** @returns {Promise<any[]>} */
      all: async (...params) => (await query(params)).rows,
      /**
       * `lastInsertRowid` is set when the statement ends with `RETURNING id`.
       * @returns {Promise<{ changes: number, lastInsertRowid: number | undefined }>}
       */
      run: async (...params) => { const r = await query(params); return { changes: r.rowCount, lastInsertRowid: r.rows[0]?.id }; },
    };
  },
  /** Runs one or more statements that take no parameters. */
  exec: (sql) => runner().exec(sql),
  /** Closes the database (tests and scripts). */
  async close() {
    const e = engine;
    engine = undefined;
    await e?.close();
  },
};

// Columns added after a table first shipped. CREATE TABLE IF NOT EXISTS leaves an existing table
// untouched, so databases created earlier get these columns here.
const ADDED_COLUMNS = [
  ['request_app', 'cancel_locked_at', 'TEXT'],
  ['request_app', 'mechanics_notified', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'deleted_at', 'TEXT'], // set when the driver deleted their account (the row is then anonymised)
  ['users', 'email_verified_at', 'TEXT'], // set once a code sent to users.email was entered
  ['mechanics', 'pending_change', 'TEXT'], // JSON: name/garage/city/ID changes an approved mechanic made in the app, waiting for staff
  ['mechanics', 'pending_change_at', 'TEXT'],
  ['app_otps', 'window_started_at', 'TEXT'],
  ['app_otps', 'sends_in_window', 'INTEGER NOT NULL DEFAULT 0'],
  ['app_otps', 'fails_in_window', 'INTEGER NOT NULL DEFAULT 0'],
  ['transactions', 'expected_paise', 'INTEGER'], // what the mechanic's completion report charged, when the payment was recorded
  ['transactions', 'mismatch_reason', 'TEXT'], // why the recorded amount differs from expected_paise
  ['requests', 'open_since', 'TEXT'], // set when a request is offered to mechanics again (a mechanic gave it back); else created_at counts
  ['listed_garages', 'travel_area', 'TEXT'], // set for a mechanic who comes to the driver: a name from TRAVEL_AREAS (lib/garages.js)
  ['listed_garages', 'travel_km', 'INTEGER'], // or: the mechanic comes to drivers up to this far from the garage
  ['mechanic_accounts', 'email', 'TEXT'], // lower case; the sign-in email, set only once Supabase confirmed it
];

// Unique indexes added after tables shipped. Each is created on its own and skipped (with a warning) when
// existing rows already break it, so an old database can never stop the server from starting.
const ADDED_INDEXES = [
  // A request can have only one successful payment, even when two staff members submit at the same moment.
  ['uq_tx_one_success_per_request', "CREATE UNIQUE INDEX IF NOT EXISTS uq_tx_one_success_per_request ON transactions(request_id) WHERE status = 'success'"],
  // Receipt numbers are unique across jobs.
  ['uq_request_app_invoice_number', 'CREATE UNIQUE INDEX IF NOT EXISTS uq_request_app_invoice_number ON request_app(invoice_number) WHERE invoice_number IS NOT NULL'],
  // One mechanic account per sign-in email.
  ['uq_mechanic_accounts_email', 'CREATE UNIQUE INDEX IF NOT EXISTS uq_mechanic_accounts_email ON mechanic_accounts(email) WHERE email IS NOT NULL'],
];

/** Opens the database, creates missing tables and the built-in service categories. Safe to call again. */
export async function initDb() {
  if (engine) return handle;
  readTarget();
  engine = await (DATABASE_URL ? openPostgres() : openEmbedded());
  const schema = readFileSync(resolve(here, 'schema.sql'), 'utf8');
  await handle.exec(schema);
  await handle.exec(ADDED_COLUMNS.map(([table, column, type]) => `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${type};`).join(' '));
  for (const [name, sql] of ADDED_INDEXES) {
    try { await handle.exec(sql); } catch (err) { console.error(`[db] could not create index ${name} (existing rows break it): ${err.message}`); }
  }
  // Hosted PostgreSQL services such as Supabase expose the public schema through their own web API.
  // Row level security with no policies closes that door; this server connects as the tables' owner
  // and is not affected.
  const tables = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
  await handle.exec(tables.map((t) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`).join(' '));
  await seedCategories();
  return handle;
}

/** The database handle. `initDb()` must have completed. */
export function getDb() {
  return handle;
}

/**
 * Runs fn inside a transaction; rolls back if it throws. Every query made by fn, and by anything
 * it awaits, uses the transaction's connection. A nested call joins the surrounding transaction.
 * @template T
 * @param {(db: typeof handle) => Promise<T> | T} fn
 * @returns {Promise<T>}
 */
export async function tx(fn) {
  if (inTx.getStore()) return fn(handle);
  if (!engine) throw new Error('The database is not open yet: call initDb() first.');
  const after = [];
  const out = await engine.transaction((runner) => inTx.run({ runner, after }, () => fn(handle)));
  for (const job of after) run(job);
  return out;
}

const run = (job) => { Promise.resolve().then(job).catch((err) => console.error('[db] after-commit job failed:', err.message)); };

/**
 * Runs job once the surrounding transaction has committed (never if it rolls back), or straight
 * away outside a transaction. For side effects that cannot be undone, such as a push notification.
 * The job runs in the background; its failure is logged and does not affect the request.
 * @param {() => unknown} job
 */
export function afterCommit(job) {
  const store = inTx.getStore();
  if (store) store.after.push(job);
  else run(job);
}

// Service categories are platform configuration (not business records), so they
// are created on first run for every install, demo or not.
const CATEGORIES = [
  ['vehicle_breakdown', 'Vehicle Breakdown', 'Vehicle has stopped and will not restart or move.', 0],
  ['flat_tyre', 'Flat Tyre / Puncture', 'Puncture repair, tyre change or inflation on the spot.', 0],
  ['battery', 'Battery Problems', 'Jump start, battery testing or replacement.', 0],
  ['engine', 'Engine Problems', 'Overheating, unusual noise, warning lights or loss of power.', 0],
  ['fuel_emergency', 'Fuel Emergency', 'Out of fuel or wrong fuel filled.', 0],
  ['general_roadside', 'General Roadside Assistance', 'Lockouts, minor repairs and other roadside help.', 0],
  ['emergency', 'Emergency Assistance', 'Accident or safety-critical situation needing urgent help.', 1],
];

async function seedCategories() {
  const ins = handle.prepare(
    'INSERT INTO service_categories (id, name, description, is_emergency, sort_order) VALUES (?,?,?,?,?) ON CONFLICT (id) DO NOTHING',
  );
  for (const [i, [id, name, desc, em]] of CATEGORIES.entries()) await ins.run(id, name, desc, em, i);
}

export const nowIso = () => new Date().toISOString();
