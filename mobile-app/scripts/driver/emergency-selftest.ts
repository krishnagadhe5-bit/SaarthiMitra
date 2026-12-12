/**
 * Checks for the emergency rules (no network): the 30-minute re-send rule, GPS freshness warnings
 * and the SMS fallback recipient. Run with:  npm run test:local   (loaded by scripts/driver/local-selftest.js).
 */
import {
  FIX_MAX_ACCURACY_M, FIX_MAX_AGE_MS, PENDING_MAX_AGE_MS, ageText, fixProblem, isPendingTooOld, smsRecipient,
} from '../../src/driver/services/emergencyRules';

interface AssertLike {
  equal(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
}
type Step = (name: string, fn: () => Promise<void> | void) => Promise<void>;

export async function run(assert: AssertLike, step: Step) {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const ago = (ms: number) => new Date(now - ms).toISOString();

  await step('queued SOS: auto-retry only while younger than 30 minutes', () => {
    assert.equal(PENDING_MAX_AGE_MS, 30 * 60 * 1000);
    assert.equal(isPendingTooOld(ago(5 * 60 * 1000), now), false);
    assert.equal(isPendingTooOld(ago(30 * 60 * 1000), now), false, 'exactly 30 minutes is still allowed');
    assert.equal(isPendingTooOld(ago(30 * 60 * 1000 + 1000), now), true);
    assert.equal(isPendingTooOld(ago(3 * 3600 * 1000), now), true);
    assert.equal(isPendingTooOld('not a date', now), false, 'an unreadable time never blocks a send');
  });

  await step('age text for the banner', () => {
    assert.equal(ageText(ago(20 * 1000), now), 'less than a minute');
    assert.equal(ageText(ago(12 * 60 * 1000), now), '12 min');
    assert.equal(ageText(ago(130 * 60 * 1000), now), '2 h 10 min');
  });

  await step('GPS fix is flagged when older than 2 minutes or worse than 200 m', () => {
    assert.equal(FIX_MAX_AGE_MS, 2 * 60 * 1000);
    assert.equal(FIX_MAX_ACCURACY_M, 200);
    assert.equal(fixProblem(ago(30 * 1000), 15, now), null);
    assert.equal(fixProblem(ago(3 * 60 * 1000), 15, now), 'old');
    assert.equal(fixProblem(ago(10 * 60 * 1000), 15, now), 'old', 'a 10-minute last-known fix is not accepted silently');
    assert.equal(fixProblem(ago(10 * 1000), 450, now), 'inaccurate');
    assert.equal(fixProblem(ago(10 * 1000), null, now), null, 'unknown accuracy alone is not a warning');
    assert.equal(fixProblem(null, 10, now), 'old');
    assert.equal(fixProblem(now - 5000, 20, now), null, 'accepts a timestamp number');
  });

  await step('SMS recipient: SOS number, then emergency contact, then 112', () => {
    assert.deepEqual(smsRecipient('+911234567890', '+919999999999', '112'), { number: '+911234567890', fallback: false });
    assert.deepEqual(smsRecipient('', '+919999999999', '112'), { number: '+919999999999', fallback: false });
    assert.deepEqual(smsRecipient('  ', null, '112'), { number: '112', fallback: true });
    assert.deepEqual(smsRecipient(undefined, undefined, '112'), { number: '112', fallback: true });
    assert.deepEqual(smsRecipient('', '', '112'), { number: '112', fallback: true });
  });
}
