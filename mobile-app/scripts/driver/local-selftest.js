/**
 * Self-test for the local server (src/local). Runs in plain Node, no phone needed:
 *   npm run test:local
 *
 * It transpiles the TypeScript on the fly, replaces AsyncStorage with memory and replaces `fetch` with a
 * canned OpenStreetMap (Overpass) answer, so the test never touches the network. It checks that:
 *   - accounts, profile, trucks work with the dummy OTP;
 *   - nearby places come ONLY from the OpenStreetMap data (nothing invented: no ratings, stock, prices,
 *     availability or verification);
 *   - SOS / tyre / mechanic requests are refused with NO_SERVICE (so the app keeps them as "NOT SENT");
 *   - history, payments and notifications are empty because nothing real has happened.
 */
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const assert = require('node:assert/strict');
const ts = require('typescript');

const memory = new Map();
const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === '@react-native-async-storage/async-storage') {
    return {
      __esModule: true,
      default: {
        getItem: async (k) => memory.get(k) ?? null,
        setItem: async (k, v) => { memory.set(k, v); },
        removeItem: async (k) => { memory.delete(k); },
        getAllKeys: async () => [...memory.keys()],
        multiRemove: async (keys) => { keys.forEach((k) => memory.delete(k)); },
      },
    };
  }
  if (request === 'react-native') return { Platform: { OS: 'android' } };
  if (request === 'expo-secure-store') {
    const secure = new Map();
    return {
      getItemAsync: async (k) => secure.get(k) ?? null,
      setItemAsync: async (k, v) => { secure.set(k, v); },
      deleteItemAsync: async (k) => { secure.delete(k); },
    };
  }
  return origLoad.call(this, request, ...rest);
};
require.extensions['.ts'] = (module, filename) => {
  const out = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  module._compile(out.outputText, filename);
};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  try {
    return origResolve.call(this, request, parent, ...rest);
  } catch (e) {
    if (request.startsWith('.')) {
      const p = path.resolve(path.dirname(parent.filename), request);
      for (const c of [`${p}.ts`, path.join(p, 'index.ts')]) if (fs.existsSync(c)) return c;
    }
    throw e;
  }
};
global.__DEV__ = false;

const LAT = 16.7;
const LNG = 74.24;
// Canned Overpass answer: two mechanics (one without a name), a tyre shop, two food places (one unnamed), one far-away mechanic.
const ELEMENTS = [
  { type: 'node', id: 1, lat: LAT + 0.01, lon: LNG + 0.01, tags: { shop: 'car_repair', name: 'Patil Garage', phone: '+91 98765 43210;+91 90000 00000', 'addr:street': 'NH48', 'addr:city': 'Kolhapur', opening_hours: 'Mo-Sa 09:00-18:00' } },
  { type: 'way', id: 2, center: { lat: LAT + 0.03, lon: LNG }, tags: { shop: 'truck_repair' } },
  { type: 'node', id: 3, lat: LAT - 0.02, lon: LNG + 0.02, tags: { shop: 'tyres', name: 'Shree Tyres', brand: 'MRF' } },
  { type: 'node', id: 4, lat: LAT + 0.02, lon: LNG - 0.01, tags: { amenity: 'restaurant', name: 'Highway Dhaba', cuisine: 'punjabi;north_indian' } },
  { type: 'node', id: 5, lat: LAT + 0.02, lon: LNG - 0.02, tags: { amenity: 'restaurant' } },
  { type: 'node', id: 6, lat: LAT + 1.0, lon: LNG, tags: { shop: 'car_repair', name: 'Far Garage' } },
  { type: 'node', id: 7, lat: LAT + 0.01, lon: LNG - 0.03, tags: { amenity: 'fast_food', name: 'Misal Centre', cuisine: 'maharashtrian' } },
];
let fetchCalls = 0;
global.fetch = async (url, init) => {
  fetchCalls++;
  assert.match(String(url), /overpass/);
  assert.equal(init.method, 'POST');
  return { ok: true, status: 200, json: async () => ({ elements: ELEMENTS }) };
};

const { localRequest, setFoodSource } = require('../../src/driver/local/server.ts');
const { DUMMY_OTP } = require('../../src/driver/local/config.ts');
const call = (m, p, body) => localRequest(m, p, { body });
const fails = async (fn, code) => {
  try {
    await fn();
  } catch (e) {
    assert.equal(e.code, code, `expected ${code}, got ${e.code}: ${e.message}`);
    return e;
  }
  assert.fail(`expected ${code}`);
};

let passed = 0;
const step = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log('  ✔', name);
  } catch (e) {
    console.log('  ✖', name, '\n   ', e.message);
    process.exitCode = 1;
  }
};
let n = 0;
const cid = () => `client-req-${++n}-xxxxxxxx`;
const loc = { lat: LAT, lng: LNG, source: 'GPS', address: 'Test spot' };

(async () => {
  console.log('\nLogin (dummy OTP) and registration – India +91 only');
  await step('config says dummy OTP, requests not enabled, no simulator', async () => {
    const c = await call('GET', '/auth/config');
    assert.equal(c.otpMode, 'dummy');
    assert.equal(c.requestsEnabled, false);
    assert.equal(c.devSimulatorEnabled, false);
  });
  await step('mobile number must be exactly 10 digits starting 6-9', async () => {
    for (const bad of ['12345', '1234567890', '98765432101', '+919876543210', '']) {
      await fails(() => call('POST', '/auth/send-otp', { phone: bad, purpose: 'LOGIN' }), 'VALIDATION_ERROR');
    }
  });
  await step('unknown number is told to register first', async () => {
    await fails(() => call('POST', '/auth/send-otp', { phone: '9111111111', purpose: 'LOGIN' }), 'USER_NOT_FOUND');
  });
  await step('registration validates, then dummy OTP creates the account (country is always +91)', async () => {
    const reg = { fullName: 'Test Driver', phone: '9222222222', address: '1 Test Road', state: 'Maharashtra', city: 'Kolhapur', preferredLanguage: 'mr', countryCode: '+977' };
    await fails(() => call('POST', '/auth/register', { ...reg, fullName: 'x' }), 'VALIDATION_ERROR');
    await fails(() => call('POST', '/auth/register', { ...reg, city: '' }), 'VALIDATION_ERROR');
    const otp = await call('POST', '/auth/register', reg);
    assert.equal(otp.smsDelivered, false, 'no SMS is claimed');
    assert.equal(otp.sent, false);
    await call('POST', '/auth/send-otp', { phone: '9222222222', purpose: 'REGISTER' });
    await fails(() => call('POST', '/auth/verify-otp', { phone: '9222222222', otp: '000000', purpose: 'REGISTER' }), 'OTP_INVALID');
    const r = await call('POST', '/auth/verify-otp', { phone: '9222222222', otp: DUMMY_OTP, purpose: 'REGISTER' });
    assert.equal(r.isNewUser, true);
    const me = await call('GET', '/drivers/me');
    assert.equal(me.countryCode, '+91', 'other country codes are ignored');
    assert.equal(me.preferredLanguage, 'mr');
    assert.equal(me.kyc.status, 'NOT_SUBMITTED');
    await fails(() => call('POST', '/auth/register', reg), 'ALREADY_REGISTERED');
  });
  await step('login works with the dummy OTP, logout ends the session', async () => {
    await call('POST', '/auth/logout');
    await fails(() => call('GET', '/drivers/me'), 'SESSION_EXPIRED');
    await call('POST', '/auth/send-otp', { phone: '9222222222', purpose: 'LOGIN' });
    const r = await call('POST', '/auth/verify-otp', { phone: '9222222222', otp: DUMMY_OTP, purpose: 'LOGIN' });
    assert.equal(r.isNewUser, false);
    assert.equal((await call('GET', '/drivers/me')).fullName, 'Test Driver');
  });
  await step('email code login works for the same account (dummy code, no email sent)', async () => {
    await call('PUT', '/drivers/me', { email: 'driver@example.test' });
    await call('POST', '/auth/logout');
    await fails(() => call('POST', '/auth/email/send-code', { email: 'nobody@example.test', purpose: 'LOGIN' }), 'USER_NOT_FOUND');
    await call('POST', '/auth/email/send-code', { email: 'Driver@example.test', purpose: 'LOGIN' });
    await fails(() => call('POST', '/auth/email/verify', { email: 'driver@example.test', code: '000000', purpose: 'LOGIN' }), 'OTP_INVALID');
    const r = await call('POST', '/auth/email/verify', { email: 'driver@example.test', code: DUMMY_OTP, purpose: 'LOGIN' });
    assert.equal(r.isNewUser, false);
    assert.equal((await call('GET', '/drivers/me')).fullName, 'Test Driver');
  });

  console.log('\nProfile, licence, truck');
  let truckId;
  await step('profile edit validates and saves; licence is never auto-verified', async () => {
    await fails(() => call('PUT', '/drivers/me', { emergencyContact: '123' }), 'VALIDATION_ERROR');
    const p = await call('PUT', '/drivers/me', { emergencyContact: '+919800000009', city: 'Hatkanangale', licence: { number: 'MH12 20190012345', type: 'HGMV', expiryDate: '2030-01-01' } });
    assert.equal(p.emergencyContact, '+919800000009');
    assert.equal(p.city, 'Hatkanangale');
    await fails(() => call('POST', '/drivers/kyc/submit'), 'INCOMPLETE');
  });
  await step('truck: registration validated, first truck is primary, duplicates refused', async () => {
    await fails(() => call('POST', '/trucks', { registrationNumber: 'bad' }), 'VALIDATION_ERROR');
    const t = await call('POST', '/trucks', { registrationNumber: 'mh 09 ab 1234', truckType: 'CONTAINER', tyre: { tyreSize: '295/80R22.5', spareAvailable: true } });
    assert.equal(t.registrationNumber, 'MH09AB1234');
    assert.equal(t.isPrimary, true);
    truckId = t.id;
    await fails(() => call('POST', '/trucks', { registrationNumber: 'MH09AB1234' }), 'DUPLICATE_TRUCK');
  });

  console.log('\nNearby places – real OpenStreetMap data only');
  let mechId;
  await step('mechanics: real, nearest first, radius respected, nothing invented', async () => {
    const r = await call('GET', `/mechanics/nearby?lat=${LAT}&lng=${LNG}&radiusKm=10`);
    assert.equal(r.items.length, 2, 'only the two mechanics within 10 km (the far one is excluded)');
    assert.ok(r.items[0].distanceKm <= r.items[1].distanceKm, 'sorted by distance');
    const g = r.items.find((x) => x.name === 'Patil Garage');
    assert.equal(g.phone, '+91 98765 43210', 'first phone only');
    assert.equal(g.openingHours, 'Mo-Sa 09:00-18:00');
    for (const m of r.items) {
      assert.equal(m.source, 'OSM');
      assert.equal(m.ratingAvg, null);
      assert.equal(m.ratingCount, 0);
      assert.equal(m.isAvailable, null, 'availability is unknown, not invented');
      assert.equal(m.verificationStatus, 'UNVERIFIED');
      assert.equal(m.isSample, false);
      assert.deepEqual(m.skills, []);
    }
    assert.match(r.items.find((x) => x.name !== 'Patil Garage').name, /not mapped/);
    mechId = g.id;
    assert.equal((await call('GET', `/mechanics/${mechId}`)).name, 'Patil Garage');
    const big = await call('GET', `/mechanics/nearby?lat=${LAT}&lng=${LNG}&radiusKm=200`);
    assert.equal(big.radiusKm, 50, 'radius capped at 50 km');
    assert.equal(big.items.length, 2, 'a garage about 111 km away is still excluded');
  });
  await step('location is required for discovery', async () => {
    await fails(() => call('GET', '/mechanics/nearby'), 'VALIDATION_ERROR');
  });
  await step('tyre shops and food come from the same real source; unnamed food is skipped', async () => {
    const s = await call('GET', `/tyre-shops/nearby?lat=${LAT}&lng=${LNG}`);
    assert.equal(s.items.length, 1);
    assert.deepEqual(s.items[0].brands, ['MRF']);
    assert.equal(s.items[0].listsRequestedSize, null);
    assert.deepEqual(s.items[0].tyreSizes, []);
    assert.equal((await call('GET', `/tyre-shops/${s.items[0].id}`)).type, 'TYRE_SHOP');
    const f = await call('GET', `/food/nearby?lat=${LAT}&lng=${LNG}`);
    assert.deepEqual(f.items.map((x) => x.name).sort(), ['Highway Dhaba', 'Misal Centre']);
    assert.ok(f.items.every((x) => x.verificationStatus === 'UNVERIFIED' && x.truckParking === false));
    const dhaba = await call('GET', `/food/nearby?lat=${LAT}&lng=${LNG}&category=DHABA`);
    assert.deepEqual(dhaba.items.map((x) => x.name), ['Highway Dhaba'], 'only the place named dhaba');
    const byName = await call('GET', `/food/nearby?lat=${LAT}&lng=${LNG}&q=misal`);
    assert.deepEqual(byName.items.map((x) => x.name), ['Misal Centre']);
    assert.equal((await call('GET', `/food/${dhaba.items[0].id}`)).name, 'Highway Dhaba');
  });
  await step('connected: food comes from the server only, and every place on screen still opens after many searches', async () => {
    const asked = [];
    const batch = (n) => Array.from({ length: 200 }, (_x, i) => ({ id: `sm-food-${n * 200 + i}`, name: `Food ${n}-${i}`, cuisines: [], location: { lat: LAT, lng: LNG } }));
    let n = 0;
    setFoodSource(async (q) => { asked.push(q); return { items: batch(n), truncated: true }; });
    try {
      for (n of [0, 1, 0]) await call('GET', `/food/nearby?lat=${LAT}&lng=${LNG}&radiusKm=20&category=DHABA&q=sai`);
      assert.deepEqual(asked[0], { center: { lat: LAT, lng: LNG }, radiusKm: 20, category: 'DHABA', query: 'sai' });
      for (const i of [0, 199]) assert.equal((await call('GET', `/food/sm-food-${i}`)).name, `Food 0-${i}`);
    } finally { setFoodSource(null); }
  });
  await step('network failure gives a clear error, not an empty list', async () => {
    const real = global.fetch;
    global.fetch = async () => { throw new TypeError('Network request failed'); };
    const e = await fails(() => call('GET', `/mechanics/nearby?lat=${LAT + 5}&lng=${LNG}`), 'PLACES_UNREACHABLE');
    assert.equal(e.isNetworkError, true);
    assert.match(e.message, /OpenStreetMap/);
    assert.ok(!/https?:\/\//.test(e.message), 'no technical URL in the message');
    global.fetch = real;
  });
  await step('route suggestions use real places near the path', async () => {
    const r = await call('POST', '/route/suggestions', { points: [{ lat: LAT, lng: LNG }, { lat: LAT + 0.05, lng: LNG }], corridorKm: 10 });
    assert.ok(r.routeKm >= 5);
    assert.ok(r.mechanics.length >= 1 && r.tyreShops.length >= 1);
    assert.ok(r.mechanics.every((m) => typeof m.offRouteKm === 'number'));
  });

  console.log('\nRequests are NOT faked');
  await step('SOS / tyre / mechanic requests cannot be delivered and say so', async () => {
    for (const [p, b] of [
      ['/requests/breakdown', { clientRequestId: cid(), truckId, category: 'ENGINE', location: loc }],
      ['/requests/tyre', { clientRequestId: cid(), truckId, tyreSize: '295/80R22.5', needsFitting: true, location: loc }],
      ['/mechanic-requests', { mechanicId: mechId, clientRequestId: cid(), category: 'ENGINE', location: loc }],
    ]) {
      const e = await fails(() => call('POST', p, b), 'NO_SERVICE');
      assert.equal(e.isNetworkError, true, 'flagged so the app saves it as NOT SENT');
      assert.match(e.message, /NOT been sent/);
    }
  });
  await step('nothing real has happened, so history, active requests, payments and notifications are empty', async () => {
    assert.deepEqual(await call('GET', '/requests/active'), { active: [], awaitingAction: [] });
    assert.deepEqual(await call('GET', '/services/history?bucket=all'), []);
    assert.deepEqual(await call('GET', '/payments/history'), []);
    assert.deepEqual(await call('GET', '/notifications'), { unread: 0, items: [] });
    assert.deepEqual(await call('GET', `/safety/zones?lat=${LAT}&lng=${LNG}`), []);
    await fails(() => call('GET', '/requests/anything'), 'NOT_FOUND');
  });
  await step('reports are saved on the phone and validated', async () => {
    await fails(() => call('POST', '/reports', { category: 'OTHER', description: 'short' }), 'VALIDATION_ERROR');
    assert.equal((await call('POST', '/reports', { category: 'OTHER', description: 'A real problem description' })).status, 'SAVED_ON_PHONE');
  });
  await step('data is private per account', async () => {
    await call('POST', '/auth/logout');
    await call('POST', '/auth/register', { fullName: 'Second Driver', phone: '9333333333', address: '2 Road', state: 'Goa', city: 'Panaji' });
    await call('POST', '/auth/verify-otp', { phone: '9333333333', otp: DUMMY_OTP, purpose: 'REGISTER' });
    assert.deepEqual(await call('GET', '/trucks'), []);
  });
  await step('assistant matches whole words, not parts of words', async () => {
    const { detectIntent } = require('../../src/driver/services/assistant.ts');
    assert.equal(detectIntent('what is the weather'), 'UNKNOWN');
    assert.equal(detectIntent('where can I eat'), 'FOOD');
    assert.equal(detectIntent('I am hungry, any dhaba?'), 'FOOD');
    assert.equal(detectIntent('my tyres are bad'), 'TYRE');
    assert.equal(detectIntent('how do I raise an sos'), 'HOW_SOS');
    assert.equal(detectIntent('this is a repair shop'), 'MECHANIC');
    assert.equal(detectIntent('टायर फट गया'), 'TYRE');
    assert.equal(detectIntent('माझा ट्रक बिघडला'), 'SOS');
    assert.equal(detectIntent('hello'), 'GREETING');
  });
  await step('places were fetched once per distinct search (cached)', async () => {
    assert.ok(fetchCalls > 0 && fetchCalls < 20, `fetch calls: ${fetchCalls}`);
  });

  // Driver logs (fuel log, journey, FASTag, toll) – written in TypeScript in scripts/logs-selftest.ts
  await require('./logs-selftest.ts').run(assert, (name, fn) => step(name, async () => { await fn(); }));

  // External services (truck routing, Google Places, live sharing) – scripts/services-selftest.ts
  await require('./services-selftest.ts').run(assert, (name, fn) => step(name, async () => { await fn(); }));

  // Upcoming toll plaza tracking – scripts/tolls-selftest.ts
  await require('./tolls-selftest.ts').run(assert, (name, fn) => step(name, async () => { await fn(); }));

  // Place-name lookup (OpenStreetMap Nominatim) – scripts/driver/place-selftest.ts
  await require('./place-selftest.ts').run(assert, (name, fn) => step(name, async () => { await fn(); }));

  // Emergency rules (30-minute re-send rule, GPS freshness, SMS fallback recipient) – scripts/driver/emergency-selftest.ts
  await require('./emergency-selftest.ts').run(assert, (name, fn) => step(name, async () => { await fn(); }));

  console.log(`\n${process.exitCode ? 'Some checks FAILED' : `All ${passed} local checks passed`}.`);
})();
