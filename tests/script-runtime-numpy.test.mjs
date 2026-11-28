// Verificação cruzada do runtime do Script Studio contra referências independentes.
// As referências são geradas por scripts/build-numpy-refs.py (mpmath com 30 dígitos para as
// funções elementares, numpy para as de array) e ficam em tests/script-studio/numpy/refs.json.
//
// Tolerâncias: números finitos com erro relativo <= 1e-13 em relação a max(1, |esperado|) (escala
// absoluta perto de zero); casos com `tol: 0` (inteiros, lógicos, índices, eps, arredondamento e
// rem) exigem igualdade exata. Formas (linhas e colunas), tipo lógico e presença de parte imaginária
// são sempre exatos. NaN casa com NaN; Inf casa com o mesmo sinal. Com `szero`, o zero com sinal
// tem que coincidir (Object.is). Casos com `skip` ficam registrados com o motivo.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { callFunction, makeMatrix, canon, ScriptError } from '../assets/js/script/runtime/runtime.js';

const refs = JSON.parse(readFileSync(new URL('./script-studio/numpy/refs.json', import.meta.url), 'utf8'));

const dn = (x) => {
  if (typeof x !== 'string') return x;
  switch (x) {
    case 'Inf': return Infinity;
    case '-Inf': return -Infinity;
    case 'NaN': return NaN;
    case '-0': return -0;
    default: throw new Error(`valor codificado desconhecido: ${x}`);
  }
};

function decodeArg(a) {
  if (a.text !== undefined) return a.text;
  const re = Float64Array.from(a.re, dn);
  const im = a.im === null ? null : Float64Array.from(a.im, dn);
  return canon(makeMatrix(a.rows, a.cols, re, im, a.logical));
}

function normalize(v) {
  if (typeof v === 'string') return { text: v };
  if (typeof v === 'number') return { rows: 1, cols: 1, re: [v], im: null, logical: false };
  if (typeof v === 'boolean') return { rows: 1, cols: 1, re: [v ? 1 : 0], im: null, logical: true };
  return {
    rows: v.rows, cols: v.cols, re: Array.from(v.re),
    im: v.im ? Array.from(v.im) : null, logical: !!v.logical,
  };
}

function compareNum(where, e, g, tol, szero) {
  if (Number.isNaN(e)) return assert.ok(Number.isNaN(g), `${where}: esperado NaN, veio ${g}`);
  if (!Number.isFinite(e)) return assert.ok(g === e, `${where}: esperado ${e}, veio ${g}`);
  if (szero && e === 0) return assert.ok(Object.is(g, e), `${where}: zero com sinal ${Object.is(e, -0) ? '-0' : '+0'}, veio ${Object.is(g, -0) ? '-0' : g}`);
  if (tol === 0) return assert.ok(g === e, `${where}: esperado ${e}, veio ${g}`);
  const bound = tol * Math.max(1, Math.abs(e));
  assert.ok(Math.abs(g - e) <= bound, `${where}: esperado ${e}, veio ${g} (erro ${Math.abs(g - e)} > ${bound})`);
}

function compareValue(label, exp, got, tol, szero) {
  if (exp.text !== undefined || got.text !== undefined) {
    return assert.equal(got.text, exp.text, `${label}: texto`);
  }
  assert.equal(got.rows, exp.rows, `${label}: linhas`);
  assert.equal(got.cols, exp.cols, `${label}: colunas`);
  assert.equal(got.logical, exp.logical, `${label}: tipo lógico`);
  assert.equal(got.im === null, exp.im === null, `${label}: presença de parte imaginária`);
  const n = exp.rows * exp.cols;
  assert.equal(got.re.length, n, `${label}: tamanho de re`);
  for (let k = 0; k < n; k++) compareNum(`${label} re[${k}]`, dn(exp.re[k]), got.re[k], tol, szero);
  if (exp.im !== null) {
    for (let k = 0; k < n; k++) compareNum(`${label} im[${k}]`, dn(exp.im[k]), got.im[k], tol, szero);
  }
}

function runCase(c) {
  const args = c.args.map(decodeArg);
  if (c.throw !== undefined) {
    let caught = null;
    try {
      callFunction(c.fn, args, c.nargout);
    } catch (e) {
      caught = e;
    }
    assert.ok(caught instanceof ScriptError, `esperava ScriptError (${c.throw}), veio ${caught}`);
    if (c.throw !== '*') assert.equal(caught.code, c.throw);
    return;
  }
  const outs = callFunction(c.fn, args, c.nargout);
  assert.equal(outs.length, c.out.length, 'número de saídas');
  outs.forEach((v, i) => compareValue(`saída ${i + 1}`, c.out[i], normalize(v), c.tol, !!c.szero));
}

for (const c of refs.casos) {
  test(c.id, { skip: c.skip ?? false }, () => runCase(c));
}

test('cobertura: cada função do escopo tem ao menos um caso', () => {
  const ids = new Set(refs.casos.map((c) => c.fn));
  const wanted = [
    'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
    'log10', 'log2', 'floor', 'ceil', 'fix', 'sign', 'rem', 'hypot', 'nthroot',
    'complexasin', 'complexacos', 'complexacosh', 'complexatanh', 'complexlog10', 'complexlog2',
    'fliplr', 'flipud', 'circshift', 'tril', 'triu', 'find', 'any', 'all', 'nnz', 'sort',
    'cumsum', 'cumprod', 'dot', 'cross', 'eps', 'isnan', 'isinf', 'isfinite', 'isequal', 'ismember',
  ];
  const missing = wanted.filter((f) => !ids.has(f));
  assert.deepEqual(missing, []);
});
