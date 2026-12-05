import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {parseLinearNetlist, assembleParsedLinearNetlist} from '../assets/js/circuits/linear-netlist.js';
import {getDescriptor, netlistLines, validateParams, defaultParams, buildNetlist, analogDomain} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText, applyNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

const SINE = (extra = '') => `t\nV1 p 0 SIN(0 1 1k)\nR0 p a 1\nL1 a 0 1\nL2 s 0 4\nK1 L1 L2 0.9999\nR2 s 0 1k\n${extra}.end\n`;

test('engine: K couples two inductors (M = k sqrt(L1 L2)): a 1:2 transformer doubles the voltage in transient and AC', () => {
  const tr = runCircuitAnalysis({kind: 'tran', netlist: SINE('.tran 10u 5m\n')}).result;
  assert.ok(tr.converged !== false);
  const peak = (v) => Math.max(...v.slice(Math.floor(v.length / 2)));
  assert.ok(Math.abs(peak(tr.nodeVoltages.s) / peak(tr.nodeVoltages.a) - 2) < 0.05, `ratio ${peak(tr.nodeVoltages.s) / peak(tr.nodeVoltages.a)}`);
  const ac = runCircuitAnalysis({kind: 'ac', netlist: 't\nV1 p 0 DC 0 AC 1\nR0 p a 1\nL1 a 0 1\nL2 s 0 4\nK1 L1 L2 0.9999\nR2 s 0 1k\n.ac dec 5 100 10k\n.end\n'}).result;
  const i = ac.frequencies.findIndex((f) => f >= 1000);
  const vs = ac.magnitude.s[i], va = ac.magnitude.a[i];
  assert.ok(Math.abs(vs / va - 2) < 0.05);
  // the stamp: off-diagonal C entries -M between the two branch rows
  const sys = assembleParsedLinearNetlist(parseLinearNetlist(SINE().replace('SIN(0 1 1k)', 'DC 1')));
  assert.ok(sys.C.values.some((v) => Math.abs(v + 2 * 0.9999) < 1e-9));
});
test('engine: K validation', () => {
  const bad = (k) => { try { parseLinearNetlist(`t\nV1 a 0 1\nL1 a b 1\nL2 b 0 1\n${k}\n.end\n`); return null; } catch (e) { return e.code; } };
  assert.equal(bad('K1 L1 L2 1.2'), 'PARSE_ERROR'); assert.equal(bad('K1 L1 L1 0.5'), 'PARSE_ERROR'); assert.equal(bad('K1 L1 L9 0.5'), 'PARSE_ERROR');
  assert.equal(bad('K1 L1 L2'), 'NETLIST_UNSUPPORTED'); assert.equal(bad('K1 L1 L2 0.5'), null);
});
test('descriptor: four pins, windings l1/l2 and k', () => {
  const d = getDescriptor('transformer');
  assert.deepEqual(d.ports.map((p) => p.id), ['p1', 'p2', 's1', 's2']);
  assert.deepEqual(defaultParams('transformer'), {l1: 1e-2, l2: 1e-2, k: 0.99});
  assert.deepEqual(netlistLines('transformer', 'K1', ['a', 'b', 'c', 'd'], {l1: 1e-2, l2: 4e-2, k: 0.9}), ['K1 L1_K1 L2_K1 900m', 'L1_K1 a b 10m', 'L2_K1 c d 40m']);
  assert.equal(validateParams('transformer', {k: '1'}).ok, false);
});
test('editor text: the two inductors of a K become the transformer symbol; round trip through the document keeps it', () => {
  const r = parseNetlistText(SINE());
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const t = r.state.components.find((c) => c.type === 'transformer');
  assert.deepEqual(t.params, {l1: 1, l2: 4, k: 0.9999}); assert.equal(t.id, 'K1');
  assert.deepEqual(r.state.components.filter((c) => c.type === 'inductor'), []);
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  assert.ok(applyNetlistText(cs, SINE()).ok);
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^K1 L1_K1 L2_K1 0\.9999$/m);
  const again = parseNetlistText(text);
  assert.ok(again.ok, JSON.stringify(again.diagnostics));
  assert.deepEqual(again.state.components.find((c) => c.type === 'transformer').params, {l1: 1, l2: 4, k: 0.9999});
  const tran = runCircuitAnalysis({kind: 'tran', netlist: buildNetlist(doc).text.replace(/\n\.end\s*$/i, '\n.tran 10u 5m\n.end\n')}).result;
  assert.ok(Math.max(...tran.nodeVoltages[Object.keys(tran.nodeVoltages).at(-1)]) > 0.5);
});
test('editor text: couplings that cannot be drawn are reported', () => {
  const codes = (text) => parseNetlistText(text).diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
  assert.ok(codes('t\nV1 a 0 1\nL1 a b 1\nL2 b 0 1\nL3 b 0 1\nK1 L1 L2 0.5\nK2 L1 L3 0.5\n.end\n').includes('unsupported-coupling'));
  assert.ok(codes('t\nV1 a 0 1\nL1 a b 1\nL2 b 0 1 IC=1\nK1 L1 L2 0.5\n.end\n').includes('unsupported-coupling'));
  assert.ok(codes('t\nV1 a 0 1\nR1 a b 1\nK1 R1 R1 0.5\n.end\n').includes('unsupported-coupling'));
});
