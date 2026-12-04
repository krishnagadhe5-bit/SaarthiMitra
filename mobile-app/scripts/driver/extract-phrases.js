/**
 * Lists the English UI strings found in the source so they can be added to the Hindi / Marathi phrase tables.
 *   node scripts/extract-phrases.js            -> prints strings that are NOT yet translated in both languages
 *   node scripts/extract-phrases.js --all      -> prints every string
 * (Heuristic: it reads JSX text and common string props, Alert.alert arguments and a few error setters.)
 */
const fs = require('fs');
const path = require('path');
process.chdir(path.join(__dirname, '..', '..', 'src', 'driver'));

const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) {
      if (!['local', 'i18n', 'api', 'demo'].includes(f)) walk(p);
    } else if (/\.tsx?$/.test(f)) files.push(p);
  }
})('.');

const found = new Map();
const add = (raw, file) => {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (s.length < 2 || !/[A-Za-z]/.test(s)) return;
  if (/[;=]|=>|\bconst\b|\bimport\b|\breturn\b|<|>|\$\{|^\w+\.\w+/.test(s) && !/\$\{/.test(raw)) return;
  if (/^[a-z][A-Za-z0-9]*$/.test(s)) return; // identifiers such as 'primary'
  if (/^[A-Z_]+$/.test(s) && s.length < 4) return;
  if (!found.has(s)) found.set(s, new Set());
  found.get(s).add(file);
};
// turn `${expr}` into {} so templated strings become pattern phrases
const patternize = (s) => s.replace(/\$\{[^}]*\}/g, '{}');

for (const f of files) {
  if (f.endsWith('T.tsx')) continue;
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/>([^<>{}\n][^<>{}]*)</g)) if (/[A-Za-z]/.test(m[1])) add(m[1], f);
  for (const m of src.matchAll(/\b(title|label|text|placeholder|description|hint|error|action|confirmText|caption|subtitle)=(?:"([^"]+)"|'([^']+)'|\{'([^']+)'\}|\{"([^"]+)"\}|\{`([^`]+)`\})/g)) {
    const v = m[2] || m[3] || m[4] || m[5] || (m[6] && patternize(m[6]));
    if (v) add(v, f);
  }
  for (const m of src.matchAll(/Alert\.alert\(\s*(?:'([^']+)'|`([^`]+)`)(?:\s*,\s*(?:'([^']+)'|`([^`]+)`))?/g)) {
    if (m[1] || m[2]) add(m[1] || patternize(m[2]), f);
    if (m[3] || m[4]) add(m[3] || patternize(m[4]), f);
  }
  for (const m of src.matchAll(/(?:e\.[a-zA-Z]+|setError)\s*(?:\(|=)\s*(?:'([^']{4,})'|`([^`]{4,})`)/g)) add(m[1] || patternize(m[2]), f);
  for (const m of src.matchAll(/(?:text|label|title): '([^']+)'/g)) add(m[1], f); // option arrays, alert buttons
  for (const m of src.matchAll(/\{ value: '[^']*', label: '([^']+)'/g)) add(m[1], f);
  for (const m of src.matchAll(/'((?:[A-Z][a-z]+)(?: [A-Za-z&'’,.()\-–/]+){1,14}[.!?]?)'/g)) add(m[1], f); // sentence-like literals
}
for (const m of fs.readFileSync('constants/options.ts', 'utf8').matchAll(/label: '([^']+)'/g)) add(m[1], 'options');
for (const m of fs.readFileSync('constants/options.ts', 'utf8').matchAll(/^\s{2}[A-Z_]+: '([^']+)',?$/gm)) add(m[1], 'options');
for (const m of fs.readFileSync('utils/format.ts', 'utf8').matchAll(/(?:^|\s)[A-Z_]+: '([^']+)'/gm)) add(m[1], 'format');
for (const m of fs.readFileSync('utils/format.ts', 'utf8').matchAll(/['"]([A-Z][A-Za-z ]+ ?[A-Za-z ]*)['"]/g)) add(m[1], 'format');


const list = [...found.keys()].sort();
console.log(list.length + ' phrases');
console.log(list.join(String.fromCharCode(10)));
