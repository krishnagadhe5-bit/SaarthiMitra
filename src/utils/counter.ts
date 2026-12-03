/**
 * Next value of a counter after a tap: exactly one step (+1 or −1), kept inside [min, max].
 * Pure so it can be unit-tested (scripts/counter-check.js).
 */
export function stepValue(current: number, direction: 1 | -1, min = 1, max = 99): number {
  const base = Number.isFinite(current) ? Math.round(current) : min;
  return Math.min(max, Math.max(min, base + direction));
}
