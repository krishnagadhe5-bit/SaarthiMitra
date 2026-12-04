/**
 * Checks for upcoming toll plaza tracking, against synthetic geometry and canned responses (no network, no
 * keys). The plaza names below are test labels, not real toll plazas.
 * Run with:  npm run test:local   (loaded by scripts/local-selftest.js).
 */
import { repositories } from '../../src/driver/data';
import { tollDataStatus, tollSource } from '../../src/driver/config/services';
import { buildRouteUrl, parseHereResponse } from '../../src/driver/routing/hereProvider';
import { encodePolyline } from '../../src/driver/routing/flexiblePolyline';
import { distanceM, polylineLengthM, projectOnRoute } from '../../src/driver/routing/routeProgress';
import type { ProviderToll, RouteRequest, TruckRoute } from '../../src/driver/routing/types';
import { activeTollProvider, hereTollProvider, parseProxyAnswer, proxyTollProvider } from '../../src/driver/tolls/providers';
import { advanceProgress, matchTollsToRoute, tollLines, tollStatus, PASS_MARGIN_M, type Progress, type TollFetchState, type TollStatusInput } from '../../src/driver/tolls/routeTolls';
import { TollDataError } from '../../src/driver/tolls/types';
import { routingProfileOf } from '../../src/driver/utils/truckProfile';
import type { GeoPoint, Truck } from '../../src/driver/types';

interface AssertLike {
  equal(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
}
type Step = (name: string, fn: () => Promise<void> | void) => Promise<void>;
interface FakeResponse { status: number; ok: boolean; json: () => Promise<unknown> }
const reply = (status: number, body: unknown = {}): FakeResponse => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const g = globalThis as unknown as { fetch: unknown };
async function withFetch<T>(handler: (url: string, init: { method?: string; body?: string }) => Promise<FakeResponse>, fn: () => Promise<T>): Promise<T> {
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
async function errorCode(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'none';
  } catch (e) {
    return e instanceof TollDataError ? e.code : `other:${String(e)}`;
  }
}

const A: GeoPoint = { lat: 16.705, lng: 74.2433 };
const B: GeoPoint = { lat: 18.5204, lng: 73.8567 };
const line = (a: GeoPoint, b: GeoPoint, n: number): GeoPoint[] => Array.from({ length: n }, (_x, i) => ({ lat: a.lat + ((b.lat - a.lat) * i) / (n - 1), lng: a.lng + ((b.lng - a.lng) * i) / (n - 1) }));
const at = (pts: GeoPoint[], f: number): GeoPoint => {
  // point at fraction f of the polyline length
  const total = polylineLengthM(pts);
  let walked = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = distanceM(pts[i - 1], pts[i]);
    if (walked + seg >= f * total) {
      const t = (f * total - walked) / seg;
      return { lat: pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * t, lng: pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * t };
    }
    walked += seg;
  }
  return pts[pts.length - 1];
};
/** Moves a point east by `m` metres (sideways from a mostly north–south route). */
const east = (p: GeoPoint, m: number): GeoPoint => ({ lat: p.lat, lng: p.lng + m / (111320 * Math.cos((p.lat * Math.PI) / 180)) });
const toll = (id: string, name: string, location: GeoPoint): ProviderToll => ({ id, name, location });

const ROUTE = line(A, B, 80);
const LENGTH = polylineLengthM(ROUTE);
const ROUTE_M = 230000;
const SOURCE = { id: 'proxy', name: 'Test source' };

function ready(tolls: ProviderToll[]): TollFetchState {
  const m = matchTollsToRoute(ROUTE, tolls);
  return { kind: 'READY', source: SOURCE, tolls: m.tolls, droppedOffRoute: m.droppedOffRoute };
}
function input(over: Partial<TollStatusInput>): TollStatusInput {
  return {
    hasJourney: true, missingConfiguration: null, routeProblem: null, routeLoading: false, fetch: null,
    position: { status: 'ok', updatedAt: 1_000_000 }, progress: null, routeDistanceM: ROUTE_M, polylineLengthM: LENGTH, nowMs: 1_000_000, ...over,
  };
}
const drive = (fractions: number[], key = 'r1'): Progress => {
  let p: Progress | null = null;
  for (const f of fractions) p = advanceProgress(p, key, ROUTE, at(ROUTE, f));
  return p as Progress;
};

const truck = (): Truck => ({
  id: 't1', registrationNumber: 'MH09AB1234', model: null, manufacturer: null, truckType: 'CONTAINER', axles: 3, fuelType: 'DIESEL', photoUrl: null, rcUrl: null,
  verificationStatus: 'NOT_SUBMITTED', isPrimary: true, tyre: null, createdAt: new Date().toISOString(),
  dimensions: { heightM: 3.8, widthM: 2.5, lengthM: 12, grossWeightT: 28, weightPerAxleT: 10, trailerCount: 0 },
});

export async function run(assert: AssertLike, step: Step): Promise<void> {
  console.log('\nUpcoming toll plaza');
  const T1 = toll('t1', 'Test Plaza One', at(ROUTE, 0.3));
  const T2 = toll('t2', 'Test Plaza Two', at(ROUTE, 0.6));

  await step('1. no active journey: no toll is shown even when toll data is loaded', () => {
    const s = tollStatus(input({ hasJourney: false, fetch: ready([T1]), progress: drive([0.1]) }));
    assert.equal(s.kind, 'NO_JOURNEY');
  });

  await step('2. one toll on the route ahead: it is the next toll, with the distance along the route', () => {
    const s = tollStatus(input({ fetch: ready([T1]), progress: drive([0.1]) }));
    assert.equal(s.kind, 'NEXT');
    if (s.kind !== 'NEXT') return;
    assert.equal(s.toll.name, 'Test Plaza One');
    assert.ok(Math.abs(s.remainingM - 0.2 * ROUTE_M) < 500, `remaining ${s.remainingM} ≈ 20% of the provider route distance`);
    assert.equal(s.source.name, 'Test source', 'the data source is always attached');
  });

  await step('3. truck moves closer: remaining distance goes down', () => {
    const far = tollStatus(input({ fetch: ready([T1]), progress: drive([0.1]) }));
    const near = tollStatus(input({ fetch: ready([T1]), progress: drive([0.1, 0.2, 0.28]) }));
    assert.ok(far.kind === 'NEXT' && near.kind === 'NEXT' && near.remainingM < far.remainingM && near.remainingM > 0);
  });

  await step('4. truck passes the toll: the following toll is shown; being AT the toll is not "passed"', () => {
    const atToll = advanceProgress(drive([0.1, 0.2]), 'r1', ROUTE, T1.location);
    const s0 = tollStatus(input({ fetch: ready([T1, T2]), progress: atToll }));
    assert.ok(s0.kind === 'NEXT' && s0.toll.id === 't1', 'at the plaza it is still the next toll');
    const beside = advanceProgress(drive([0.1, 0.2]), 'r1', ROUTE, east(T1.location, 120));
    const s1 = tollStatus(input({ fetch: ready([T1, T2]), progress: beside }));
    assert.ok(s1.kind === 'NEXT' && s1.toll.id === 't1', 'close to the plaza (beside the road) is not passed');
    const beyond = drive([0.1, 0.2, 0.3 + (PASS_MARGIN_M * 3) / LENGTH]);
    const s2 = tollStatus(input({ fetch: ready([T1, T2]), progress: beyond }));
    assert.ok(s2.kind === 'NEXT' && s2.toll.id === 't2', 'beyond the plaza along the route, the next toll is shown');
  });

  await step('5. several tolls: shown in driving order, duplicates once, tolls off the route dropped', () => {
    const dupOfT2 = toll('t2-other-direction', 'TEST PLAZA TWO', east(at(ROUTE, 0.601), 40));
    const parallel = toll('p1', 'Parallel Highway Plaza', east(at(ROUTE, 0.45), 1500));
    const m = matchTollsToRoute(ROUTE, [T2, parallel, dupOfT2, T1]);
    assert.deepEqual(m.tolls.map((t) => t.id), ['t1', 't2']);
    assert.equal(m.droppedOffRoute, 1, 'the toll 1.5 km away on a parallel road is not on this route');
    assert.equal(m.droppedDuplicates, 1);
    const lines = tollLines(m.tolls, drive([0.4]), ROUTE_M, LENGTH);
    assert.deepEqual(lines.map((l) => l.passed), [true, false]);
  });

  await step('6. no toll on the active route: "No upcoming toll plaza" (also after the last one is passed)', () => {
    assert.equal(tollStatus(input({ fetch: ready([]), progress: drive([0.1]) })).kind, 'NO_TOLL_AHEAD');
    assert.equal(tollStatus(input({ fetch: ready([T1]), progress: drive([0.1, 0.5]) })).kind, 'NO_TOLL_AHEAD');
  });

  await step('7. toll data unavailable: no toll name or distance, a reason instead', async () => {
    const s = tollStatus(input({ missingConfiguration: 'No toll-data source is configured.', fetch: ready([T1]), progress: drive([0.1]) }));
    assert.ok(s.kind === 'UNAVAILABLE' && /No toll-data source/.test(s.reason));
    const e = tollStatus(input({ fetch: { kind: 'ERROR', message: 'x' }, progress: drive([0.1]) }));
    assert.equal(e.kind, 'UNAVAILABLE');
    const noRoute = tollStatus(input({ routeProblem: 'no route' }));
    assert.equal(noRoute.kind, 'UNAVAILABLE', 'without a truck route there are no tolls');
    let rejected = false;
    try { parseProxyAnswer({ tolls: [] }); } catch (err) { rejected = err instanceof TollDataError && err.code === 'BAD_RESPONSE'; }
    assert.ok(rejected, 'an answer without its source is rejected');
    const parsed = parseProxyAnswer({ source: 'Svc', tolls: [{ name: 'Ok', lat: 18, lng: 73 }, { name: '', lat: 18, lng: 73 }, { name: 'No position' }, { name: 'Bad', lat: 999, lng: 73 }] });
    assert.deepEqual(parsed.tolls.map((t) => t.name), ['Ok'], 'tolls without a name or a valid position are dropped, never filled in');
    const r = { providerId: 'here', encodedPolyline: encodePolyline(ROUTE), distanceM: ROUTE_M } as TruckRoute;
    assert.equal(await errorCode(() => hereTollProvider.tollsForRoute(r)), 'NOT_REQUESTED', 'a route calculated without tolls is not treated as toll-free');
  });

  await step('8. GPS unavailable, denied or stale: "Waiting for location update", never a stale distance', () => {
    const denied = tollStatus(input({ fetch: ready([T1]), position: { status: 'denied', updatedAt: null } }));
    assert.ok(denied.kind === 'WAITING_FOR_LOCATION' && /permission/.test(denied.reason));
    const none = tollStatus(input({ fetch: ready([T1]), position: { status: 'unavailable', updatedAt: null } }));
    assert.equal(none.kind, 'WAITING_FOR_LOCATION');
    const stale = tollStatus(input({ fetch: ready([T1]), progress: drive([0.1]), position: { status: 'ok', updatedAt: 1_000_000 }, nowMs: 1_000_000 + 3 * 60 * 1000 }));
    assert.ok(stale.kind === 'WAITING_FOR_LOCATION' && stale.lastKnownNext?.id === 't1' && !('remainingM' in stale), 'name may stay, distance is hidden');
    const offRoute = tollStatus(input({ fetch: ready([T1]), progress: advanceProgress(null, 'r1', ROUTE, east(at(ROUTE, 0.1), 800)) }));
    assert.equal(offRoute.kind, 'OFF_ROUTE');
  });

  await step('9. internet disconnected: the toll service call fails with NETWORK and nothing is invented', async () => {
    await withEnv({ EXPO_PUBLIC_TOLL_DATA_PROVIDER: 'proxy', EXPO_PUBLIC_TOLL_PROXY_URL: 'https://tolls.test/api/' }, async () => {
      const r = { providerId: 'here', encodedPolyline: encodePolyline(ROUTE), distanceM: ROUTE_M, origin: A, destination: B } as TruckRoute;
      assert.equal(await errorCode(() => withFetch(async () => { throw new TypeError('Network request failed'); }, () => proxyTollProvider.tollsForRoute(r))), 'NETWORK');
      assert.equal(await errorCode(() => withFetch(async () => reply(500), () => proxyTollProvider.tollsForRoute(r))), 'REJECTED');
      assert.equal(await errorCode(() => withFetch(async () => reply(200, '<html>'), () => proxyTollProvider.tollsForRoute(r))), 'BAD_RESPONSE');
      let seen: { url: string; body: Record<string, unknown> } | null = null;
      const ok = await withFetch(async (url, init) => { seen = { url, body: JSON.parse(init.body ?? '{}') as Record<string, unknown> }; return reply(200, { source: 'Svc', tolls: [{ id: 'x', name: 'Test Plaza One', lat: T1.location.lat, lng: T1.location.lng }] }); }, () => proxyTollProvider.tollsForRoute(r));
      const req = seen as unknown as { url: string; body: Record<string, unknown> };
      assert.equal(req.url, 'https://tolls.test/api/tolls/route');
      assert.equal(req.body.polyline, r.encodedPolyline, 'the service receives the active route geometry, not just a position');
      assert.equal(ok.tolls.length, 1);
    });
  });

  await step('10. route changes: progress resets and tolls are matched to the NEW route only', () => {
    const old = drive([0.1, 0.5], 'old');
    const fresh = advanceProgress(old, 'new', ROUTE, at(ROUTE, 0.1));
    assert.ok(fresh.maxAlongM < old.maxAlongM, 'progress from the old route is not carried over');
    const detour = line(at(ROUTE, 0.2), east(at(ROUTE, 0.5), 20000), 40);
    const m = matchTollsToRoute(detour, [T1, T2]);
    assert.equal(m.tolls.length, 0, 'tolls of the old route are not shown on the new one');
  });

  await step('11. journey ends: tracking stops (NO_JOURNEY) and the stored route with its tolls is removed', async () => {
    const U = 'toll-user';
    const j = await repositories.journey.start(U, { origin: 'A', destination: 'B', truckId: null, registrationNumber: null });
    await repositories.route.save(U, j.id, { providerId: 'here', providerName: 'HERE', encodedPolyline: encodePolyline(ROUTE), distanceM: ROUTE_M, durationS: 1, notices: [], origin: A, destination: B, calculatedAt: 'x', tolls: [T1] });
    await repositories.journey.end(U);
    assert.equal(await repositories.route.get(U, j.id), null);
    assert.equal(tollStatus(input({ hasJourney: false, fetch: ready([T1]) })).kind, 'NO_JOURNEY');
  });

  await step('12. app restart during a journey: tolls come back from the stored route; progress rebuilds from GPS', async () => {
    const U = 'toll-user-2';
    const j = await repositories.journey.start(U, { origin: 'A', destination: 'B', truckId: null, registrationNumber: null });
    await repositories.route.save(U, j.id, { providerId: 'here', providerName: 'HERE', encodedPolyline: encodePolyline(ROUTE), distanceM: ROUTE_M, durationS: 1, notices: [], origin: A, destination: B, calculatedAt: 'x', tolls: [T1, T2] });
    const stored = await repositories.route.get(U, j.id);
    const fetched = await withEnv({ EXPO_PUBLIC_TOLL_DATA_PROVIDER: 'here', EXPO_PUBLIC_HERE_API_KEY: 'k' }, () => hereTollProvider.tollsForRoute(stored as TruckRoute));
    const m = matchTollsToRoute(ROUTE, fetched.tolls);
    const s = tollStatus(input({ fetch: { kind: 'READY', source: fetched.source, tolls: m.tolls, droppedOffRoute: 0 }, progress: advanceProgress(null, 'r', ROUTE, at(ROUTE, 0.45)) }));
    assert.ok(s.kind === 'NEXT' && s.toll.id === 't2', 'after a restart in the middle of the route, the first toll is already behind');
    await repositories.journey.end(U);
  });

  await step('13. coverage: off by default, no silent fallback, HERE tolls only from the same route request', async () => {
    await withEnv({ EXPO_PUBLIC_TOLL_DATA_PROVIDER: undefined, EXPO_PUBLIC_HERE_API_KEY: 'k', EXPO_PUBLIC_TOLL_PROXY_URL: 'https://tolls.test' }, async () => {
      assert.equal(tollSource(), null);
      assert.equal(activeTollProvider(), null, 'no source is used until one is chosen explicitly');
      assert.ok(/EXPO_PUBLIC_TOLL_DATA_PROVIDER/.test(tollDataStatus().missing));
    });
    await withEnv({ EXPO_PUBLIC_TOLL_DATA_PROVIDER: 'proxy', EXPO_PUBLIC_TOLL_PROXY_URL: undefined, EXPO_PUBLIC_HERE_API_KEY: 'k' }, async () => {
      assert.equal(activeTollProvider(), null, 'the proxy is not configured, and HERE is NOT used instead');
      assert.ok(/EXPO_PUBLIC_TOLL_PROXY_URL/.test(tollDataStatus().missing));
    });
    await withEnv({ EXPO_PUBLIC_TOLL_DATA_PROVIDER: 'here', EXPO_PUBLIC_HERE_API_KEY: undefined, EXPO_PUBLIC_ROUTING_PROXY_URL: undefined }, async () => {
      assert.equal(activeTollProvider(), null);
      assert.ok(/EXPO_PUBLIC_HERE_API_KEY/.test(tollDataStatus().missing));
    });
    await withEnv({ EXPO_PUBLIC_TOLL_DATA_PROVIDER: 'here', EXPO_PUBLIC_HERE_API_KEY: 'k', EXPO_PUBLIC_ROUTING_PROXY_URL: undefined }, async () => {
      assert.equal(activeTollProvider()?.id, 'here');
      const req: RouteRequest = { origin: A, destination: B, vehicle: routingProfileOf(truck()).profile as NonNullable<ReturnType<typeof routingProfileOf>['profile']>, includeTolls: true };
      const q = decodeURIComponent(buildRouteUrl(req));
      assert.ok(q.includes('return=polyline,summary,tolls') && q.includes('currency=INR'));
      assert.ok(decodeURIComponent(buildRouteUrl({ ...req, includeTolls: false })).includes('return=polyline,summary&'), 'tolls are not requested (or billed) when off');
      const pts = line(A, B, 30);
      const json = { routes: [{ sections: [{ polyline: encodePolyline(pts), summary: { length: ROUTE_M, duration: 9000 }, tolls: [
        { tollSystem: 'SYS', tollCollectionLocations: [{ name: 'Test Plaza One', location: { lat: 17.2, lng: 74.1 } }, { name: '', location: { lat: 17.3, lng: 74.1 } }, { name: 'No position' }] },
      ] }] }] };
      const withTolls = parseHereResponse(json, req);
      assert.deepEqual(withTolls.tolls?.map((t) => t.name), ['Test Plaza One'], 'only named tolls with a position are kept');
      assert.equal(parseHereResponse(json, { ...req, includeTolls: false }).tolls, undefined);
    });
  });

  await step('projection follows the direction of travel where a route passes the same place twice', () => {
    const out = line(A, east(A, 5000), 20);
    const back = line(east(A, 5000), { lat: A.lat + 0.0001, lng: A.lng }, 20).slice(1);
    const loop = [...out, ...back];
    const p = east(A, 1000);
    const goingOut = projectOnRoute(loop, p, 900);
    const comingBack = projectOnRoute(loop, p, polylineLengthM(loop) - 1100);
    assert.ok(goingOut.alongM < 2000 && comingBack.alongM > 7000, `${goingOut.alongM} / ${comingBack.alongM}`);
  });
}
