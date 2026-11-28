// Funções de controle do registro (fn-control.js) contra formas fechadas, exemplos de livro e numpy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { callFunction, lookup, names } from '../assets/js/script/runtime/registry.js';
import * as rt from '../assets/js/script/runtime/runtime.js';
import * as S from '../assets/js/script/runtime/sys.js';
import { SAMPLES } from '../assets/js/script/runtime/fn-control.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { fromRows, rowVector, toRows, complexScalar, isComplex } from '../assets/js/script/runtime/value.js';

const callN = (name, nargout, ...args) => callFunction(name, args, nargout);
const call = (name, ...args) => callFunction(name, args)[0];
const raises = (fn, code) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); assert.equal(e.code, code, e.message); return e; } return assert.fail(`esperava ${code}`); };
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const nearArr = (a, b, tol = 1e-9) => { assert.equal(a.length, b.length, `${a} != ${b}`); a.forEach((x, i) => near(x, b[i], tol)); };
const vec = (v) => (typeof v === 'number' ? [v] : [...v.re]);
const num = (a) => rowVector(a);
const tfOf = (n, d, Ts) => (Ts === undefined ? call('tf', num(n), num(d)) : call('tf', num(n), num(d), Ts));
const s = call('tf', 's');
const sortPairs = (p) => p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const pairsOf = (v) => sortPairs((typeof v === 'number' ? [v] : [...v.re]).map((x, i) => [x, v.im ? v.im[i] : 0]));

test('metadados: sys-returning declaram retKind sys; todas as funções têm amostra', () => {
  for (const n of ['tf', 'zpk', 'ss', 'series', 'parallel', 'feedback', 'minreal', 'c2d', 'd2c']) assert.equal(lookup(n).retKind, 'sys', n);
  for (const n of ['pole', 'zero']) assert.equal(lookup(n).retClass, 'alwaysComplex', n);
  // care/lqr/...: a saída principal (X, K, ...) é real; só os autovalores (saída com metadados próprios) são complexos.
  for (const [n, k] of [['care', 1], ['dare', 1], ['lqr', 2], ['dlqr', 2], ['lqe', 2], ['dlqe', 2], ['damp', 2], ['zpkdata', 1]]) {
    assert.equal(lookup(n).outputs[k].retClass, 'alwaysComplex', n);
  }
  for (const n of ['care', 'dare', 'lqr', 'dlqr', 'damp']) assert.equal(lookup(n).retClass, 'alwaysReal', n);
  assert.equal(lookup('isstable').retKind, 'logical');
  for (const n of Object.keys(SAMPLES)) assert.ok(names().includes(n), n);
  assert.equal(lookup('stepinfo').maxOut, 8);
  assert.equal(lookup('margin').maxOut, 4);
});

test('construtores e conversões: tf, zpk, ss e *data', () => {
  const G = tfOf([2, 4], [1, 3, 2]);
  const z = call('zpk', G);
  assert.equal(z.kind, 'zpk');
  assert.equal(z.core.k, 2);
  assert.deepEqual(pairsOf(rt.callFunction('pole', [z])[0]), [[-2, 0], [-1, 0]]);
  const ss = call('ss', G);
  assert.equal(ss.kind, 'ss');
  assert.equal(ss.core.A.length, 2);
  // ida e volta
  const back = call('tf', ss);
  nearArr(back.core.num, [2, 4]); nearArr(back.core.den, [1, 3, 2]);
  const back2 = call('tf', z);
  nearArr(back2.core.num, [2, 4]); nearArr(back2.core.den, [1, 3, 2]);
  // zpk(z, p, k) e zpk('s')
  const Z = call('zpk', num([-1]), num([-2, -3]), 5);
  nearArr(call('tf', Z).core.num, [5, 5]); nearArr(call('tf', Z).core.den, [1, 5, 6]);
  assert.deepEqual(call('zpk', 's').core, { z: [[0, 0]], p: [], k: 1 });
  assert.equal(call('zpk', 'z', 0.1).Ts, 0.1);
  // zpk com raízes complexas (matriz complexa)
  const C = call('zpk', num([]), fromRows([[-1, -1]], [[2, -2]]), 1);
  nearArr(call('tf', C).core.den, [1, 2, 5]);
  raises(() => call('zpk', num([]), fromRows([[-1]], [[2]]), 1), 'badArgument'); // sem conjugado
  // tfdata, zpkdata, ssdata
  const [n, d, Ts] = callN('tfdata', 3, G, 'v');
  assert.deepEqual([[...n.re], [...d.re], Ts], [[2, 4], [1, 3, 2], 0]);
  const [zz, pp, kk] = callN('zpkdata', 3, G, 'v');
  assert.deepEqual(pairsOf(zz), [[-2, 0]]); assert.deepEqual(pairsOf(pp), [[-2, 0], [-1, 0]]); near(kk, 2);
  const [A, B, C2, D] = callN('ssdata', 4, G);
  assert.deepEqual(toRows(A), [[-3, -2], [1, 0]]);
  assert.deepEqual(toRows(B), [[1], [0]]);
  assert.deepEqual(toRows(C2), [[2, 4]]);
  assert.equal(D, 0);
  raises(() => call('tfdata', G, 'x'), 'badArgument');
  raises(() => call('tfdata', 3), 'sysExpected');
  // ss(A,B,C,D,Ts) com D omitido ([]) e Ts
  const Sd = call('ss', fromRows([[0.5]]), fromRows([[1]]), fromRows([[1]]), fromRows([[]]), 0.1);
  assert.equal(Sd.Ts, 0.1); assert.deepEqual(Sd.core.D, [[0]]);
  // impróprio: tf aceita, ss não
  raises(() => call('ss', s), 'sysImproper');
  assert.equal(call('tf', fromRows([[1, 0, 0]]), fromRows([[1, 1]])).kind, 'tf');
  raises(() => call('tf', num([1]), num([0])), 'badArgument');
  raises(() => call('ss', fromRows([[1, 2]]), fromRows([[1]]), fromRows([[1]]), 0), 'badArgument');
});

test('feedback(G, 1) de 1/(s(s+1)) é 1/(s^2+s+1); sinal +1; ganho em H', () => {
  const L = rt.mrdivide(1, rt.mtimes(s, rt.plus(s, 1)));
  assert.deepEqual(call('feedback', L, 1).core, { num: [1], den: [1, 1, 1] });
  assert.deepEqual(call('feedback', L, 1, 1).core, { num: [1], den: [1, 1, -1] });
  assert.deepEqual(call('feedback', L, 2).core, { num: [1], den: [1, 1, 2] });
  assert.deepEqual(call('feedback', L, tfOf([1], [1, 1])).core, { num: [1, 1], den: [1, 2, 1, 1] });
  // planta (s+2)/(s(s+1)(s+3)) com realimentação unitária: np.roots([1, 4, 4, 2])
  const G = rt.mrdivide(rt.plus(s, 2), rt.mtimes(rt.mtimes(s, rt.plus(s, 1)), rt.plus(s, 3)));
  const T = call('feedback', G, 1);
  assert.deepEqual(T.core.den, [1, 4, 4, 2]);
  const got = pairsOf(call('pole', T));
  const ref = [[-2.83928676, 0], [-0.58035662, 0.60629073], [-0.58035662, -0.60629073]];
  ref.forEach((r) => assert.ok(got.some((p) => Math.abs(p[0] - r[0]) < 1e-6 && Math.abs(p[1] - r[1]) < 1e-6), `polo ${r}`));
  // paralelo, série e feedback como funções
  const a = tfOf([1], [1, 1]); const b = tfOf([1], [1, 2]);
  assert.deepEqual(call('series', a, b).core, rt.mtimes(a, b).core);
  assert.deepEqual(call('parallel', a, b).core, rt.plus(a, b).core);
  raises(() => call('feedback', L, 1, 0.5), 'badArgument');
  raises(() => call('feedback', 1, 2), 'sysExpected');
  raises(() => call('feedback', L, tfOf([1], [1, 1], 0.1)), 'sysTsMismatch');
  // zpk: forma preservada
  assert.equal(call('feedback', call('zpk', L), 1).kind, 'zpk');
});

test('pole, zero, damp, dcgain, isstable, order, isct, isdt', () => {
  const G = rt.mrdivide(rt.plus(s, 3), rt.plus(rt.plus(rt.mpower(s, 2), rt.mtimes(3, s)), 2));
  assert.deepEqual(pairsOf(call('pole', G)), [[-2, 0], [-1, 0]]);
  assert.deepEqual(pairsOf(call('zero', G)), [[-3, 0]]);
  assert.ok(isComplex(call('pole', G)));
  const none = call('zero', tfOf([1], [1, 1]));
  assert.equal(none.rows, 0);
  // damp: s^2 + 2*0.5*2 s + 4
  const [wn, zeta, p] = callN('damp', 3, tfOf([4], [1, 2, 4]));
  near(wn.re[0], 2); near(wn.re[1], 2); near(zeta.re[0], 0.5); near(zeta.re[1], 0.5);
  near(p.re[0], -1); near(Math.abs(p.im[0]), Math.sqrt(3));
  // ordem crescente de wn
  const [w2] = callN('damp', 3, tfOf([1], [1, 11, 10]));
  nearArr([...w2.re], [1, 10]);
  // discreto: polo em z = 0.5, Ts = 0.1: s = ln(0.5)/0.1
  const [wd, zd] = callN('damp', 3, tfOf([1], [1, -0.5], 0.1));
  near(vec(wd)[0], Math.abs(Math.log(0.5)) / 0.1); near(vec(zd)[0], 1);
  // dcgain
  near(call('dcgain', rt.mrdivide(10, rt.plus(rt.plus(rt.mpower(s, 2), rt.mtimes(2, s)), 10))), 1);
  near(call('dcgain', tfOf([0.1], [1, -0.9], 0.1)), 1);
  assert.equal(call('dcgain', rt.mrdivide(1, s)), Infinity);
  assert.equal(call('dcgain', rt.mrdivide(-1, s)), -Infinity);
  assert.ok(Number.isNaN(call('dcgain', rt.mrdivide(s, s))));
  const mimo = call('ss', fromRows([[-1, 0], [0, -2]]), fromRows([[1, 0], [0, 1]]), fromRows([[1, 0], [0, 1]]), fromRows([[0, 0], [0, 0]]));
  assert.deepEqual(toRows(call('dcgain', mimo)), [[1, 0], [0, 0.5]]);
  // estabilidade
  assert.equal(call('isstable', tfOf([1], [1, 1])), true);
  assert.equal(call('isstable', tfOf([1], [1, 0, 1])), false);
  assert.equal(call('isstable', rt.mrdivide(1, s)), false);
  assert.equal(call('isstable', tfOf([1], [1, -0.5], 0.1)), true);
  assert.equal(call('isstable', tfOf([1], [1, -1.5], 0.1)), false);
  assert.equal(call('order', G), 2);
  assert.equal(call('order', call('zpk', G)), 2);
  assert.equal(call('order', call('ss', G)), 2);
  assert.equal(call('isct', G), true); assert.equal(call('isdt', G), false);
  assert.equal(call('isdt', tfOf([1], [1, -0.5], 0.1)), true);
  // pólos de ss: autovalores de A (numpy: -1, -2, -3)
  const A = fromRows([[0, 1, 0], [0, 0, 1], [-6, -11, -6]]);
  const ss3 = call('ss', A, fromRows([[0], [0], [1]]), fromRows([[2, 1, 0]]), 0.5);
  nearArr(pairsOf(call('pole', ss3)).map((x) => x[0]), [-3, -2, -1], 1e-8);
});

test('evalfr, freqresp, bode', () => {
  const G = tfOf([1], [1, 1]);
  const h = call('evalfr', G, complexScalar(0, 1));
  nearArr([h.re[0], h.im[0]], [0.5, -0.5]);
  assert.equal(call('evalfr', G, 1), 0.5);   // real em real
  assert.equal(typeof call('evalfr', G, 1), 'number');
  const fr = call('freqresp', G, rowVector([1, 10]));
  nearArr([...fr.re], [0.5, 1 / 101]);
  nearArr([...fr.im], [-0.5, -10 / 101]);
  const [mag, ph, w] = callN('bode', 3, G, rowVector([0.1, 1, 10, 100]));
  nearArr([...mag.re], [1 / Math.sqrt(1.01), 1 / Math.sqrt(2), 1 / Math.sqrt(101), 1 / Math.sqrt(10001)]);
  nearArr([...ph.re], [-Math.atan(0.1), -Math.PI / 4, -Math.atan(10), -Math.atan(100)].map((x) => (x * 180) / Math.PI));
  nearArr([...w.re], [0.1, 1, 10, 100]);
  // fase desembrulhada de 1/(s+1)^3 passa de -180°
  const [, ph3] = callN('bode', 3, rt.mpower(G, 3), rowVector([0.1, 1, 10, 100]));
  assert.ok(ph3.re[3] < -180 && ph3.re[3] > -270);
  // discreto: z = e^{jwTs}
  const Gd = tfOf([0.1], [1, -0.9], 0.1);
  const fd = call('freqresp', Gd, 2);
  const z = [Math.cos(0.2), Math.sin(0.2)];
  const den = [z[0] - 0.9, z[1]];
  const m2 = den[0] ** 2 + den[1] ** 2;
  near(fd.re[0] ?? fd, 0.1 * den[0] / m2); near(fd.im ? fd.im[0] : 0, -0.1 * den[1] / m2);
  // vetor automático
  const [m0, , w0] = callN('bode', 3, G);
  assert.ok(w0.rows > 20 && w0.re[0] <= 0.1 + 1e-12 && w0.re[w0.rows - 1] >= 10 - 1e-9);
  assert.equal(m0.rows, w0.rows);
  raises(() => call('bode', call('ss', fromRows([[-1, 0], [0, -1]]), fromRows([[1, 0], [0, 1]]), fromRows([[1, 0], [0, 1]]), fromRows([[0, 0], [0, 0]]))), 'sysSISORequired');
});

test('margin: 1/(s(s+1)) e 2/(s(s+1)(s+2))', () => {
  const L1 = rt.mrdivide(1, rt.mtimes(s, rt.plus(s, 1)));
  const [Gm1, Pm1, wcg1, wcp1] = callN('margin', 4, L1);
  assert.equal(Gm1, Infinity);
  near(Pm1, 51.82729237298775, 1e-6);
  near(wcp1, Math.sqrt((Math.sqrt(5) - 1) / 2), 1e-6);
  assert.ok(Number.isNaN(wcg1));
  const L2 = rt.mrdivide(2, rt.mtimes(rt.mtimes(s, rt.plus(s, 1)), rt.plus(s, 2)));
  const [Gm, Pm, wcg] = callN('margin', 4, L2);
  near(Gm, 3, 1e-6);
  near(wcg, Math.SQRT2, 1e-6);
  assert.ok(Pm > 0 && Pm < 90);
  // sistema discreto e ss dão o mesmo resultado que tf
  const [Gm3] = callN('margin', 4, call('ss', L2));
  near(Gm3, 3, 1e-5);
});

test('step, impulse, lsim, initial: primeira ordem (formas fechadas)', () => {
  const G = tfOf([1], [1, 1]);
  const [y, t, x] = callN('step', 3, G);
  assert.equal(t.rows, 501); assert.equal(y.rows, 501); assert.equal(y.cols, 1); assert.equal(x.cols, 1);
  assert.equal(t.re[0], 0); near(t.re[500], 5);
  for (const k of [0, 1, 100, 250, 500]) near(y.re[k], 1 - Math.exp(-t.re[k]), 1e-9);
  const [yi, ti] = callN('impulse', 2, G, 3);
  near(ti.re[ti.rows - 1], 3);
  for (const k of [0, 50, 500]) near(yi.re[k], Math.exp(-ti.re[k]), 1e-9);
  // vetor de tempo explícito e Tfinal
  const [y2, t2] = callN('step', 2, G, rowVector([0, 0.5, 1, 1.5]));
  nearArr([...y2.re], [0, 1, 2, 3].map((k) => 1 - Math.exp(-0.5 * k)));
  assert.deepEqual([...t2.re], [0, 0.5, 1, 1.5]);
  // lsim com entrada constante = step; com x0
  const tv = [0, 0.1, 0.2, 0.3];
  const [yl] = callN('lsim', 1, G, rowVector([1, 1, 1, 1]), rowVector(tv));
  nearArr([...yl.re], tv.map((q) => 1 - Math.exp(-q)));
  const X = call('ss', fromRows([[-1]]), fromRows([[1]]), fromRows([[1]]), 0);
  const [yx] = callN('lsim', 1, X, rowVector([0, 0, 0, 0]), rowVector(tv), 2);
  nearArr([...yx.re], tv.map((q) => 2 * Math.exp(-q)));
  const [yin] = callN('initial', 1, X, 2, rowVector(tv));
  nearArr([...yin.re], tv.map((q) => 2 * Math.exp(-q)));
  raises(() => call('initial', G, 1), 'badArgument');
  // discreto: y[k] = 1 - 0.9^k
  const Gd = tfOf([0.1], [1, -0.9], 0.1);
  const [yd, td] = callN('step', 2, Gd, 1);
  assert.equal(td.rows, 11); near(td.re[10], 1);
  yd.re.forEach((v, k) => near(v, 1 - 0.9 ** k, 1e-12));
  const [yid] = callN('impulse', 1, Gd, 0.5);
  near(yid.re[0], 0); near(yid.re[1], 0.1); near(yid.re[2], 0.09);
  // sistema estático: y = D
  const [ys] = callN('step', 2, call('tf', 3));
  assert.equal(ys.rows, 501); near(ys.re[10], 3);
  // segunda ordem subamortecida: sobressinal e^{-πζ/√(1-ζ²)} ≈ 16,3 % para ζ = 0.5
  const G2 = tfOf([4], [1, 2, 4]);
  const [y3] = callN('step', 1, G2);
  const peak = Math.max(...y3.re);
  near(peak, 1 + Math.exp(-Math.PI * 0.5 / Math.sqrt(0.75)), 2e-3);
  // erros
  raises(() => call('step', 3), 'sysExpected');
  raises(() => call('step', G, -1), 'badArgument');
  raises(() => call('step', rt.mtimes(2, s)), 'sysImproper');
});

test('stepinfo: primeira e segunda ordem', () => {
  const G = tfOf([1], [1, 1]);
  const [rt10, st, , , os, us, pk, pkt] = callN('stepinfo', 8, G);
  near(rt10, Math.log(9), 0.01);
  near(st, -Math.log(0.02), 0.02);
  assert.equal(os, 0); assert.equal(us, 0);
  near(pk, 1, 0.01); assert.ok(pkt > 4.9);
  const row = call('stepinfo', G);
  assert.equal(row.rows, 1); assert.equal(row.cols, 8);
  near(row.re[0], rt10);
  // segunda ordem com ζ = 0.5, ωn = 2: sobressinal 16,3 %
  const info = call('stepinfo', tfOf([4], [1, 2, 4]));
  near(info.re[4], 100 * Math.exp(-Math.PI * 0.5 / Math.sqrt(0.75)), 0.2);
  near(info.re[7], Math.PI / (2 * Math.sqrt(0.75)), 0.02);   // tempo de pico π/(ωn√(1-ζ²))
  // a partir de uma resposta pronta
  const [y, t] = callN('step', 2, G);
  near(call('stepinfo', y, t, 1).re[1], st);
  raises(() => call('stepinfo', rowVector([0, 1])), 'badArgument');
});

test('c2d, d2c: zoh e tustin', () => {
  const G = tfOf([1], [1, 1]);
  const T = 0.1;
  const zoh = call('c2d', G, T);
  assert.equal(zoh.Ts, T); assert.equal(zoh.kind, 'tf');
  nearArr(zoh.core.num, [1 - Math.exp(-T)], 1e-12);
  nearArr(zoh.core.den, [1, -Math.exp(-T)], 1e-12);
  const tus = call('c2d', G, T, 'tustin');
  nearArr(tus.core.num, [T / (2 + T), T / (2 + T)], 1e-12);
  nearArr(tus.core.den, [1, (T - 2) / (2 + T)], 1e-12);
  // ida e volta
  for (const m of ['zoh', 'tustin']) {
    const back = call('d2c', call('c2d', G, T, m), m);
    assert.equal(back.Ts, 0);
    nearArr(back.core.num, [1], 1e-8); nearArr(back.core.den, [1, 1], 1e-8);
  }
  // forma da entrada preservada; ss MIMO
  assert.equal(call('c2d', call('zpk', G), T).kind, 'zpk');
  const A = fromRows([[0, 1], [-2, -3]]);
  const X = call('ss', A, fromRows([[0], [1]]), fromRows([[1, 0]]), 0);
  const Xd = call('c2d', X, T);
  assert.equal(Xd.kind, 'ss'); assert.equal(Xd.Ts, T);
  // ganho DC preservado em zoh e tustin
  for (const m of ['zoh', 'tustin']) near(call('dcgain', call('c2d', X, T, m)), 0.5, 1e-9);
  // ganho estático e erros
  assert.equal(call('c2d', call('tf', 3), T).Ts, T);
  raises(() => call('c2d', zoh, T), 'sysNotContinuous');
  raises(() => call('d2c', G), 'sysNotDiscrete');
  raises(() => call('c2d', G, T, 'foh'), 'badArgument');
  raises(() => call('c2d', G, -1), 'badArgument');
  // resposta ao degrau do discreto zoh coincide com a contínua nas amostras
  const [yc, tc] = callN('step', 2, G, rowVector([0, 0.1, 0.2, 0.3]));
  const [ydz] = callN('step', 2, zoh, 0.3);
  nearArr([...ydz.re], [...yc.re], 1e-9);
  void tc;
});

test('minreal', () => {
  const G = rt.mrdivide(rt.plus(s, 1), rt.mtimes(rt.plus(s, 1), rt.plus(s, 2)));
  const M = call('minreal', G);
  nearArr(M.core.num, [1], 1e-9); nearArr(M.core.den, [1, 2], 1e-9);
  assert.equal(call('minreal', call('zpk', G)).kind, 'zpk');
  const Ms = call('minreal', call('ss', G));
  assert.equal(Ms.kind, 'ss'); assert.equal(Ms.core.A.length, 1);
  near(Ms.core.A[0][0], -2, 1e-9);
  assert.equal(call('minreal', tfOf([1], [1, 1])).core.den.length, 2);
  // tolerância
  const close = rt.mrdivide(rt.plus(s, 1.001), rt.mtimes(rt.plus(s, 1), rt.plus(s, 2)));
  assert.equal(call('minreal', close).core.den.length, 3);
  assert.equal(call('minreal', close, 0.01).core.den.length, 2);
});

test('ctrb, obsv, place, acker', () => {
  const A = fromRows([[0, 1], [-2, -3]]);
  const B = fromRows([[0], [1]]);
  const C = fromRows([[1, 0]]);
  assert.deepEqual(toRows(call('ctrb', A, B)), [[0, 1], [1, -3]]);
  assert.deepEqual(toRows(call('obsv', A, C)), [[1, 0], [0, 1]]);
  assert.deepEqual(toRows(call('ctrb', call('ss', A, B, C, 0))), [[0, 1], [1, -3]]);
  // (s+2)(s+3) = s^2 + 5s + 6: k = [4 2]
  for (const f of ['place', 'acker']) nearArr(toRows(call(f, A, B, rowVector([-2, -3])))[0], [4, 2], 1e-9);
  // polos complexos conjugados: s^2 + 2s + 5 -> k = [3 -1]
  const Kc = toRows(call('place', A, B, fromRows([[-1, -1]], [[2, -2]])))[0];
  nearArr(Kc, [3, -1], 1e-9);
  // não controlável e polos sem conjugado
  raises(() => call('acker', fromRows([[1, 0], [0, 2]]), fromRows([[1], [0]]), rowVector([-1, -2])), 'badArgument');
  raises(() => call('place', A, B, fromRows([[-1, -2]], [[1, 0]])), 'badArgument');
  raises(() => call('place', A, B, rowVector([-1])), 'badArgument');
});

test('lyap, dlyap, care, dare, lqr, dlqr, lqe, dlqe (escalares e 2x2)', () => {
  near(call('lyap', -1, 1), 0.5);                  // -2X + 1 = 0
  near(call('dlyap', 0.5, 1), 4 / 3);              // 0.25X - X + 1 = 0
  // lyap 2x2 verifica o resíduo A X + X A' + Q = 0
  const A = fromRows([[-1, 2], [0, -3]]);
  const Q = fromRows([[2, 0], [0, 1]]);
  const X = toRows(call('lyap', A, Q));
  const Ar = toRows(A);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    let r = toRows(Q)[i][j];
    for (let k = 0; k < 2; k++) r += Ar[i][k] * X[k][j] + X[i][k] * Ar[j][k];
    near(r, 0, 1e-10);
  }
  // care escalar: -X^2 + 1 = 0
  const [Xc, L, G] = callN('care', 3, 0, 1, 1, 1);
  near(Xc, 1); near(G, 1); near(L.re[0], -1);
  const [K, Sx, e] = callN('lqr', 3, 0, 1, 1, 1);
  near(K, 1); near(Sx, 1); near(e.re[0], -1); assert.ok(isComplex(e));
  // forma com sistema
  const [K2] = callN('lqr', 3, call('ss', 0, 1, 1, 0), 1, 1);
  near(K2, 1);
  raises(() => call('lqr', call('ss', fromRows([[0]]), fromRows([[1]]), fromRows([[1]]), 0, 0.1), 1, 1), 'sysNotContinuous');
  // dlqr escalar: X^2 - X - 1 = 0, X = (1+√5)/2, K = X/(1+X)
  const phi = (1 + Math.sqrt(5)) / 2;
  const [Kd, Sd] = callN('dlqr', 3, 1, 1, 1, 1);
  near(Sd, phi); near(Kd, phi / (1 + phi));
  const [Xd, Ld] = callN('dare', 3, 1, 1, 1, 1);
  near(Xd, phi); near(Ld.re[0], 1 - phi / (1 + phi));
  // lqe escalar: dual do care escalar
  const [Lk, P, E] = callN('lqe', 3, 0, 1, 1, 1, 1);
  near(Lk, 1); near(P, 1); near(E.re[0], -1);
  // 2x2 (duplo integrador) com Q = I, R = 1: K = [1 √3]
  const [K3] = callN('lqr', 3, fromRows([[0, 1], [0, 0]]), fromRows([[0], [1]]), fromRows([[1, 0], [0, 1]]), 1);
  nearArr(toRows(K3)[0], [1, Math.sqrt(3)], 1e-8);
  // par não estabilizável
  raises(() => call('care', fromRows([[1]]), fromRows([[0]]), 1, 1), 'badArgument');
  // dlqe escalar: P = 0.25 P - 0.25P²/(P+1) + 1 (ARE dual); verifica o resíduo e a estabilidade
  const [Ld2, Pd2, Ed2] = callN('dlqe', 3, 0.5, 1, 1, 1, 1);
  near(Pd2, 0.25 * Pd2 - (0.25 * Pd2 * Pd2) / (Pd2 + 1) + 1, 1e-10);
  near(Ld2, (0.5 * Pd2) / (Pd2 + 1), 1e-10);
  assert.ok(Math.abs(vec(Ed2)[0]) < 1);
});

test('todas as funções com amostra respondem e validam argumentos', () => {
  for (const n of Object.keys(SAMPLES)) {
    const outs = callFunction(n, SAMPLES[n], 1);
    assert.equal(outs.length, 1, n);
  }
  raises(() => callFunction('tf', []), 'tooFewInputs');
  raises(() => callFunction('feedback', [1]), 'tooFewInputs');
  raises(() => callFunction('pole', [3]), 'sysExpected');
  raises(() => callFunction('margin', [tfOf([1], [1, 1])], 5), 'tooManyOutputs');
});

test('exemplo de aula: malha com PI e sensor, depois degrau', () => {
  const G = rt.mrdivide(10, rt.plus(rt.plus(rt.mpower(s, 2), rt.mtimes(2, s)), 10));
  const H = tfOf([1], [1, 5]);
  const Cc = rt.plus(2, rt.mrdivide(1, s));
  assert.deepEqual(Cc.core, { num: [2, 1], den: [1, 0] });
  const T = call('feedback', rt.mtimes(Cc, G), H);
  // CG = 10(2s+1)/(s(s^2+2s+10)); T = CG/(1 + CG·H): num = 10(2s+1)(s+5), den = s(s^2+2s+10)(s+5) + 10(2s+1)
  nearArr(T.core.num, [20, 110, 50]);
  nearArr(T.core.den, [1, 7, 20, 70, 10]);
  assert.equal(call('isstable', T), true);
  const [y] = callN('step', 1, T);
  assert.ok(y.rows > 100);
  near(y.re[y.rows - 1], call('dcgain', T), 5e-2);
});
