import { badRequest } from './http.js';
import { UNRECORDED_ALERT_DAYS } from './constants.js';

const MAX_RUPEES = 1_000_000; // ₹10 lakh per entry: well above any roadside job

/** Parse a rupee amount ("1250", "1250.5", 1250.5) into integer paise. */
export function toPaise(value, name = 'Amount') {
  const s = typeof value === 'number' ? String(value) : String(value ?? '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw badRequest(`${name} must be a rupee amount with at most 2 decimals.`);
  const [r, p = ''] = s.split('.');
  const paise = Number(r) * 100 + Number(p.padEnd(2, '0'));
  if (paise <= 0) throw badRequest(`${name} must be more than zero.`);
  if (paise > MAX_RUPEES * 100) throw badRequest(`${name} is too large.`);
  return paise;
}

/** Commission in paise for an amount and a rate in basis points (1% = 100 bp). Rounded half-up. */
export const commissionFor = (paise, bp) => Math.round((paise * bp) / 10_000);

/** The most one job may total on a completion report (items plus labour), in rupees. Per-line caps still apply. */
export const MAX_JOB_RUPEES = 200_000;

/** True when a database error is a unique-constraint violation (optionally on a named constraint/index). */
export function isUniqueViolation(err, name) {
  if (err?.code !== '23505') return false;
  return !name || String(err.constraint ?? err.message ?? '').includes(name);
}

/**
 * Runs `fn` (normally a whole transaction) again when it fails because two requests picked the same
 * generated id (the primary key rejected the second one). The id is simply generated again. The same SOS sent twice at
 * once also lands here: the second run finds the first one's request and returns it.
 */
export async function retryOnIdClash(fn, attempts = 5) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (err) {
      if (i >= attempts || !isUniqueViolation(err) || !/_pkey|invoice_number|client_request_id/.test(String(err.constraint ?? err.message ?? ''))) throw err;
    }
  }
}

/** SQL for "completed, and no successful payment recorded" (the requests table must be aliased r). */
export const UNRECORDED_SQL = `r.status = 'completed' AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.request_id = r.id AND t.status = 'success')`;
/** Completed before this timestamp and still unrecorded means overdue (UNRECORDED_ALERT_DAYS). */
export const overdueCutoff = () => new Date(Date.now() - UNRECORDED_ALERT_DAYS * 86400_000).toISOString();
