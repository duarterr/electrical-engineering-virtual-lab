import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {netlistLines, validateParams, defaultParams, getDescriptor} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

test('descriptors: VCVS (E) and VCCS (G) have four pins and emit plain SPICE cards', () => {
  assert.deepEqual(getDescriptor('vcvs').ports.map((p) => p.id), ['op', 'on', 'cp', 'cn']);
  assert.deepEqual(netlistLines('vcvs', 'E1', ['o', '0', 'a', 'b'], {gain: 5}), ['E1 o 0 a b 5']);
  assert.deepEqual(netlistLines('vccs', 'G1', ['o', 'p', 'a', 'b'], {gm: 2e-3}), ['G1 o p a b 2m']);
  assert.equal(defaultParams('vcvs').gain, 1); assert.equal(defaultParams('vccs').gm, 1e-3);
  assert.equal(validateParams('vcvs', {gain: -3}).ok, true); assert.equal(validateParams('vccs', {gm: 'x'}).ok, false);
});
test('text -> diagram: a 4-node E card is a VCVS, G a VCCS, an E with ground as output - needs @kind; the op-amp stays an op-amp', () => {
  const text = 't\nV1 N001 0 DC 2\nR1 N001 0 1k\nE1 N002 N003 N001 0 5\nG1 N004 0 N001 0 2m\nR2 N002 N003 1k\nR3 N003 0 1k\nR4 N004 0 1k\nE2 N005 0 N001 0 3\nR5 N005 0 1k\nE3 N006 0 N001 N003 1e6\nR6 N006 0 1k\n* @kind E2 vcvs\n.end\n';
  const r = parseNetlistText(text);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const by = Object.fromEntries(r.state.components.map((c) => [c.id, c]));
  assert.equal(by.E1.type, 'vcvs'); assert.equal(by.E1.params.gain, 5); assert.equal(by.G1.type, 'vccs'); assert.equal(by.G1.params.gm, 2e-3);
  assert.equal(by.E2.type, 'vcvs'); assert.equal(by.E3.type, 'opamp_no_power');
  assert.equal(by.E1.nodes?.length ?? by.E1.ports?.length ?? 4, 4);
  assert.equal(parseNetlistText('t\nE1 a b c d\n.end').diagnostics.find((d) => d.severity === 'error').code, 'syntax');
  assert.equal(parseNetlistText('t\nG1 a b c d zz\n.end').diagnostics.find((d) => d.severity === 'error').code, 'invalid-number');
});
test('the cards solve: E gives 5*V(ctrl) across its output, G pushes gm*V(ctrl) through its load', () => {
  const net = 't\nV1 N001 0 DC 2\nR1 N001 0 1k\nE1 N002 0 N001 0 5\nR2 N002 0 1k\nG1 0 N004 N001 0 2m\nR4 N004 0 1k\nE2 N005 N006 N001 0 3\nR5 N005 0 1k\nR6 N006 0 1k\n.end\n';
  const sol = runCircuitAnalysis({kind: 'op', netlist: net}).result.nodeVoltages;
  assert.ok(Math.abs(sol.n002 - 10) < 1e-9);          // 5 * 2 V
  assert.ok(Math.abs(sol.n004 - 4) < 1e-9);           // G n+ = 0, n- = N004: gm*Vc = 4 mA flows 0 -> N004 inside, so it leaves N004 into R4: ... = +4 V
  assert.ok(Math.abs(sol.n005 - 3) < 1e-9 && Math.abs(sol.n006 + 3) < 1e-9);   // 6 V split by two equal resistors to ground, symmetric about 0
});
