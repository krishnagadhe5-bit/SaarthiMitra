import { badRequest } from './http.js';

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
