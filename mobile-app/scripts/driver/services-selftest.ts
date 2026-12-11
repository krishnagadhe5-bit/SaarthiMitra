/**
 * Checks for the external-service integrations, all against canned responses (no network, no keys):
 *   - truck profile, HERE truck routing, route progress / ETA, flexible polyline;
 *   - OpenStreetMap food discovery (category mapping, caching, server fallback and errors);
 *   - live location sharing (consent, start, update, stop);
 *   - Google Maps hand-off link.
 * Run with:  npm run test:local   (loaded by scripts/local-selftest.js).
 */
import { repositories } from '../../src/driver/data';
import { decodePolyline, encodePolyline } from '../../src/driver/routing/flexiblePolyline';
import { buildRouteUrl, hereProvider, parseHereResponse } from '../../src/driver/routing/hereProvider';
import { activeTruckRouting } from '../../src/driver/routing/registry';
import { googleMapsDirectionsUrl } from '../../src/driver/routing/externalMaps';
import { distanceM, formatRemaining, polylineLengthM, progressOnRoute, sampleWaypoints } from '../../src/driver/routing/routeProgress';
import { RoutingError, TRUCK_ROUTE_UNAVAILABLE, type RouteRequest, type TruckRoute } from '../../src/driver/routing/types';
import { buildFoodQuery, categoriesOf, clearFoodCache, foodPlaceFromSession, searchFood, validSearch } from '../../src/driver/places/osmFood';
import { resetOverpassState } from '../../src/driver/places/overpass';
import { LiveShareError, httpLiveShareProvider, type LivePoint, type LiveShareProvider, type LiveShareSession } from '../../src/driver/sharing/liveShare';
import { getShareStatus, resumeSharing, setLiveShareProvider, startSharing, stopSharing } from '../../src/driver/sharing/liveShareRunner';
import { checkDimensions, routingProfileOf } from '../../src/driver/utils/truckProfile';
import type { GeoPoint, Truck, TruckDimensions } from '../../src/driver/types';

interface AssertLike {
  equal(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
}
type Step = (name: string, fn: () => Promise<void> | void) => Promise<void>;

interface FakeResponse { status: number; ok: boolean; json: () => Promise<unknown> }
type FetchHandler = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<FakeResponse>;
const g = globalThis as unknown as { fetch: unknown };
const reply = (status: number, body: unknown = {}): FakeResponse => ({ status, ok: status >= 200 && status < 300, json: async () => body });

async function withFetch<T>(handler: FetchHandler, fn: () => Promise<T>): Promise<T> {
  const original = g.fetch;
  g.fetch = handler as unknown;
  try {
    return await fn();
  } finally {
    g.fetch = original;
  }
}

const env = process.env as Record<string, string | undefined>;
async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const before: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) {
    before[k] = env[k];
    if (vars[k] === undefined) delete env[k];
    else env[k] = vars[k];
  }
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(vars)) {
      if (before[k] === undefined) delete env[k];
      else env[k] = before[k];
    }
  }
}

const failsWith = async (assert: AssertLike, fn: () => Promise<unknown>, check: (e: unknown) => boolean, what: string): Promise<void> => {
  try {
    await fn();
  } catch (e) {
    assert.ok(check(e), `${what}: unexpected error ${String(e)}`);
    return;
  }
  assert.ok(false, `${what}: expected an error`);
};

const KOLHAPUR: GeoPoint = { lat: 16.705, lng: 74.2433 };
const PUNE: GeoPoint = { lat: 18.5204, lng: 73.8567 };
const dims = (over: Partial<TruckDimensions> = {}): TruckDimensions => ({ heightM: 3.8, widthM: 2.5, lengthM: 12, grossWeightT: 28, weightPerAxleT: 10, trailerCount: 0, ...over });
const truck = (over: Partial<Truck> = {}): Truck => ({
  id: 't1', registrationNumber: 'MH09AB1234', model: null, manufacturer: null, truckType: 'CONTAINER', axles: 3, fuelType: 'DIESEL', photoUrl: null, rcUrl: null,
  verificationStatus: 'NOT_SUBMITTED', isPrimary: true, tyre: null, dimensions: dims(), createdAt: new Date().toISOString(), ...over,
});

/** A straight line of `n` points, used as a route fixture (about 1 km between points at this spacing). */
const line = (a: GeoPoint, b: GeoPoint, n: number): GeoPoint[] => Array.from({ length: n }, (_x, i) => ({ lat: a.lat + ((b.lat - a.lat) * i) / (n - 1), lng: a.lng + ((b.lng - a.lng) * i) / (n - 1) }));

export async function run(assert: AssertLike, step: Step): Promise<void> {
  console.log('\nTruck profile');
  await step('size and weight are range-checked', () => {
    assert.equal(checkDimensions(dims()), null);
    assert.ok(checkDimensions(dims({ heightM: 9 })), 'a 9 m high truck is a typing mistake');
    assert.ok(checkDimensions(dims({ grossWeightT: 1 })));
    assert.ok(checkDimensions(dims({ heightM: null })), 'height is required');
    assert.equal(checkDimensions(dims({ weightPerAxleT: null })), null, 'axle load is optional');
    assert.ok(checkDimensions(dims({ trailerCount: 7 })));
  });
  await step('routing profile: complete truck → kilograms; incomplete truck → says what is missing, never guesses', () => {
    const ok = routingProfileOf(truck());
    assert.deepEqual(ok.missing, []);
    assert.deepEqual(ok.profile, { heightM: 3.8, widthM: 2.5, lengthM: 12, grossWeightKg: 28000, axleCount: 3, weightPerAxleKg: 10000, trailerCount: 0 });
    const bad = routingProfileOf(truck({ dimensions: dims({ heightM: null, grossWeightT: null }), axles: null }));
    assert.equal(bad.profile, null);
    assert.deepEqual(bad.missing, ['height', 'gross vehicle weight', 'number of axles']);
    assert.deepEqual(routingProfileOf(truck({ dimensions: null })).missing, ['height', 'width', 'length', 'gross vehicle weight']);
    assert.deepEqual(routingProfileOf(null).missing, ['truck']);
  });

  console.log('\nRoute geometry and progress');
  await step('flexible polyline: HERE’s documented example and a round trip', () => {
    const pts = decodePolyline('BFoz5xJ67i1B1B7PzIhaxL7Y');
    assert.equal(pts.length, 4);
    assert.deepEqual([pts[0].lat, pts[0].lng], [50.10228, 8.69821]);
    assert.deepEqual([pts[3].lat, pts[3].lng], [50.09878, 8.68752]);
    const route = line(KOLHAPUR, PUNE, 40).map((p) => ({ lat: Math.round(p.lat * 1e5) / 1e5, lng: Math.round(p.lng * 1e5) / 1e5 }));
    assert.deepEqual(decodePolyline(encodePolyline(route)), route);
    let threw = false;
    try { decodePolyline('!!!'); } catch { threw = true; }
    assert.ok(threw, 'garbage is rejected');
  });
  await step('progress: remaining distance and ETA are the provider’s totals scaled by position', () => {
    const route = line(KOLHAPUR, PUNE, 60);
    const total = polylineLengthM(route);
    const dur = 4 * 3600;
    const now = Date.UTC(2026, 11, 3, 6, 0, 0);
    const start = progressOnRoute(route, total, dur, KOLHAPUR, now);
    assert.ok(start && start.fraction < 0.001 && Math.abs(start.remainingM - total) < 200 && start.offRouteM < 5);
    const mid = progressOnRoute(route, total, dur, route[30], now);
    assert.ok(mid && Math.abs(mid.fraction - 30 / 59) < 0.01);
    assert.ok(Math.abs((mid?.remainingS ?? 0) - dur * (1 - 30 / 59)) < 120);
    assert.ok(Math.abs((mid?.etaMs ?? 0) - (now + (mid?.remainingS ?? 0) * 1000)) < 1);
    const end = progressOnRoute(route, total, dur, PUNE, now);
    assert.ok(end && end.remainingM < 200 && end.remainingS < 30);
  });
  await step('progress: a position 3 km off the route is reported as off route; no route → null', () => {
    const route = line(KOLHAPUR, PUNE, 60);
    const off = progressOnRoute(route, polylineLengthM(route), 3600, { lat: route[20].lat, lng: route[20].lng + 0.03 }, Date.now());
    assert.ok(off && off.offRouteM > 2500 && off.offRouteM < 3500);
    assert.equal(progressOnRoute([KOLHAPUR], 1000, 60, KOLHAPUR, Date.now()), null);
    assert.equal(progressOnRoute(route, 0, 60, KOLHAPUR, Date.now()), null);
  });
  await step('distance helpers', () => {
    assert.ok(Math.abs(distanceM(KOLHAPUR, PUNE) / 1000 - 206) < 5);
    assert.equal(formatRemaining(850), '850 m');
    assert.equal(formatRemaining(12400), '12.4 km');
    assert.equal(formatRemaining(180400), '180 km');
    assert.equal(sampleWaypoints(line(KOLHAPUR, PUNE, 30), 8).length, 8);
    assert.deepEqual(sampleWaypoints([KOLHAPUR, PUNE], 8), []);
  });

  console.log('\nTruck routing (HERE)');
  const req = (): RouteRequest => ({ origin: KOLHAPUR, destination: PUNE, vehicle: routingProfileOf(truck()).profile as NonNullable<ReturnType<typeof routingProfileOf>['profile']> });
  const hereFixture = (notices: { code: string; title: string; severity: string }[] = []) => {
    const pts = line(KOLHAPUR, PUNE, 30);
    return { routes: [{ sections: [
      { polyline: encodePolyline(pts.slice(0, 15)), summary: { length: 100000, duration: 6000 }, notices },
      { polyline: encodePolyline(pts.slice(14)), summary: { length: 130000, duration: 8000 }, notices: [] },
    ] }] };
  };
  await step('request: truck mode with the truck’s size in cm and weight in kg; no key means no call', async () => {
    await withEnv({ EXPO_PUBLIC_HERE_API_KEY: 'k-here', EXPO_PUBLIC_ROUTING_PROXY_URL: undefined }, async () => {
      const url = buildRouteUrl(req());
      assert.ok(url.startsWith('https://router.hereapi.com/v8/routes?'));
      const q = decodeURIComponent(url);
      for (const part of ['transportMode=truck', 'vehicle[height]=380', 'vehicle[width]=250', 'vehicle[length]=1200', 'vehicle[grossWeight]=28000', 'vehicle[axleCount]=3', 'vehicle[weightPerAxle]=10000', 'vehicle[trailerCount]=0', 'apiKey=k-here']) {
        assert.ok(q.includes(part), `missing ${part}`);
      }
      assert.ok(activeTruckRouting()?.id === 'here');
    });
    await withEnv({ EXPO_PUBLIC_HERE_API_KEY: undefined, EXPO_PUBLIC_ROUTING_PROXY_URL: undefined }, async () => {
      assert.equal(activeTruckRouting(), null);
      let called = false;
      await withFetch(async () => { called = true; return reply(200); }, async () => {
        await failsWith(assert, () => hereProvider.calculate(req()), (e) => e instanceof RoutingError && e.code === 'NOT_CONFIGURED' && !/EXPO_PUBLIC/.test(e.message), 'not configured, no developer text');
      });
      assert.ok(!called, 'no request is made without configuration');
    });
    await withEnv({ EXPO_PUBLIC_HERE_API_KEY: 'unused', EXPO_PUBLIC_ROUTING_PROXY_URL: 'https://proxy.test/route/' }, async () => {
      const url = buildRouteUrl(req());
      assert.ok(url.startsWith('https://proxy.test/route/routes?') && !url.includes('apiKey'), 'a proxy holds the key, the app sends none');
    });
  });
  await step('answer: sections are joined; distance, time and the provider’s own notices are kept', () => {
    const r = parseHereResponse(hereFixture([{ code: 'violatedVehicleRestriction', title: 'Violated vehicle restriction', severity: 'critical' }]), req(), new Date('2026-12-03T06:00:00Z'));
    assert.equal(r.providerId, 'here');
    assert.equal(r.distanceM, 230000);
    assert.equal(r.durationS, 14000);
    assert.equal(decodePolyline(r.encodedPolyline).length, 30, 'the shared joining point is not repeated');
    assert.deepEqual(r.notices, [{ code: 'violatedVehicleRestriction', title: 'Violated vehicle restriction', severity: 'critical' }]);
    assert.equal(r.calculatedAt, '2026-12-03T06:00:00.000Z');
  });
  await step('answer: nothing is invented when HERE returns no route or half a route', () => {
    let code = '';
    try { parseHereResponse({ routes: [] }, req()); } catch (e) { code = (e as RoutingError).code; }
    assert.equal(code, 'NO_ROUTE');
    try { parseHereResponse({ routes: [{ sections: [{ summary: { length: 5, duration: 5 } }] }] }, req()); } catch (e) { code = (e as RoutingError).code; }
    assert.equal(code, 'BAD_RESPONSE');
  });
  await step('calculate(): success, key rejected, quota, network failure, rejected route', async () => {
    await withEnv({ EXPO_PUBLIC_HERE_API_KEY: 'k', EXPO_PUBLIC_ROUTING_PROXY_URL: undefined }, async () => {
      const ok = await withFetch(async () => reply(200, hereFixture()), () => hereProvider.calculate(req()));
      assert.equal(ok.distanceM, 230000);
      const code = async (h: FetchHandler): Promise<string> => withFetch(h, async () => { try { await hereProvider.calculate(req()); return 'none'; } catch (e) { return (e as RoutingError).code; } });
      assert.equal(await code(async () => reply(403)), 'REJECTED');
      assert.equal(await code(async () => reply(429)), 'REJECTED');
      assert.equal(await code(async () => { throw new TypeError('Network request failed'); }), 'NETWORK');
      assert.equal(await code(async () => reply(400, { title: 'Malformed', cause: 'bad origin' })), 'REJECTED');
      await failsWith(assert, () => withFetch(async () => reply(429), () => hereProvider.calculate(req())), (e) => /usage limit/.test((e as Error).message), 'quota message');
    });
  });
  await step('route repository: stored with the journey, then cleared', async () => {
    const route: TruckRoute = parseHereResponse(hereFixture(), req());
    await repositories.route.save('driver-r', 'j1', route);
    assert.equal((await repositories.route.get('driver-r', 'j1'))?.distanceM, 230000);
    assert.equal(await repositories.route.get('driver-r', 'other'), null);
    await repositories.route.clear('driver-r', 'j1');
    assert.equal(await repositories.route.get('driver-r', 'j1'), null);
  });
  await step('wording of the unavailable message is exact; Google Maps hand-off warns and keeps the route’s shape', () => {
    assert.equal(TRUCK_ROUTE_UNAVAILABLE, 'Truck-specific route verification is unavailable. Check road restrictions before travelling.');
    const url = googleMapsDirectionsUrl(KOLHAPUR, PUNE, line(KOLHAPUR, PUNE, 30));
    assert.ok(url.includes('destination=18.520400,73.856700') && url.includes('origin=16.705000,74.243300') && url.includes('travelmode=driving'));
    assert.equal((url.match(/%7C/g) ?? []).length, 7, '8 waypoints');
  });

  console.log('\nFood Nearby (OpenStreetMap, offline checks of the logic; real-data checks: npm run test:food-live)');
  const node = (id: number, tags: Record<string, string>, lat = 16.71, lon = 74.25) => ({ type: 'node', id, lat, lon, tags });
  const osm = (elements: unknown[]): FakeResponse => reply(200, { elements });
  const fresh = () => { clearFoodCache(); resetOverpassState(); };
  await step('categories follow the OpenStreetMap tags; dhaba and hotel also need the name, not every restaurant', () => {
    assert.deepEqual(categoriesOf({ amenity: 'restaurant', name: 'Sai Family Restaurant' }), ['RESTAURANT']);
    assert.deepEqual(categoriesOf({ amenity: 'restaurant', name: 'Punjabi Dhaba' }).sort(), ['DHABA', 'RESTAURANT']);
    assert.deepEqual(categoriesOf({ amenity: 'fast_food', name: 'Sher-e-Punjab Dhabha' }).sort(), ['DHABA', 'FAST_FOOD']);
    assert.deepEqual(categoriesOf({ amenity: 'restaurant', name: 'Hotel Annapurna' }).sort(), ['HOTEL', 'RESTAURANT']);
    assert.deepEqual(categoriesOf({ tourism: 'hotel', name: 'Hotel Pearl' }), ['HOTEL']);
    assert.deepEqual(categoriesOf({ amenity: 'cafe', name: 'Chai Point' }), ['CAFE']);
    assert.deepEqual(categoriesOf({ amenity: 'restaurant', name: 'Hotelier Bistro' }), ['RESTAURANT'], '"Hotel" only as a word');
    assert.deepEqual(categoriesOf({ shop: 'bakery', name: 'Bakery' }), []);
  });
  await step('query and validation: one query for every kind, distance kept within 1-50 km, bad coordinates refused', () => {
    const q = buildFoodQuery(KOLHAPUR, 10);
    assert.ok(q.includes('[bbox:16.61517,74.14951,16.79483,74.33709]') && q.includes('"tourism"="hotel"') && q.includes('cafe') && q.includes('[timeout:25]'), q);
    assert.equal(validSearch({ center: KOLHAPUR, radiusKm: 500, category: 'ALL', query: '' }).radiusKm, 50);
    assert.equal(validSearch({ center: KOLHAPUR, radiusKm: 0, category: 'ALL', query: '' }).radiusKm, 1);
    for (const center of [{ lat: 95, lng: 74 }, { lat: NaN, lng: 74 }, { lat: 0, lng: 0 }]) {
      assert.ok((() => { try { validSearch({ center, radiusKm: 5, category: 'ALL', query: '' }); return false; } catch (e) { return (e as { code?: string }).code === 'VALIDATION_ERROR'; } })());
    }
  });
  await step('one request answers every category and name search; nearest first; unnamed and out-of-range places dropped', async () => {
    fresh();
    let calls = 0;
    const handler: FetchHandler = async () => { calls++; return osm([
      node(1, { amenity: 'restaurant', name: 'Far Restaurant' }, 16.76, 74.25),
      node(2, { amenity: 'restaurant', name: 'Highway Dhaba', phone: '+91 98765 43210;+91 1' }, 16.708, 74.244),
      node(3, { amenity: 'cafe', name: 'Chai Point' }),
      node(4, { tourism: 'hotel', name: 'Hotel Pearl' }),
      node(5, { amenity: 'fast_food' }),
      node(6, { amenity: 'restaurant', name: 'Out of range' }, 17.5, 74.25),
      { type: 'way', id: 7, center: { lat: 16.712, lon: 74.246 }, tags: { amenity: 'fast_food', name: 'Vada Pav Centre' } },
    ]); };
    const all = await withFetch(handler, () => searchFood({ center: KOLHAPUR, radiusKm: 10, category: 'ALL', query: '' }));
    assert.deepEqual(all.items.map((p) => p.name), ['Highway Dhaba', 'Vada Pav Centre', 'Chai Point', 'Hotel Pearl', 'Far Restaurant']);
    const dhaba = all.items[0];
    assert.deepEqual([dhaba.kind, dhaba.source, dhaba.phone, dhaba.rating ?? null, dhaba.openNow ?? null, dhaba.verificationStatus], ['DHABA', 'OSM', '+91 98765 43210', null, null, 'UNVERIFIED']);
    assert.equal(all.items.find((p) => p.id === 'osm-w7')?.kind, 'FOOD_STALL');
    const names = async (category: string, query = '', radiusKm = 10) => (await withFetch(handler, () => searchFood({ center: KOLHAPUR, radiusKm, category: category as never, query }))).items.map((p) => p.name);
    assert.deepEqual(await names('DHABA'), ['Highway Dhaba']);
    assert.deepEqual(await names('HOTEL'), ['Hotel Pearl']);
    assert.deepEqual(await names('CAFE'), ['Chai Point']);
    assert.deepEqual(await names('FAST_FOOD'), ['Vada Pav Centre']);
    assert.deepEqual(await names('RESTAURANT'), ['Highway Dhaba', 'Far Restaurant']);
    assert.deepEqual(await names('ALL', 'chai'), ['Chai Point']);
    assert.deepEqual(await names('ALL', 'nothing like this'), []);
    assert.deepEqual(await names('ALL', '', 5), ['Highway Dhaba', 'Vada Pav Centre', 'Chai Point', 'Hotel Pearl'], 'a smaller distance reuses the wider list');
    assert.equal(calls, 1, 'switching category, name or to a smaller distance sends no new request');
    assert.equal(foodPlaceFromSession('osm-n2')?.name, 'Highway Dhaba', 'the detail screen finds the place');
    await withFetch(handler, () => searchFood({ center: KOLHAPUR, radiusKm: 10, category: 'ALL', query: '' }, true));
    assert.equal(calls, 1, 'Refresh within a minute does not ask again');
    await withFetch(handler, () => searchFood({ center: KOLHAPUR, radiusKm: 20, category: 'ALL', query: '' }));
    assert.equal(calls, 2, 'a larger distance asks again');
  });
  await step('servers: an HTML error page with 200 is skipped, the next server answers and is tried first next time', async () => {
    fresh();
    const asked: string[] = [];
    await withEnv({ EXPO_PUBLIC_OVERPASS_URL: 'https://a.test/api/interpreter,https://b.test/api/interpreter' }, async () => {
      const handler: FetchHandler = async (url) => {
        asked.push(url);
        if (url.startsWith('https://a.test')) return { status: 200, ok: true, json: async () => { throw new SyntaxError('Unexpected token <'); } };
        return osm([node(1, { amenity: 'cafe', name: 'Chai Point' })]);
      };
      const r = await withFetch(handler, () => searchFood({ center: KOLHAPUR, radiusKm: 5, category: 'ALL', query: '' }));
      assert.equal(r.items.length, 1);
      await withFetch(handler, () => searchFood({ center: PUNE, radiusKm: 5, category: 'ALL', query: '' }));
    });
    assert.deepEqual(asked.map((u) => u.slice(8, 9)), ['a', 'b', 'b']);
  });
  await step('busy servers: clear message, then the app waits (back-off) instead of sending more requests', async () => {
    fresh();
    let calls = 0;
    await withEnv({ EXPO_PUBLIC_OVERPASS_URL: 'https://a.test/i,https://b.test/i' }, async () => {
      const handler: FetchHandler = async () => { calls++; return reply(calls === 1 ? 429 : 504); };
      await failsWith(assert, () => withFetch(handler, () => searchFood({ center: KOLHAPUR, radiusKm: 5, category: 'ALL', query: '' })),
        (e) => (e as { code?: string }).code === 'PLACES_BUSY' && /try again in about 15 seconds/.test((e as Error).message), 'busy');
      assert.equal(calls, 2, 'each server asked once');
      await failsWith(assert, () => withFetch(handler, () => searchFood({ center: KOLHAPUR, radiusKm: 5, category: 'CAFE', query: '' })), (e) => (e as { code?: string }).code === 'PLACES_BUSY', 'still waiting');
      assert.equal(calls, 2, 'no request during the back-off');
    });
  });
  await step('no internet, and an unusable answer, give clear errors and never an empty or invented list', async () => {
    const code = async (h: FetchHandler): Promise<string> => { fresh(); return withFetch(h, async () => { try { await searchFood({ center: KOLHAPUR, radiusKm: 5, category: 'ALL', query: '' }); return 'none'; } catch (e) { return (e as { code: string }).code; } }); };
    await withEnv({ EXPO_PUBLIC_OVERPASS_URL: 'https://a.test/i' }, async () => {
      assert.equal(await code(async () => { throw new TypeError('Network request failed'); }), 'PLACES_UNREACHABLE');
      assert.equal(await code(async () => reply(400)), 'PLACES_UNAVAILABLE');
      assert.equal(await code(async () => reply(200, { elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 26 seconds.' })), 'PLACES_TIMEOUT');
    });
    fresh();
  });

  console.log('\nLive location sharing');
  const session = (over: Partial<LiveShareSession> = {}): LiveShareSession => ({ id: 's1', journeyId: 'j1', url: 'https://share.test/s/abc', expiresAt: new Date(Date.now() + 3600000).toISOString(), updateToken: 'tok', startedAt: new Date().toISOString(), ...over });
  const point: LivePoint = { lat: 16.7, lng: 74.2, accuracyM: 12, at: new Date().toISOString() };
  const calls: string[] = [];
  const fake = (configured: boolean): LiveShareProvider => ({
    isConfigured: () => configured,
    missingConfiguration: () => 'missing LIVE_SHARE',
    async start(input) { calls.push(`start:${input.journeyId}`); const s = session(); return { id: s.id, url: s.url, expiresAt: s.expiresAt, updateToken: s.updateToken }; },
    async update(_s, p) { calls.push(`update:${p.lat}`); },
    async stop() { calls.push('stop'); },
  });
  await step('not configured: UNAVAILABLE, and starting is refused', async () => {
    setLiveShareProvider(fake(false));
    assert.equal(getShareStatus().state, 'UNAVAILABLE');
    await failsWith(assert, () => startSharing({ userId: 'u', journeyId: 'j1', consent: true, getPoint: async () => point }), (e) => e instanceof LiveShareError && e.code === 'NOT_CONFIGURED', 'refused');
    assert.deepEqual(calls, []);
  });
  await step('consent: sharing never starts without it', async () => {
    setLiveShareProvider(fake(true));
    await failsWith(assert, () => startSharing({ userId: 'u', journeyId: 'j1', consent: false as unknown as true, getPoint: async () => point }), (e) => e instanceof LiveShareError, 'no consent');
    assert.equal(getShareStatus().state, 'INACTIVE');
    assert.deepEqual(calls, []);
  });
  await step('start → ACTIVE only after the service made the link; first position is sent; stop closes it', async () => {
    const s = await startSharing({ userId: 'u', journeyId: 'j1', consent: true, getPoint: async () => point });
    assert.equal(s.url, 'https://share.test/s/abc');
    assert.equal(getShareStatus().state, 'ACTIVE');
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(calls, ['start:j1', 'update:16.7']);
    assert.equal(getShareStatus().lastUpdateAt, point.at);
    const r = await stopSharing('u');
    assert.ok(r.closedOnService);
    assert.equal(getShareStatus().state, 'INACTIVE');
    assert.equal(calls[calls.length - 1], 'stop');
  });
  await step('a failed position update is reported, and the state is not pretended to be fine', async () => {
    const provider = fake(true);
    provider.update = async () => { throw new LiveShareError('NETWORK', 'Could not reach the live-share service.'); };
    setLiveShareProvider(provider);
    await startSharing({ userId: 'u', journeyId: 'j2', consent: true, getPoint: async () => point });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(getShareStatus().lastError, 'Could not reach the live-share service.');
    assert.equal(getShareStatus().lastUpdateAt, null, 'nothing reached the service');
    await stopSharing('u');
  });
  await step('stop works even when the service cannot be reached, and says so', async () => {
    const provider = fake(true);
    provider.stop = async () => { throw new LiveShareError('NETWORK', 'offline'); };
    setLiveShareProvider(provider);
    await startSharing({ userId: 'u', journeyId: 'j3', consent: true, getPoint: async () => point });
    const r = await stopSharing('u');
    assert.equal(r.closedOnService, false);
    assert.equal(getShareStatus().state, 'INACTIVE', 'sharing has stopped on this phone');
  });
  await step('after a restart: continues for the running journey, closes sessions that ended or expired', async () => {
    setLiveShareProvider(fake(true));
    calls.length = 0;
    await startSharing({ userId: 'u', journeyId: 'j4', consent: true, getPoint: async () => point });
    // simulate a restart: the in-memory session is gone but the stored one remains
    await stopSharingMemoryOnly();
    await resumeSharing('u', 'other-journey', async () => point);
    assert.equal(getShareStatus().state, 'INACTIVE', 'journey no longer active → closed');
    assert.equal(calls[calls.length - 1], 'stop');
  });
  await step('HTTP service client: create / update / stop with the right requests', async () => {
    await withEnv({ EXPO_PUBLIC_LIVE_SHARE_API_URL: 'https://share.test/api/' }, async () => {
      const seen: { url: string; method?: string; auth?: string }[] = [];
      const handler: FetchHandler = async (url, init) => {
        seen.push({ url, method: init.method, auth: init.headers?.Authorization });
        if (init.method === 'POST') return reply(201, { id: 's9', url: 'https://share.test/s/zzz', expiresAt: '2030-01-01T00:00:00Z', updateToken: 'T9' });
        if (init.method === 'DELETE') return reply(404);
        return reply(204);
      };
      await withFetch(handler, async () => {
        const created = await httpLiveShareProvider.start({ journeyId: 'j9', expiresInMinutes: 60 });
        assert.equal(created.url, 'https://share.test/s/zzz');
        const s = session({ id: 's9', updateToken: 'T9' });
        await httpLiveShareProvider.update(s, point);
        await httpLiveShareProvider.stop(s);
      });
      assert.deepEqual(seen.map((x) => `${x.method} ${x.url}`), ['POST https://share.test/api/live-shares', 'PUT https://share.test/api/live-shares/s9/location', 'DELETE https://share.test/api/live-shares/s9']);
      assert.equal(seen[1].auth, 'Bearer T9', 'updates use the share’s own token');
      await failsWith(assert, () => withFetch(async () => reply(201, { id: 'x' }), () => httpLiveShareProvider.start({ journeyId: 'j', expiresInMinutes: 1 })), (e) => e instanceof LiveShareError && e.code === 'REJECTED', 'incomplete answer');
      await failsWith(assert, () => withFetch(async () => { throw new TypeError('x'); }, () => httpLiveShareProvider.start({ journeyId: 'j', expiresInMinutes: 1 })), (e) => (e as LiveShareError).code === 'NETWORK', 'network');
    });
    await withEnv({ EXPO_PUBLIC_LIVE_SHARE_API_URL: undefined }, async () => {
      assert.equal(httpLiveShareProvider.isConfigured(), false);
      await failsWith(assert, () => httpLiveShareProvider.start({ journeyId: 'j', expiresInMinutes: 1 }), (e) => (e as LiveShareError).code === 'NOT_CONFIGURED' && !/EXPO_PUBLIC/.test((e as Error).message), 'no url, no developer text');
    });
  });
}

/** Forget the running session in memory without touching storage (a restart). */
async function stopSharingMemoryOnly(): Promise<void> {
  const mod = await import('../../src/driver/sharing/liveShareRunner');
  mod.__forgetRunningSessionForTests();
}
