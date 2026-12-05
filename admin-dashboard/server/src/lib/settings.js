import { getDb, nowIso } from '../db/index.js';
import { badRequest } from './http.js';

// Platform settings. None has a built-in business default: a value nobody has
// decided stays unset, and features that need it say so instead of guessing.
export const SETTINGS = {
  commission_percent: {
    label: 'Platform commission', unit: '%', group: 'Finance',
    help: 'Share of each recorded payment kept by SaarthiMitra. Applied to payments recorded after the change; existing payments keep the rate they were recorded with.',
    parse: (v) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 50 || Math.round(n * 100) !== n * 100) throw badRequest('Commission must be between 0 and 50%, with at most 2 decimals.');
      return String(n);
    },
  },
  sla_assign_minutes: {
    label: 'Target time to assign a mechanic', unit: 'min', group: 'Service targets',
    help: 'From request raised to mechanic assigned. Used on the Performance report.',
    parse: (v) => intIn(v, 1, 240, 'Assignment target'),
  },
  sla_arrival_minutes: {
    label: 'Target arrival time', unit: 'min', group: 'Service targets',
    help: 'From mechanic assigned to mechanic arrived.',
    parse: (v) => intIn(v, 1, 600, 'Arrival target'),
  },
  support_phone: {
    label: 'Support phone number', group: 'Contact',
    help: 'Shown to staff as the official helpline. Not yet sent to the customer app.',
    parse: (v) => {
      const s = String(v).trim();
      if (!/^\+?[\d\s-]{8,20}$/.test(s)) throw badRequest('Enter a valid phone number.');
      return s;
    },
  },
  support_email: {
    label: 'Support email', group: 'Contact',
    help: 'Official support address.',
    parse: (v) => {
      const s = String(v).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) || s.length > 200) throw badRequest('Enter a valid email address.');
      return s;
    },
  },
};

function intIn(v, min, max, name) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${name} must be a whole number from ${min} to ${max}.`);
  return String(n);
}

export async function getSetting(key) {
  return (await getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key))?.value ?? null;
}
export async function getNumberSetting(key) {
  const v = await getSetting(key);
  return v == null ? null : Number(v);
}
export async function allSettings() {
  const rows = await getDb().prepare('SELECT s.key, s.value, s.updated_at, st.name AS updated_by_name FROM settings s LEFT JOIN staff st ON st.id = s.updated_by').all();
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return Object.entries(SETTINGS).map(([key, d]) => ({
    key, label: d.label, unit: d.unit ?? null, group: d.group, help: d.help,
    value: byKey.get(key)?.value ?? null, updated_at: byKey.get(key)?.updated_at ?? null, updated_by_name: byKey.get(key)?.updated_by_name ?? null,
  }));
}
export async function writeSetting(db, key, value, staffId) {
  await db.prepare(`INSERT INTO settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(key, value, staffId, nowIso());
}
