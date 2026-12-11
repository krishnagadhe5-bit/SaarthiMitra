/**
 * Checks for place-name lookup (OpenStreetMap Nominatim) with a canned fetch: no network.
 * Run with:  npm run test:local   (loaded by scripts/driver/local-selftest.js).
 */
import { MIN_GAP_MS, PlaceSearchError, placeSearchMessage, resetPlaceSearchState, searchPlace } from '../../src/driver/services/placeSearch';

interface AssertLike {
  equal(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
}
type Step = (name: string, fn: () => Promise<void> | void) => Promise<void>;
const reply = (status: number, body: unknown = []) => ({ status, ok: status >= 200 && status < 300, json: async () => body }) as unknown as Response;
const HIT = [{ lat: '16.70', lon: '74.24', display_name: 'Test Town, Test District, Maharashtra, India', address: { town: 'Test Town', state: 'Maharashtra' } }];

export async function run(assert: AssertLike, step: Step) {
  let clock = 1_000_000;
  const sleeps: number[] = [];
  const deps = (f: (url: string, init?: RequestInit) => Response | Promise<Response>) => ({
    fetchImpl: (async (u: string, i?: RequestInit) => f(u, i)) as unknown as typeof fetch,
    headers: { 'User-Agent': 'Test/1.0' },
    now: () => clock,
    sleep: async (ms: number) => { sleeps.push(ms); clock += ms; },
  });
  const fails = async (p: Promise<unknown>, code: string) => {
    try { await p; } catch (e) { assert.ok(e instanceof PlaceSearchError && e.code === code, `expected ${code}, got ${String(e)}`); return e as PlaceSearchError; }
    assert.ok(false, `expected ${code}`);
    throw new Error('unreachable');
  };

  await step('place search: finds a place, identifies the app, restricts to India', async () => {
    resetPlaceSearchState();
    let seen = '';
    let ua = '';
    const r = await searchPlace('Test Town', deps((u, i) => { seen = u; ua = String((i?.headers as Record<string, string>)['User-Agent']); return reply(200, HIT); }));
    assert.ok(r !== null);
    assert.equal(r?.lat, 16.7);
    assert.equal(r?.state, 'Maharashtra');
    assert.equal(r?.city, 'Test Town');
    assert.ok(/nominatim\.openstreetmap\.org\/search/.test(seen) && /countrycodes=in/.test(seen) && /q=test%20town/.test(seen), seen);
    assert.equal(ua, 'Test/1.0');
  });

  await step('place search: same text is cached, not asked twice', async () => {
    let calls = 0;
    const d = deps(() => { calls++; return reply(200, HIT); });
    await searchPlace('Test Town', d);
    await searchPlace('  test   TOWN ', d);
    assert.equal(calls, 0);
  });

  await step('place search: requests are spaced at least 1 second apart', async () => {
    resetPlaceSearchState();
    sleeps.length = 0;
    const times: number[] = [];
    const d = deps(() => { times.push(clock); return reply(200, HIT); });
    await Promise.all([searchPlace('place one', d), searchPlace('place two', d), searchPlace('place three', d)]);
    assert.equal(times.length, 3);
    assert.ok(times[1] - times[0] >= MIN_GAP_MS && times[2] - times[1] >= MIN_GAP_MS, times.join(','));
  });

  await step('place search: empty answer is "not found" (null), too-short text makes no request', async () => {
    resetPlaceSearchState();
    let calls = 0;
    const d = deps(() => { calls++; return reply(200, []); });
    assert.equal(await searchPlace('Nowhereville', d), null);
    assert.equal(await searchPlace('ab', d), null);
    assert.equal(calls, 1);
  });

  await step('place search: failures give clear messages and are not cached', async () => {
    resetPlaceSearchState();
    await fails(searchPlace('Offline Town', deps(() => { throw new TypeError('Failed to fetch'); })), 'OFFLINE');
    await fails(searchPlace('Busy Town', deps(() => reply(429))), 'RATE_LIMITED');
    await fails(searchPlace('Down Town', deps(() => reply(503))), 'UNAVAILABLE');
    await fails(searchPlace('Odd Town', deps(() => reply(200, { not: 'a list' }))), 'BAD_RESPONSE');
    const e = await fails(searchPlace('Offline Town', deps(() => { throw new TypeError('Failed to fetch'); })), 'OFFLINE');
    assert.ok(/internet/i.test(placeSearchMessage(e)));
    // after a failure the same text really is retried
    assert.ok((await searchPlace('Offline Town', deps(() => reply(200, HIT)))) !== null);
  });
}
