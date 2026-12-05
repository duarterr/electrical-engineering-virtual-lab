import test from 'node:test';
import assert from 'node:assert/strict';
import { bjtEval } from '../assets/js/circuits/bjt-model.js';
import { bjtCharges } from '../assets/js/circuits/device-charge.js';
import { smallSignalCards, solveSmallSignalAC } from '../assets/js/circuits/nonlinear-ac.js';
import { solveNonlinearDC } from '../assets/js/circuits/nonlinear-dc.js';
import { parseNetlist } from '../assets/js/circuits/nonlinear-netlist.js';
import { solveNonlinearTransient } from '../assets/js/circuits/nonlinear-transient.js';

const acCard = '.ac lin 1 1k 1k';
const transientCard = '.tran 1u 10u';
const explicitGummelPoon = 'LEVEL=1 VAF=0 VAR=0 IKF=0 IKR=0';
const inferredGummelPoon = 'VAF=45 VAR=8 IKF=2m IKR=4m';
const dcOnly = { code: 'BJT_GP_DC_ONLY' };

function netlist(modelParameters = '', analysis = '') {
  const bias = analysis === acCard ? 'DC 0.6 AC 1' : 'DC 0.6';
  return `Common emitter
VCC vcc 0 DC 5
VB b 0 ${bias}
RC vcc c 1k
Q1 c b 0 qn
.model qn NPN(IS=1e-14 BF=100 BR=2 CJE=2p ${modelParameters})
${analysis}
.end`;
}

test('the parser selects Gummel-Poon explicitly by LEVEL=1 or from an active parameter', () => {
  const cases = [
    ['', 'ebers-moll', [0, 0, 0, 0]],
    ['VAF=0 VAR=0 IKF=0 IKR=0', 'ebers-moll', [0, 0, 0, 0]],
    ['LEVEL=1', 'gummel-poon', [0, 0, 0, 0]],
    [explicitGummelPoon, 'gummel-poon', [0, 0, 0, 0]],
    ['VAF=45', 'gummel-poon', [45, 0, 0, 0]],
    ['VAR=8', 'gummel-poon', [0, 8, 0, 0]],
    ['IKF=2m', 'gummel-poon', [0, 0, 2e-3, 0]],
    ['IKR=4m', 'gummel-poon', [0, 0, 0, 4e-3]],
    [inferredGummelPoon, 'gummel-poon', [45, 8, 2e-3, 4e-3]],
  ];
  for (const [parameters, expected, values] of cases) {
    const parsed = parseNetlist(netlist(parameters));
    for (const model of [parsed.models.get('qn').bjt, parsed.bjts[0]]) {
      assert.equal(model.bjtModel, expected);
      assert.deepEqual([model.vaf, model.var, model.ikf, model.ikr], values);
    }
  }
});

test('the parser reports the model line for invalid Gummel-Poon parameters and levels', () => {
  for (const key of ['VAF', 'VAR', 'IKF', 'IKR']) {
    for (const value of ['-1', 'NaN', 'Infinity', '1e309', 'nope']) {
      assert.throws(
        () => parseNetlist(netlist(`${key}=${value}`)),
        { code: 'PARSE_ERROR', lineNumber: 6 },
        `${key}=${value}`,
      );
    }
  }
  assert.throws(() => parseNetlist(netlist('LEVEL=nope')), { code: 'PARSE_ERROR', lineNumber: 6 });
  assert.throws(() => parseNetlist(netlist('LEVEL=2')), { code: 'NETLIST_UNSUPPORTED', lineNumber: 6 });
});

test('an explicit Ebers-Moll model conflicts with each active Gummel-Poon parameter', () => {
  const [legacy] = parseNetlist(netlist()).bjts;
  for (const key of ['vaf', 'var', 'ikf', 'ikr']) {
    assert.throws(
      () => bjtEval(0.6, -1, { ...legacy, [key]: 1 }),
      { name: 'RangeError', message: /Ebers-Moll.*Gummel-Poon/ },
      key,
    );
  }
});

test('AC and transient reject both explicit and inferred Gummel-Poon models', () => {
  for (const parameters of [explicitGummelPoon, inferredGummelPoon]) {
    assert.throws(() => solveSmallSignalAC(netlist(parameters, acCard)), dcOnly);
    assert.throws(() => solveNonlinearTransient(netlist(parameters, transientCard)), dcOnly);
  }
});

test('direct small-signal cards and BJT charge helpers reject Gummel-Poon models', () => {
  for (const parameters of [explicitGummelPoon, inferredGummelPoon]) {
    const parsed = parseNetlist(netlist(parameters));
    const op = solveNonlinearDC(parsed);
    assert.ok(op.converged, op.reason);
    const [{ vbe, vbc }] = op.bjts;
    assert.throws(() => smallSignalCards(parsed, op), dcOnly);
    assert.throws(() => bjtCharges(vbe, vbc, parsed.bjts[0]), dcOnly);
  }
  assert.throws(
    () => bjtCharges(0.6, -1, { type: 'npn', is: 1e-14, bf: 100, br: 2, vaf: 45 }),
    dcOnly,
  );
});

test('legacy Ebers-Moll still supports small-signal AC and transient analysis', () => {
  const ac = solveSmallSignalAC(netlist('', acCard));
  assert.equal(ac.smallSignal[0].type, 'bjt');
  assert.ok(ac.smallSignal[0].cbe > 0);
  assert.ok(Number.isFinite(ac.magnitude.c[0]) && ac.magnitude.c[0] > 0);

  const transient = solveNonlinearTransient(netlist('', transientCard));
  assert.ok(transient.converged, transient.reason);
  assert.equal(transient.devices.bjts, 1);
  const collector = transient.nodeVoltages.c.at(-1);
  assert.ok(Math.abs(collector - ac.operatingPoint.nodeVoltages.c) < 1e-6);
});
