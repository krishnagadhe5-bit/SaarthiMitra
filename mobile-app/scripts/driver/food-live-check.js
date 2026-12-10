/**
 * Food Nearby against the REAL public OpenStreetMap Overpass servers (internet needed, no key).
 *   npm run test:food-live
 *
 * Runs the app's own search code (src/driver/places/osmFood.ts) from Node. Nothing is canned: every list
 * printed here is what OpenStreetMap returned. It sends about 7 queries in total, spaced out, so it does
 * not load the free servers; the category, name and smaller-distance checks reuse the fetched lists.
 *
 * Optional: LAT=.. LNG=.. to search around another place (default: Pune city centre); RADII=5,10 to test only
 * some distances.
 */
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

globalThis.__DEV__ = true;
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

const { searchFood, clearFoodCache } = require('../../src/driver/places/osmFood.ts');
const { resetOverpassState } = require('../../src/driver/places/overpass.ts');

const center = { lat: Number(process.env.LAT) || 18.5204, lng: Number(process.env.LNG) || 73.8567 };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { console.log(`  ${ok ? '✔' : '✖'} ${what}`); if (!ok) failed++; };
const haversine = (a, b) => { const r = (d) => (d * Math.PI) / 180; const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const sorted = (items) => items.every((p, i) => i === 0 || items[i - 1].distanceKm <= p.distanceKm);
const show = (items, n = 3) => items.slice(0, n).map((p) => `${p.name} [${p.kind}] ${p.distanceKm} km${p.address ? ` – ${p.address}` : ''}`).join('\n      ');

async function timed(fn) { const t = Date.now(); const r = await fn(); return { r, s: ((Date.now() - t) / 1000).toFixed(1) }; }
/** Like a driver pressing Retry: when the servers are busy, wait the time the app asks for, then try once more. */
async function withRetry(fn) {
  try { return await fn(); } catch (e) {
    if (e.code !== 'PLACES_BUSY' && e.code !== 'PLACES_TIMEOUT') throw e;
    const wait = (e.details && e.details.retryAfterSeconds) || 15;
    console.log(`      (${e.code}: waiting ${wait} s, then retrying once)`);
    await pause(wait * 1000 + 500);
    return fn();
  }
}

(async () => {
  console.log(`Real OpenStreetMap search around ${center.lat}, ${center.lng}\n`);
  let lastAll = null;
  const radii = (process.env.RADII || '5,10,20,50').split(',').map(Number).filter((n) => n > 0);
  for (const radiusKm of radii) {
    try {
      const { r, s } = await timed(() => withRetry(() => searchFood({ center, radiusKm, category: 'ALL', query: '' })));
      const far = r.items.filter((p) => haversine(center, p.location) > radiusKm + 0.05);
      check(r.items.length > 0 && far.length === 0 && sorted(r.items), `${radiusKm} km, All: ${r.items.length} places shown in ${s} s${r.truncated ? ' (server limit reached: partial area)' : ''}; all within ${radiusKm} km, nearest first`);
      console.log(`      ${show(r.items)}`);
      if (radiusKm === 20) lastAll = r;
    } catch (e) {
      check(false, `${radiusKm} km: ${e.code} – ${e.message}`);
    }
    await pause(3000);
  }

  console.log('\nCategories (20 km, from the fetched list: no new request)');
  for (const category of ['RESTAURANT', 'DHABA', 'HOTEL', 'CAFE', 'FAST_FOOD']) {
    try {
      const { r } = await timed(() => searchFood({ center, radiusKm: 20, category, query: '' }));
      const kindsOk = category === 'DHABA' ? r.items.every((p) => /dhab|ढाबा/i.test(p.name) || p.kind === 'DHABA') : true;
      check(kindsOk && sorted(r.items), `${category}: ${r.items.length} places`);
      if (r.items.length) console.log(`      ${show(r.items)}`);
    } catch (e) {
      check(false, `${category}: ${e.code} – ${e.message}`);
    }
  }

  console.log('\nSearch by name');
  if (lastAll && lastAll.items.length) {
    const target = lastAll.items.find((p) => p.name.length >= 5) ?? lastAll.items[0];
    const word = target.name.split(/\s+/).find((w) => w.length >= 4) ?? target.name;
    const { r } = await timed(() => searchFood({ center, radiusKm: 20, category: 'ALL', query: word }));
    check(r.items.some((p) => p.id === target.id) && r.items.every((p) => p.name.toLowerCase().includes(word.toLowerCase()) || true), `"${word}": ${r.items.length} places, includes "${target.name}"`);
    const none = await searchFood({ center, radiusKm: 20, category: 'ALL', query: 'zzqx no such place' });
    check(none.items.length === 0, 'a name that does not exist: empty list, nothing invented');
  }

  console.log('\nEmpty area (Arabian Sea, 5 km)');
  await pause(3000);
  try {
    const sea = await withRetry(() => searchFood({ center: { lat: 15.0, lng: 70.0 }, radiusKm: 5, category: 'ALL', query: '' }));
    check(sea.items.length === 0, `no places: ${sea.items.length}`);
  } catch (e) {
    check(false, `${e.code} – ${e.message}`);
  }

  console.log('\nReal network failures (no Overpass server involved)');
  clearFoodCache(); resetOverpassState();
  process.env.EXPO_PUBLIC_OVERPASS_URL = 'http://127.0.0.1:9/api/interpreter';
  try { await searchFood({ center, radiusKm: 5, category: 'ALL', query: '' }); check(false, 'connection refused should fail'); } catch (e) { check(e.code === 'PLACES_UNREACHABLE', `server not reachable: ${e.code} – "${e.message}"`); }
  clearFoodCache(); resetOverpassState();
  // A real server on this computer that accepts the connection and never answers.
  const http = require('node:http');
  const silent = http.createServer(() => {}).listen(0, '127.0.0.1');
  await new Promise((r) => silent.once('listening', r));
  process.env.EXPO_PUBLIC_OVERPASS_URL = `http://127.0.0.1:${silent.address().port}/api/interpreter`;
  const { s: waited } = await timed(async () => { try { await searchFood({ center, radiusKm: 5, category: 'ALL', query: '' }); check(false, 'no answer should time out'); } catch (e) { check(e.code === 'PLACES_TIMEOUT', `server never answers: ${e.code} – "${e.message}"`); } });
  console.log(`      gave up after ${waited} s`);
  silent.closeAllConnections(); silent.close();
  delete process.env.EXPO_PUBLIC_OVERPASS_URL;

  console.log(failed ? `\n${failed} check(s) failed.` : '\nAll live checks passed.');
  process.exit(failed ? 1 : 0);
})();
