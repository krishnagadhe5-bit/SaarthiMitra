// Which mechanics a request is for: the work they ticked in the mechanic app (skills) and, for new-request
// notifications, their working hours.
import { IST_MS } from './range.js';

// The mechanic app's skills that can handle each problem the driver app offers. An accident or "other" problem
// is not listed, so it goes to every mechanic.
const SKILLS_FOR = {
  ENGINE: ['engine'], OVERHEATING: ['engine', 'cooling'], BATTERY: ['electrical'], ELECTRICAL: ['electrical'],
  BRAKE: ['brake'], CLUTCH: ['clutch'], FUEL: ['fuel'], TYRE: ['tyre'],
};
// Requests created without the driver app (by staff) have only a service category.
const PROBLEM_OF_CATEGORY = { engine: 'ENGINE', battery: 'BATTERY', flat_tyre: 'TYRE', fuel_emergency: 'FUEL' };

/** The mechanic's skills from their account data (JSON text or object). None listed: they take every request. */
export function skillsOf(accountData) {
  const d = typeof accountData === 'string' ? JSON.parse(accountData || '{}') : accountData ?? {};
  return Array.isArray(d.skills?.selected) ? d.skills.selected : [];
}

/** True when a mechanic with these skills can handle this problem (the driver app's code, e.g. BRAKE). */
export const skillFits = (skills, problem) => !skills?.length || !SKILLS_FOR[problem] || skills.some((s) => SKILLS_FOR[problem].includes(s));

/** The problem code of each request: what the driver chose in the app, else derived from the service category. */
export async function problemsOf(db, requests) {
  const out = new Map(requests.map((r) => [r.id, PROBLEM_OF_CATEGORY[r.category_id] ?? null]));
  if (!requests.length) return out;
  const rows = await db.prepare(`SELECT request_id, category FROM request_app WHERE request_id IN (${requests.map(() => '?').join(',')})`).all(...requests.map((r) => r.id));
  for (const r of rows) out.set(r.request_id, r.category);
  return out;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * True when it is now (India time) inside the mechanic's working hours. A closing time earlier than the opening time
 * is a night shift that ends the next morning (e.g. 20:00 to 06:00). 24/7, or no hours given: always.
 */
export function inWorkingHours(availability, now = Date.now()) {
  const a = availability;
  if (!a || a.emergency247 || !a.from || !a.to || !Array.isArray(a.days) || !a.days.length) return true;
  const ist = new Date(now + IST_MS);
  const day = DAYS[ist.getUTCDay()];
  const yesterday = DAYS[(ist.getUTCDay() + 6) % 7];
  const time = ist.toISOString().slice(11, 16);
  if (a.from < a.to) return a.days.includes(day) && time >= a.from && time < a.to;
  return (a.days.includes(day) && time >= a.from) || (a.days.includes(yesterday) && time < a.to);
}
