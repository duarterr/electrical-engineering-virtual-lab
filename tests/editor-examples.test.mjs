import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EXAMPLES} from '../experiments/circuit-editor/examples.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const locales = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
test('every example parses without errors, has names in the three languages and its analysis runs', () => {
  assert.ok(EXAMPLES.length >= 6); assert.equal(new Set(EXAMPLES.map((e) => e.id)).size, EXAMPLES.length);
  for (const ex of EXAMPLES) {
    const r = parseNetlistText(ex.text);
    assert.ok(r.ok, `${ex.id}: ${JSON.stringify(r.diagnostics)}`);
    for (const lang of ['pt-BR', 'en', 'es']) assert.ok(locales[lang]?.['ex.' + ex.id], `${ex.id} name in ${lang}`);
    const run = runCircuitAnalysis({kind: ex.analysis, netlist: ex.text});
    assert.ok(run.result, `${ex.id} runs`);
  }
});
test('example values match the hand calculation', () => {
  const op = (id) => runCircuitAnalysis({kind: 'op', netlist: EXAMPLES.find((e) => e.id === id).text}).result;
  const m = op('divider-meters');
  assert.ok(Math.abs(m.branchCurrents.VAM1 - 4e-3) < 1e-9 && Math.abs(m.nodeVoltages.n002 - 4) < 1e-6);
  assert.ok(Math.abs(op('opamp-inverting').nodeVoltages.n003 + 10) < 1e-3);
  const q = op('bjt-bias').nodeVoltages, ib = (12 - q.n002) / 470e3, ic = (12 - q.n003) / 2.2e3;
  assert.ok(Math.abs(ic / ib - 100) < 0.5);
  const d = op('dependent').nodeVoltages;
  assert.ok(Math.abs(d.n003 - 10) < 1e-9 && Math.abs(d.n004 - 6) < 1e-9);
});
