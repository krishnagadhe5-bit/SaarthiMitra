import { badRequest } from './http.js';

const DAY = 86_400_000;
// The console's business day is the India day (IST, UTC+5:30, no daylight saving): daily and monthly series and from/to filters follow it.
export const IST_MS = 330 * 60_000;
export const istDay = (iso) => new Date(Date.parse(iso) + IST_MS).toISOString().slice(0, 10);
export const istMonth = (iso) => istDay(iso).slice(0, 7);
/** SQL for the India day / month of a text timestamp column. */
export const sqlIstDay = (col) => `to_char((${col})::timestamptz AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`;
export const sqlIstMonth = (col) => `to_char((${col})::timestamptz AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')`;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/**
 * Date range from ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive India days).
 * Defaults to the last `defaultDays` days. Returns ISO bounds [start, end).
 */
export function dateRange(q, { defaultDays = 30, maxDays = 366 } = {}) {
  const today = istDay(new Date().toISOString());
  const to = q.to === undefined || q.to === '' ? today : q.to;
  if (!isDate(to)) throw badRequest('"to" must be a date (YYYY-MM-DD).');
  const from = q.from === undefined || q.from === ''
    ? new Date(Date.parse(`${to}T00:00:00Z`) - (defaultDays - 1) * DAY).toISOString().slice(0, 10)
    : q.from;
  if (!isDate(from)) throw badRequest('"from" must be a date (YYYY-MM-DD).');
  const start = Date.parse(`${from}T00:00:00Z`) - IST_MS; // midnight India time of the first day
  const end = Date.parse(`${to}T00:00:00Z`) + DAY - IST_MS;
  if (end <= start) throw badRequest('"from" must be on or before "to".');
  const days = Math.round((end - start) / DAY);
  if (days > maxDays) throw badRequest(`Choose a range of at most ${maxDays} days.`);
  return { from, to, days, startIso: new Date(start).toISOString(), endIso: new Date(end).toISOString() };
}

/** Every YYYY-MM-DD in the range, for zero-filled daily series. */
export function eachDay({ startIso, days }) {
  const s = Date.parse(startIso) + IST_MS;
  return Array.from({ length: days }, (_, i) => new Date(s + i * DAY).toISOString().slice(0, 10));
}

export function median(xs) {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
export function percentile(xs, p) {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)];
}
