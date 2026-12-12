/**
 * Pure rules for emergency requests (no React Native imports, so the self-tests can load them).
 */

/** A queued SOS older than this is never re-sent automatically: its saved location may be wrong by now. */
export const PENDING_MAX_AGE_MS = 30 * 60 * 1000;
/** A GPS fix older than this, or less accurate than the limit below, is flagged to the driver before an SOS. */
export const FIX_MAX_AGE_MS = 2 * 60 * 1000;
export const FIX_MAX_ACCURACY_M = 200;
/** How long a request may stay unanswered before the app shows the "still waiting" help card. */
export const STILL_WAITING_MS = 10 * 60 * 1000;

export function ageMs(createdAt: string, now = Date.now()): number {
  const t = new Date(createdAt).getTime();
  return Number.isFinite(t) ? Math.max(0, now - t) : 0;
}

/** True when a queued request is too old to be re-sent automatically. */
export function isPendingTooOld(createdAt: string, now = Date.now()): boolean {
  return ageMs(createdAt, now) > PENDING_MAX_AGE_MS;
}

/** "5 min", "2 h 10 min": short age text for banners. */
export function ageText(createdAt: string, now = Date.now()): string {
  const mins = Math.floor(ageMs(createdAt, now) / 60000);
  if (mins < 1) return 'less than a minute';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  return `${h} h ${mins % 60} min`;
}

export type FixProblem = 'old' | 'inaccurate' | null;

/** Why a GPS fix should not be trusted blindly for an emergency (null = good enough). */
export function fixProblem(fixedAt: string | number | null | undefined, accuracyM: number | null | undefined, now = Date.now()): FixProblem {
  const t = fixedAt == null ? NaN : typeof fixedAt === 'number' ? fixedAt : new Date(fixedAt).getTime();
  if (!Number.isFinite(t) || now - t > FIX_MAX_AGE_MS) return 'old';
  if (accuracyM != null && accuracyM > FIX_MAX_ACCURACY_M) return 'inaccurate';
  return null;
}

/** Who the SOS text message goes to: configured SOS number, else the driver's emergency contact, else the helpline. */
export function smsRecipient(sosNumber: string | null | undefined, emergencyContact: string | null | undefined, helpline: string): { number: string; fallback: boolean } {
  const a = (sosNumber ?? '').trim();
  if (a) return { number: a, fallback: false };
  const b = (emergencyContact ?? '').trim();
  if (b) return { number: b, fallback: false };
  return { number: helpline, fallback: true };
}
