/**
 * Checks for the driver's own logs (fuel log, journey, FASTag, toll) and their validation helpers.
 * Run with:  npm run test:local   (loaded by scripts/local-selftest.js, which provides memory storage).
 */
import { clearAllDriverData, repositories } from '../../src/driver/data';
import { formatDuration, isValidIsoDate, minutesBetween, todayIso } from '../../src/driver/utils/dates';
import { isLowBalance } from '../../src/driver/utils/fastag';
import { parseNumber, previousOdometer, summariseFuel, validateFuelForm, type FuelFormText } from '../../src/driver/utils/fuel';
import { stepValue } from '../../src/driver/utils/counter';
import type { FuelEntryInput } from '../../src/driver/types/logs';

interface AssertLike {
  equal(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
}
type Step = (name: string, fn: () => Promise<void> | void) => Promise<void>;

const failsWith = async (assert: AssertLike, fn: () => Promise<unknown>, pattern: RegExp): Promise<void> => {
  try {
    await fn();
  } catch (e) {
    assert.ok(pattern.test(e instanceof Error ? e.message : String(e)), `unexpected error: ${String(e)}`);
    return;
  }
  assert.ok(false, 'expected an error');
};

export async function run(assert: AssertLike, step: Step): Promise<void> {
  const A = 'driver-a';
  const B = 'driver-b';
  const today = todayIso();
  const form = (over: Partial<FuelFormText> = {}): FuelFormText => ({ date: today, quantity: '120', amount: '11250', odometer: '40500', station: 'HP Petrol Pump', ...over });
  const entry = (over: Partial<FuelEntryInput> = {}): FuelEntryInput => ({
    truckId: 't1', registrationNumber: 'MH09AB1234', date: today, quantityLitres: 120, amount: 11250, odometerKm: 40500, stationName: 'HP Petrol Pump', ...over,
  });

  console.log('\nDriver logs – validation');
  await step('numbers: dots, commas and junk', () => {
    assert.equal(parseNumber('45.5'), 45.5);
    assert.equal(parseNumber('45,5'), 45.5);
    assert.equal(parseNumber(' 120 '), 120);
    assert.equal(parseNumber('abc'), null);
    assert.equal(parseNumber('12abc'), null);
    assert.equal(parseNumber(''), null);
    assert.equal(parseNumber('-5'), null);
  });
  await step('dates: real calendar days only, never in the future', () => {
    assert.ok(isValidIsoDate('2026-12-03'));
    assert.ok(!isValidIsoDate('2026-02-31'));
    assert.ok(!isValidIsoDate('03-12-2026'));
    assert.ok(!isValidIsoDate('2026-13-01'));
    assert.deepEqual(validateFuelForm(form({ date: '2999-01-01' })).errors.date, 'The date cannot be in the future');
    assert.deepEqual(validateFuelForm(form({ date: '12/03/2026' })).errors.date, 'Use the date format YYYY-MM-DD');
  });
  await step('fuel form: valid entry converts to numbers', () => {
    const r = validateFuelForm(form({ quantity: '45,5', amount: '4200.50' }));
    assert.deepEqual(r.errors, {});
    assert.deepEqual(r.value, { date: today, quantityLitres: 45.5, amount: 4200.5, odometerKm: 40500, stationName: 'HP Petrol Pump' });
  });
  await step('fuel form: every field is checked', () => {
    const r = validateFuelForm({ date: '', quantity: '0', amount: '', odometer: '12.5', station: ' ' });
    assert.ok(r.errors.date && r.errors.quantity && r.errors.amount && r.errors.odometer && r.errors.station);
    assert.equal(r.value, null);
    assert.ok(validateFuelForm(form({ quantity: '5000' })).errors.quantity, 'impossible tank size');
    assert.ok(validateFuelForm(form({ odometer: '-3' })).errors.odometer);
  });

  console.log('\nDriver logs – fuel log (add, edit, view, delete)');
  let firstId = '';
  await step('starts empty', async () => {
    assert.deepEqual(await repositories.fuel.list(A), []);
  });
  await step('add: saved on the phone and listed newest first', async () => {
    const old = await repositories.fuel.save(A, entry({ date: '2026-11-01', odometerKm: 39000, quantityLitres: 100, amount: 9000, stationName: 'Old Station' }));
    const recent = await repositories.fuel.save(A, entry());
    firstId = recent.id;
    assert.ok(old.id && recent.id && old.id !== recent.id);
    const list = await repositories.fuel.list(A);
    assert.deepEqual(list.map((e) => e.stationName), ['HP Petrol Pump', 'Old Station']);
    assert.deepEqual((await repositories.fuel.get(A, firstId))?.odometerKm, 40500);
  });
  await step('edit: changes the entry, keeps its id and creation time', async () => {
    const before = await repositories.fuel.get(A, firstId);
    const after = await repositories.fuel.save(A, entry({ amount: 11500, stationName: 'Shell' }), firstId);
    assert.equal(after.id, firstId);
    assert.equal(after.createdAt, before?.createdAt);
    assert.equal(after.amount, 11500);
    assert.equal((await repositories.fuel.list(A)).length, 2, 'editing does not add a second entry');
  });
  await step('editing a deleted entry is refused', async () => {
    await failsWith(assert, () => repositories.fuel.save(A, entry(), 'missing-id'), /no longer exists/);
  });
  await step('totals are calculated only from the driver’s entries', async () => {
    const s = summariseFuel(await repositories.fuel.list(A));
    assert.deepEqual(s, { entries: 2, totalLitres: 220, totalAmount: 20500, averagePricePerLitre: 93.18 });
    assert.deepEqual(summariseFuel([]), { entries: 0, totalLitres: 0, totalAmount: 0, averagePricePerLitre: null });
  });
  await step('odometer warning looks at the previous reading by date', async () => {
    const list = await repositories.fuel.list(A);
    assert.equal(previousOdometer(list, today), 40500, 'the newest entry counts when nothing is ignored');
    assert.equal(previousOdometer(list, today, firstId), 39000, 'ignoring the entry being edited gives the one before it');
    assert.equal(previousOdometer(list, '2026-10-01'), null, 'nothing earlier');
  });
  await step('delete removes only that entry; other drivers are untouched', async () => {
    await repositories.fuel.save(B, entry({ stationName: 'Driver B station' }));
    await repositories.fuel.remove(A, firstId);
    assert.deepEqual((await repositories.fuel.list(A)).map((e) => e.stationName), ['Old Station']);
    assert.equal((await repositories.fuel.list(B)).length, 1);
  });

  console.log('\nDriver logs – journey');
  await step('no journey to begin with; nothing to update or end', async () => {
    assert.equal(await repositories.journey.getActive(A), null);
    await failsWith(assert, () => repositories.journey.updateStatus(A, 'RESTING'), /no journey/);
    await failsWith(assert, () => repositories.journey.end(A), /no journey/);
  });
  await step('start: stores the typed route and begins as Driving; no distance or ETA fields exist', async () => {
    const j = await repositories.journey.start(A, { origin: ' Kolhapur ', destination: 'Pune', truckId: 't1', registrationNumber: 'MH09AB1234' });
    assert.equal(j.origin, 'Kolhapur');
    assert.equal(j.status, 'DRIVING');
    assert.equal(j.endedAt, null);
    assert.equal(j.history.length, 1);
    assert.ok(!('distanceKm' in j) && !('etaMinutes' in j), 'nothing fabricated');
    assert.equal((await repositories.journey.getActive(A))?.destination, 'Pune');
  });
  await step('a second journey cannot start while one is in progress', async () => {
    await failsWith(assert, () => repositories.journey.start(A, { origin: 'A', destination: 'B', truckId: null, registrationNumber: null }), /already in progress/);
  });
  await step('status updates are recorded in order', async () => {
    await repositories.journey.updateStatus(A, 'RESTING');
    const j = await repositories.journey.updateStatus(A, 'DRIVING');
    assert.deepEqual(j.history.map((h) => h.status), ['DRIVING', 'RESTING', 'DRIVING']);
    assert.equal(j.status, 'DRIVING');
  });
  await step('end: moves to history and frees the slot', async () => {
    const done = await repositories.journey.end(A);
    assert.ok(done.endedAt);
    assert.equal(await repositories.journey.getActive(A), null);
    assert.deepEqual((await repositories.journey.history(A)).map((j) => j.destination), ['Pune']);
    assert.equal((await repositories.journey.start(A, { origin: 'Pune', destination: 'Mumbai', truckId: null, registrationNumber: null })).destination, 'Mumbai');
    await repositories.journey.end(A);
    assert.deepEqual((await repositories.journey.history(A)).map((j) => j.destination), ['Mumbai', 'Pune'], 'newest first');
  });
  await step('journey time helpers', () => {
    const start = new Date(Date.now() - 125 * 60000).toISOString();
    assert.equal(minutesBetween(start, Date.now()), 125);
    assert.equal(formatDuration(125), '2h 05m');
    assert.equal(formatDuration(35), '35m');
    assert.equal(minutesBetween(new Date(Date.now() + 60000).toISOString(), Date.now()), 0, 'never negative');
  });

  console.log('\nDriver logs – FASTag and toll');
  await step('FASTag: empty until the driver types a balance; default warning level is ₹500', async () => {
    const f = await repositories.fastag.get(A);
    assert.equal(f.balance, null);
    assert.equal(f.lowBalanceThreshold, 500);
    assert.equal(f.updatedAt, null);
    assert.ok(!isLowBalance(f), 'no balance entered means no warning');
  });
  await step('FASTag: saved balance and a configurable low-balance rule', async () => {
    let f = await repositories.fastag.save(A, { balance: 3000, lowBalanceThreshold: 500, tagNote: ' SBI ' });
    assert.equal(f.tagNote, 'SBI');
    assert.ok(f.updatedAt);
    assert.ok(!isLowBalance(f));
    f = await repositories.fastag.save(A, { balance: 300, lowBalanceThreshold: 500, tagNote: '' });
    assert.ok(isLowBalance(f));
    f = await repositories.fastag.save(A, { balance: 300, lowBalanceThreshold: 200, tagNote: '' });
    assert.ok(!isLowBalance(f), 'the driver’s own threshold decides');
    assert.equal((await repositories.fastag.get(A)).balance, 300);
    assert.equal((await repositories.fastag.get(B)).balance, null, 'other drivers are untouched');
  });
  await step('toll: nothing means “unavailable”; manual entry is stored, can be cleared', async () => {
    assert.equal(await repositories.toll.get(A), null);
    const t = await repositories.toll.save(A, { name: ' Kini Toll Plaza ', distanceKm: 6.4, charge: null, note: '' });
    assert.equal(t.name, 'Kini Toll Plaza');
    assert.equal(t.distanceKm, 6.4);
    assert.equal((await repositories.toll.get(A))?.charge, null);
    await repositories.toll.clear(A);
    assert.equal(await repositories.toll.get(A), null);
  });

  console.log('\nDriver logs – counters and clean-up');
  await step('counter changes by exactly one and never goes below 1', () => {
    assert.equal(stepValue(1, 1), 2);
    assert.equal(stepValue(2, -1), 1);
    assert.equal(stepValue(1, -1), 1);
  });
  await step('Delete local data removes every log', async () => {
    await clearAllDriverData();
    assert.deepEqual(await repositories.fuel.list(A), []);
    assert.deepEqual(await repositories.fuel.list(B), []);
    assert.equal(await repositories.journey.getActive(A), null);
    assert.deepEqual(await repositories.journey.history(A), []);
    assert.equal((await repositories.fastag.get(A)).balance, null);
  });
}
