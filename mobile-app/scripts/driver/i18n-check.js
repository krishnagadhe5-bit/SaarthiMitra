/**
 * Checks the translation tables:  npm run test:i18n
 *  - Hindi and Marathi have the same phrases (nothing translated in one language only);
 *  - the Profile labels required by the product spec are translated exactly as specified;
 *  - templates ({} placeholders) fill in correctly;
 *  - no translated text still contains placeholders or is empty.
 */
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const assert = require('node:assert/strict');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => {
  const out = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } });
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

const { tx } = require('../../src/driver/i18n/phrases.ts');
const { translate } = require('../../src/driver/i18n/index.ts');
const { HI } = require('../../src/driver/i18n/phrases.hi.ts');
const { MR } = require('../../src/driver/i18n/phrases.mr.ts');
const { HI_EXTRA } = require('../../src/driver/i18n/phrases.extra.hi.ts');
const { MR_EXTRA } = require('../../src/driver/i18n/phrases.extra.mr.ts');
const { HI_LOGS } = require('../../src/driver/i18n/phrases.logs.hi.ts');
const { MR_LOGS } = require('../../src/driver/i18n/phrases.logs.mr.ts');
const { HI_SERVICES } = require('../../src/driver/i18n/phrases.services.hi.ts');
const { MR_SERVICES } = require('../../src/driver/i18n/phrases.services.mr.ts');
const { HI_TOLLS } = require('../../src/driver/i18n/phrases.tolls.hi.ts');
const { MR_TOLLS } = require('../../src/driver/i18n/phrases.tolls.mr.ts');
const { HI_UI } = require('../../src/driver/i18n/phrases.ui.hi.ts');
const { MR_UI } = require('../../src/driver/i18n/phrases.ui.mr.ts');

let ok = 0;
const check = (name, fn) => {
  try {
    fn();
    ok++;
    console.log('  ✔', name);
  } catch (e) {
    console.log('  ✖', name, '\n   ', e.message);
    process.exitCode = 1;
  }
};

const hi = { ...HI, ...HI_EXTRA, ...HI_LOGS, ...HI_SERVICES, ...HI_TOLLS, ...HI_UI };
const mr = { ...MR, ...MR_EXTRA, ...MR_LOGS, ...MR_SERVICES, ...MR_TOLLS, ...MR_UI };

check('Hindi and Marathi cover the same phrases', () => {
  const onlyHi = Object.keys(hi).filter((k) => !(k in mr));
  const onlyMr = Object.keys(mr).filter((k) => !(k in hi));
  assert.deepEqual(onlyHi, [], `only in Hindi: ${onlyHi.join(' | ')}`);
  assert.deepEqual(onlyMr, [], `only in Marathi: ${onlyMr.join(' | ')}`);
});

check('placeholders match between English key and each translation', () => {
  for (const [lang, table] of [['hi', hi], ['mr', mr]]) {
    for (const [k, v] of Object.entries(table)) {
      assert.ok(v && v.trim(), `${lang}: empty translation for "${k}"`);
      const n = (k.match(/\{\}/g) || []).length;
      const used = new Set((v.match(/\{(\d)?\}/g) || []).map((x) => x));
      if (n) assert.ok(used.size >= 1 || n === 0, `${lang}: "${k}" lost its placeholders`);
      if (!n) assert.ok(!/\{\d?\}/.test(v), `${lang}: "${k}" gained placeholders`);
    }
  }
});

// The Profile table from the product specification (English | Hindi | Marathi)
const SPEC = [
  ['Profile', 'प्रोफ़ाइल', 'प्रोफाइल', 'profile'],
  ['My Services', 'मेरी सेवाएं', 'माझ्या सेवा', 'myServices'],
  ['Service History', 'सेवा इतिहास', 'सेवा इतिहास'],
  ['Payment History', 'भुगतान इतिहास', 'पेमेंट इतिहास'],
  ['Safety & Rest Reminders', 'सुरक्षा और आराम रिमाइंडर', 'सुरक्षितता आणि विश्रांती सूचना'],
  ['Assistant', 'सहायक', 'सहाय्यक', 'assistant'],
  ['Settings', 'सेटिंग्स', 'सेटिंग्ज'],
  ['Language', 'भाषा', 'भाषा', 'language'],
  ['Notifications', 'सूचनाएं', 'सूचना', 'notifications'],
  ['Location', 'स्थान', 'स्थान'],
  ['Help', 'मदद', 'मदत'],
  ['Privacy Policy', 'गोपनीयता नीति', 'गोपनीयता धोरण'],
  ['Terms and Conditions', 'नियम और शर्तें', 'नियम आणि अटी'],
  ['Report a Problem', 'समस्या की रिपोर्ट करें', 'समस्येची तक्रार करा'],
  ['Log out', 'लॉग आउट', 'लॉग आउट', 'logout'],
];
check('Profile labels are translated exactly as specified', () => {
  for (const [en, h, m, key] of SPEC) {
    if (key) {
      assert.equal(translate('hi', key), h, `hi key ${key}`);
      assert.equal(translate('mr', key), m, `mr key ${key}`);
    } else {
      assert.equal(tx('hi', en), h, `hi: ${en}`);
      assert.equal(tx('mr', en), m, `mr: ${en}`);
    }
  }
});

check('templates fill in values and can reorder them', () => {
  assert.equal(tx('hi', '12 mechanics within 10 km · nearest first'), '10 किमी के अंदर 12 मैकेनिक · सबसे पास वाले पहले');
  assert.equal(tx('mr', '3 tyre shops within 5 km · nearest first'), '5 किमीत 3 टायर दुकाने · सर्वात जवळची आधी');
  assert.equal(tx('hi', 'You started a driving timer 2h 15m ago. Stop safely and rest.'), 'आपने 2 घंटे 15 मिनट पहले ड्राइविंग टाइमर शुरू किया था। सुरक्षित रुकें और आराम करें।');
  assert.equal(tx('mr', '5 min ago'), '5 मिनिटांपूर्वी');
  assert.equal(tx('hi', '2.3 km away'), '2.3 किमी दूर');
  assert.equal(tx('hi', 'Pending (2)'), 'लंबित (2)');
  assert.equal(tx('mr', 'Call 112 (national emergency number) first.'), 'आधी 112 (राष्ट्रीय आपत्कालीन क्रमांक) वर कॉल करा.');
  assert.equal(tx('hi', 'Call Ramesh'), 'Ramesh को कॉल करें'.replace('कॉल करें', 'कॉल करें'));
});

check('English text is returned unchanged; unknown phrases fall back to English', () => {
  assert.equal(tx('en', 'Save'), 'Save');
  assert.equal(tx('hi', 'Some phrase nobody translated'), 'Some phrase nobody translated');
  assert.equal(tx('mr', '  Save  '), '  जतन करा  ', 'surrounding spaces are kept');
});

check('login screen text is fully translated in both languages', () => {
  for (const p of ['Log in', 'Welcome back! Enter your mobile number to continue.', 'Mobile Number', 'Enter 10-digit mobile number', 'New to SaarthiMitra?', 'Register as a new driver', 'Enter a valid 10-digit mobile number', 'SMS OTP is not connected yet. A dummy OTP will be used, so this is not real verification.']) {
    assert.notEqual(tx('hi', p), p, `hi missing: ${p}`);
    assert.notEqual(tx('mr', p), p, `mr missing: ${p}`);
  }
  for (const key of ['tagline', 'continue', 'emergencySos', 'tyreBurst', 'findMechanic', 'foodNearby', 'emergencySosDesc', 'tyreBurstDesc', 'findMechanicDesc', 'foodNearbyDesc']) {
    assert.notEqual(translate('hi', key), translate('en', key), `hi key ${key}`);
    assert.notEqual(translate('mr', key), translate('en', key), `mr key ${key}`);
  }
});

console.log(`\n${process.exitCode ? 'Some checks FAILED' : `All ${ok} i18n checks passed`}.`);
