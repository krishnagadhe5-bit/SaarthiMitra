import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const DB_PATH = process.env.SM_DB_PATH || resolve(here, '../../data/admin.db');

let db;

export function getDb() {
  if (db) return db;
  if (DB_PATH !== ':memory:') mkdirSync(dirname(DB_PATH), { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const schema = readFileSync(resolve(here, 'schema.sql'), 'utf8');
  db.exec(schema);
  migrate(db);
  rebuildRequestApp(db, schema);
  seedCategories(db);
  return db;
}

// Columns added after Phase 1. CREATE TABLE IF NOT EXISTS leaves existing tables
// untouched, so older databases get the columns added here.
const ADDED_COLUMNS = [
  ['staff', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0'],
  ['mechanics', 'live_lat', 'REAL'],
  ['mechanics', 'live_lng', 'REAL'],
  ['reviews', 'flag_reason', 'TEXT'],
  ['reviews', 'flagged_by', 'INTEGER REFERENCES staff(id) ON DELETE SET NULL'],
  ['reviews', 'flagged_at', 'TEXT'],
];
function migrate(d) {
  for (const [table, col, def] of ADDED_COLUMNS) {
    const cols = d.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(col)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  }
}

// request_app first shipped without tyre requests. SQLite cannot change a CHECK constraint in
// place, so an older table is rebuilt from the current definition and its rows are copied over.
function rebuildRequestApp(d, schema) {
  const current = d.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'request_app'").get().sql;
  if (current.includes("'TYRE'")) return;
  const create = /CREATE TABLE IF NOT EXISTS request_app \([^;]*\);/.exec(schema)[0];
  const cols = d.prepare('PRAGMA table_info(request_app)').all().map((c) => c.name).join(', ');
  d.exec('BEGIN IMMEDIATE');
  try {
    d.exec('ALTER TABLE request_app RENAME TO request_app_old');
    d.exec(create);
    d.exec(`INSERT INTO request_app (${cols}) SELECT ${cols} FROM request_app_old`);
    d.exec('DROP TABLE request_app_old');
    d.exec('COMMIT');
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

/** Run fn inside a transaction; rolls back if it throws. */
export function tx(fn) {
  const d = getDb();
  d.exec('BEGIN IMMEDIATE');
  try {
    const out = fn(d);
    d.exec('COMMIT');
    return out;
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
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

function seedCategories(d) {
  const ins = d.prepare(
    'INSERT OR IGNORE INTO service_categories (id, name, description, is_emergency, sort_order) VALUES (?,?,?,?,?)'
  );
  CATEGORIES.forEach(([id, name, desc, em], i) => ins.run(id, name, desc, em, i));
}

export const nowIso = () => new Date().toISOString();
