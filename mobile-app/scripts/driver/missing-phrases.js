/**
 * Lists English UI phrases that have no Hindi or Marathi translation yet.
 *   node scripts/missing-phrases.js
 * Uses the same heuristic extractor as scripts/extract-phrases.js and the TypeScript phrase tables.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ts = require('typescript');

const root = path.join(__dirname, '..', '..', 'src', 'driver');
const load = (file) => {
  const out = ts.transpileModule(fs.readFileSync(path.join(root, 'i18n', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const m = { exports: {} };
  new Function('module', 'exports', out.outputText)(m, m.exports);
  return Object.values(m.exports)[0];
};
const HI = { ...load('phrases.hi.ts'), ...load('phrases.extra.hi.ts'), ...load('phrases.logs.hi.ts'), ...load('phrases.services.hi.ts') };
const MR = { ...load('phrases.mr.ts'), ...load('phrases.extra.mr.ts'), ...load('phrases.logs.mr.ts'), ...load('phrases.services.mr.ts') };

const listing = execFileSync(process.execPath, [path.join(__dirname, 'extract-phrases.js')], { encoding: 'utf8' }).split('\n').slice(1);
const skip = (s) => !s || /^[A-Z_]{2,}$/.test(s) || /^\(|^\)|[()]\s*:|Promise|', '|^[a-z]+$|\bPOST\b|\bPUT\b|\bPATCH\b|\[api\]|DEMO|SIMULAT|TESTING|Demo |demo|Simulat|Admin review|Next shop|Fitting mechanic (accepts|rejects)|Shop confirms|Mechanic (accepts|rejects|shares|on the way \()|Start (fitting|repair)|Complete( repair)? \(|^MH12AB1234$/.test(s);
const missing = listing.filter((s) => !skip(s) && (!HI[s] || !MR[s]));
console.log(missing.length + ' phrases still untranslated');
console.log(missing.join('\n'));
