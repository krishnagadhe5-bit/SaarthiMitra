/**
 * Checks the counter used for "Damaged tyres" and "Tyres required":  npm run test:counter
 * Each tap must change the value by exactly 1 and never go below the minimum.
 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');

const src = fs.readFileSync(require('node:path').join(__dirname, '..', '..', 'src', 'driver', 'utils', 'counter.ts'), 'utf8');
const m = { exports: {} };
new Function('module', 'exports', ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(m, m.exports);
const { stepValue } = m.exports;

let n = 0;
const check = (name, fn) => {
  try {
    fn();
    n++;
    console.log('  ✔', name);
  } catch (e) {
    console.log('  ✖', name, '\n   ', e.message);
    process.exitCode = 1;
  }
};

check('starts at 1; + gives 2, + gives 3, − gives 2 (exactly one per tap)', () => {
  let v = 1;
  v = stepValue(v, 1);
  assert.equal(v, 2);
  v = stepValue(v, 1);
  assert.equal(v, 3);
  v = stepValue(v, -1);
  assert.equal(v, 2);
});
check('never goes below 1', () => {
  assert.equal(stepValue(1, -1), 1);
  assert.equal(stepValue(1, -1, 1, 20), 1);
});
check('stops at the maximum', () => {
  assert.equal(stepValue(20, 1, 1, 20), 20);
  assert.equal(stepValue(19, 1, 1, 20), 20);
});
check('ten taps up then ten down return to the start, one step each time', () => {
  let v = 1;
  for (let i = 0; i < 10; i++) {
    const next = stepValue(v, 1, 1, 20);
    assert.equal(next - v, 1);
    v = next;
  }
  for (let i = 0; i < 10; i++) {
    const next = stepValue(v, -1, 1, 20);
    assert.equal(v - next, 1);
    v = next;
  }
  assert.equal(v, 1);
});
check('two counters are independent (changing one never moves the other)', () => {
  const state = { damaged: 1, required: 1 };
  state.damaged = stepValue(state.damaged, 1);
  assert.deepEqual(state, { damaged: 2, required: 1 });
  state.required = stepValue(state.required, 1);
  state.required = stepValue(state.required, 1);
  assert.deepEqual(state, { damaged: 2, required: 3 });
});
check('bad input falls back to the minimum', () => {
  assert.equal(stepValue(NaN, 1), 2);
  assert.equal(stepValue(undefined, 1), 2);
});

console.log(`\n${process.exitCode ? 'Some checks FAILED' : `All ${n} counter checks passed`}.`);
