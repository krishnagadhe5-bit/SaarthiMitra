/**
 * Self-test: an SOS is never lost. Runs in plain Node as part of `npm run test:local`, against a pretend server.
 * It runs the app's real sending, saving and login code in connected mode.
 */
process.env.EXPO_PUBLIC_LOCAL_MODE = 'false';
process.env.EXPO_PUBLIC_API_URL = 'http://server.test/api/v1';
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
  if (request === 'expo-constants') return { __esModule: true, default: { expoConfig: null } };
  if (request === 'expo-sms') return { isAvailableAsync: async () => true, sendSMSAsync: async () => ({ result: 'sent' }) };
  if (request === '../components/T') return { Alert: { alert() {} } };
  if (request === './upload') return { appendImage() {} };
  if (request === './location') return { getCurrentLocation: async () => ({ payload: null }), mapsLink: () => '' };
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


const { setSessionExpiredHandler } = require('../../src/driver/api/client.ts');
const { KEYS, claimUnsentSos, clearUserData, setJson, tokenStore } = require('../../src/driver/services/storage.ts');
const { hasRetryable, listPending, removePending, retryPending, submitEmergency } = require('../../src/driver/services/emergency.ts');
const { whyNotSent } = require('../../src/driver/services/emergencyRules.ts');

const reply = (status, body = {}) => ({ status, ok: status < 300, json: async () => body });
const offline = () => { throw new TypeError('Network request failed'); };
const refuse = (status, code) => reply(status, { error: { message: code, code } });
let server; // { sos, refresh }: what the pretend server answers
let sosCalls = 0;
global.fetch = async (url) => {
  if (String(url).endsWith('/auth/refresh')) return server.refresh();
  sosCalls += 1;
  return server.sos();
};
let loggedOut = 0;
// The same steps as AuthContext when the login has expired.
setSessionExpiredHandler(() => { loggedOut += 1; clearing = tokenStore.clear().then(() => clearUserData({ keepUnsentSos: true })); });
let clearing = Promise.resolve();
const input = (id) => ({ clientRequestId: id, truckId: null, category: 'ENGINE', description: null, location: { lat: 16.7, lng: 74.2, source: 'GPS' } });
const send = (id) => submitEmergency('BREAKDOWN', input(id), []);
const login = async (driver) => { await tokenStore.set({ accessToken: 'a', refreshToken: 'r' }); await setJson(KEYS.profileCache, { id: driver }); };
const fresh = async () => { memory.clear(); loggedOut = 0; sosCalls = 0; await login('driver-1'); };
const saved = async () => (await listPending()).map((p) => p.localId);
let n = 0;
const step = async (name, fn) => { await fresh(); await fn(); n += 1; console.log(`  \u2714 ${name}`); };

(async () => {
  console.log('An SOS is never lost');
  await step('no internet: saved, then sent once the network is back', async () => {
    server = { sos: offline };
    const out = await send('sos-1');
    assert.equal(whyNotSent(out.error), 'offline');
    assert.deepEqual(await saved(), ['sos-1']);
    server = { sos: () => reply(200, { id: 'SM-R-000001', publicId: 'SM-R-000001' }) };
    assert.equal((await retryPending()).length, 1);
    assert.deepEqual(await saved(), []);
  });
  await step('server error (500, 502, 503) or too busy (429): saved and retried, not just an error message', async () => {
    for (const status of [500, 502, 503, 429]) {
      server = { sos: () => refuse(status, 'SERVER_ERROR') };
      const out = await send(`sos-${status}`);
      assert.ok(out.pending, `${status} is saved`);
      assert.equal(whyNotSent(out.error), 'server');
    }
    assert.equal((await saved()).length, 4);
    assert.equal(hasRetryable(await listPending()), true);
  });
  await step('refused by the server (already an active SOS): shown to the driver, not saved', async () => {
    server = { sos: () => refuse(409, 'ACTIVE_REQUEST_EXISTS') };
    const out = await send('sos-1');
    assert.deepEqual([out.pending, out.error.code, await saved()], [undefined, 'ACTIVE_REQUEST_EXISTS', []]);
  });
  await step('the login expires and the network drops while renewing it: still logged in, SOS kept', async () => {
    server = { sos: () => refuse(401, 'SESSION_EXPIRED'), refresh: offline };
    await send('sos-1');
    await retryPending();
    assert.deepEqual([loggedOut, await saved(), !!(await tokenStore.get())], [0, ['sos-1'], true]);
    server.refresh = () => refuse(503, 'SERVER_ERROR');
    await retryPending();
    assert.deepEqual([loggedOut, await saved()], [0, ['sos-1']], 'a server error while renewing is no verdict either');
  });
  await step('the login is really rejected: logged out, but the SOS stays for the same driver', async () => {
    server = { sos: () => refuse(401, 'SESSION_EXPIRED'), refresh: () => refuse(401, 'SESSION_EXPIRED') };
    const out = await send('sos-1');
    await clearing;
    assert.equal(whyNotSent(out.error), 'login');
    assert.deepEqual([loggedOut, await saved(), await tokenStore.get()], [1, ['sos-1'], null]);
    await login('driver-1');
    await claimUnsentSos('driver-1');
    assert.deepEqual(await saved(), ['sos-1']);
  });
  await step('another driver logs in on that phone: the SOS is never sent in their name', async () => {
    server = { sos: () => refuse(401, 'SESSION_EXPIRED'), refresh: () => refuse(401, 'SESSION_EXPIRED') };
    await send('sos-1');
    await clearing;
    await login('driver-2');
    await claimUnsentSos('driver-2');
    assert.deepEqual(await saved(), []);
  });
  await step('logging out on purpose still clears everything', async () => {
    server = { sos: offline };
    await send('sos-1');
    await clearUserData();
    assert.deepEqual(await saved(), []);
  });
  await step('two retries at once send it once, and a discarded SOS does not come back', async () => {
    server = { sos: offline };
    await send('sos-1');
    sosCalls = 0;
    let answer;
    server = { sos: () => new Promise((r) => { answer = () => r(refuse(503, 'SERVER_ERROR')); }) };
    const both = [retryPending(), retryPending()];
    while (!answer) await new Promise((r) => setTimeout(r, 1));
    await removePending('sos-1');
    answer();
    await Promise.all(both);
    assert.deepEqual([sosCalls, await saved()], [1, []]);
  });
  console.log(`\nAll ${n} SOS checks passed.`);
})().catch((e) => { console.error(e); process.exit(1); });
