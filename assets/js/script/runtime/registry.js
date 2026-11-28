// Function Registry do Script Studio (fase 2): funções P1 escritas à mão, com metadados.
// Módulo ESM puro. Referência: docs/SCRIPT-STUDIO.md seções 6.1, 6.2, 7 e 7.1.
//
// Formato de uma entrada (todas congeladas):
//   name      nome da função;
//   aliases   outros nomes aceitos por lookup/callFunction (ex.: realsqrt → sqrt);
//   fn        fn(args, nargout) → ARRAY de saídas (convenção única: sempre array, mesmo com 1 saída).
//             args é um array de valores do runtime; nargout ≥ 1 (callFunction passa max(1, nargout));
//             fn devolve pelo menos nargout saídas, todas canônicas (canon()). Não altera os argumentos;
//   minIn, maxIn   aridade de entrada (maxIn = Infinity quando sem limite);
//   maxOut    número máximo de saídas (Infinity para `size`);
//   retClass  classe do retorno com entrada REAL, tabela da seção 6.1:
//             'alwaysReal' | 'realToReal' | 'complexVariant' | 'alwaysComplex';
//   onComplex o que acontece com entrada complexa: 'sameAsInput' (complexo → complexo),
//             'real' (resultado real), 'complex' (resultado sempre complexo), 'error', 'n/a';
//   retKind   classe do valor devolvido: 'double' | 'logical' | 'sameAsInput';
//   pure      true se não tem efeitos (permite avaliação em tempo de compilação);
//   doc, example   texto curto em pt-BR e um exemplo.
// Tipo do resultado depende só dos tipos dos argumentos, nunca dos valores (requisito 2).
//
// API: lookup(name) → entrada ou null; callFunction(name, args, nargout = 1) → array de saídas
// (tamanho max(1, nargout)), com validação de aridade (undefinedFunction, tooFewInputs,
// tooManyInputs, tooManyOutputs); names() lista os nomes.
//
// Divergências deliberadas em relação ao Octave 8.4 / MATLAB (verificado com octave-cli):
//  1. sqrt/log de real negativo é erro `domainError` (seção 8), não complexo; use complexsqrt/complexlog.
//     log(0) = -Inf é permitido. Entrada complexa dá saída complexa (nunca volta a real).
//  2. max/min de lógico ou texto devolvem double (o Octave devolve lógico em max(true,false)); o
//     tipo é sempre double para a inferência.
//  3. max/min complexos comparam por abs e, em empate, por ângulo em (-π, π] (documentação do MATLAB).
//     min(-1+0i, 1) dá 1 aqui; o Octave dá -1 nesse caso de empate.
//  4. Sem opções 'all', 'omitnan', vecdim, 'like' ou classes inteiras; só 2-D (terceira dimensão ≠ 1
//     em zeros/ones/eye/repmat dá `tooManyDims`). `dim` > 2 devolve o próprio argumento (como o MATLAB).
//  5. linspace só aceita extremos escalares reais; n é truncado (floor) e n < 1 dá 1×0. Com extremo infinito
//     os extremos saem exatos e o meio usa a fórmula simples (linspace(-Inf,Inf,3) dá NaN no meio; o Octave dá 0).
//  6. mod só é definida para reais (complexo é erro badArgument). Usa o algoritmo do Octave: mod(x,0) = x,
//     mod(x, y não inteiro) arredonda a 0 quando x/y é inteiro dentro de eps, e y infinito dá NaN
//     (o MATLAB dá x; seguimos o Octave).
//  7. Texto vira códigos de caractere nas funções numéricas (abs('a') = 97); repmat preserva texto.
//  8. As rotinas complexas escalares reutilizam complex.js (exp, sqrt) quando as componentes são finitas;
//     com Inf/NaN, que complex.js rejeita, usam fórmulas próprias. sin, cos e log são próprias
//     (complex.js não tem), com Math.sinh/cosh/hypot/atan2.
//  9. max/min: NaN é ignorado; coluna toda NaN dá NaN com índice 1. Reduzir uma dimensão vazia dá
//     tamanho 0 nessa dimensão (max(zeros(0,3)) é 0×3) e sum/prod/mean dão 0, 1 e NaN.
//     sum([]) = 0, prod([]) = 1, mean([]) = NaN (0×0 sem dim dá escalar), como no Octave.

import { fail } from './errors.js';
import {
  makeMatrix, canon, isMatrix, toMatrix, toRealScalar, classOf, describe, sizeOf, numelOf, limits,
} from './value.js';
import { linspace as coreLinspace } from '../../core/numeric.js';
import { power as opPower, complexpower as opComplexPower } from './ops.js';
import { exp as coreExp, sqrt as coreSqrt } from '../../core/complex.js';

// ---- utilidades --------------------------------------------------------------------------------

/** Matriz numérica (double/lógico/texto) a partir do argumento; senão typeError. Não copia matrizes. */
function numeric(v, fname) {
  const c = classOf(v);
  if (c === 'double' || c === 'logical' || c === 'char') return toMatrix(v);
  return fail('typeError', { op: fname, type: describe(v) });
}

const build = (rows, cols, re, im = null) => canon(makeMatrix(rows, cols, re, im));
const bad = (name, detail) => fail('badArgument', { name, detail });

function dimValue(x, fname) {
  if (!Number.isInteger(x)) return bad(fname, 'as dimensões devem ser inteiros (NaN, Inf e frações não são aceitos).');
  return x < 0 ? 0 : x;
}

/** Interpreta (), (n), (m,n), ([m n]) e (m,n,1,...) como [linhas, colunas]; mais de 2 dimensões é erro. */
function parseDims(args, fname) {
  const checkArg = (v) => {
    if (typeof v === 'string') return bad(fname, 'argumentos de tipo ("like", "int32", ...) ainda não são suportados.');
    return v;
  };
  if (args.length === 0) return [1, 1];
  if (args.length === 1) {
    const a = checkArg(args[0]);
    if (isMatrix(a) && a.rows * a.cols !== 1) {
      if (a.im || !(a.rows === 1 || a.cols === 1 || a.rows * a.cols === 0)) return bad(fname, 'o vetor de dimensões deve ser um vetor real.');
      const n = a.re.length;
      if (n === 0) return [0, 0];
      const d = Array.from(a.re, (x) => dimValue(x, fname));
      for (let k = 2; k < n; k++) if (d[k] !== 1) fail('tooManyDims');
      return [d[0], d[1]];
    }
    const n = dimValue(toRealScalar(a, 'dimensão'), fname);
    return [n, n];
  }
  const d = args.map((a) => dimValue(toRealScalar(checkArg(a), 'dimensão'), fname));
  for (let k = 2; k < d.length; k++) if (d[k] !== 1) fail('tooManyDims');
  return [d[0], d[1]];
}

/** Argumento `dim`: inteiro positivo escalar real. */
function dimArg(v, fname) {
  const d = toRealScalar(v, 'dim');
  if (!Number.isInteger(d) || d < 1) return bad(fname, 'dim deve ser um inteiro positivo.');
  return d;
}

const defaultDim = (M) => (M.rows !== 1 ? 1 : M.cols !== 1 ? 2 : 1);

const isEmptyArg = (v) => isMatrix(v) && v.rows === 0 && v.cols === 0;

// ---- construção e forma ------------------------------------------------------------------------

function fill(value) {
  return (args, nargout, fname) => {
    const [r, c] = parseDims(args, fname);
    const m = makeMatrix(r, c);
    if (value !== 0) m.re.fill(value);
    return [canon(m)];
  };
}

function eye(args) {
  const [r, c] = parseDims(args, 'eye');
  const m = makeMatrix(r, c);
  for (let k = 0; k < Math.min(r, c); k++) m.re[k * r + k] = 1;
  return [canon(m)];
}

function size(args, nargout) {
  const [r, c] = sizeOf(args[0]);
  if (args.length === 2) {
    if (nargout > 1) fail('tooManyOutputs', { name: 'size', max: 1 });
    const D = numeric(args[1], 'size');
    if (D.im) return bad('size', 'dim deve ser um inteiro positivo.');
    const out = Float64Array.from(D.re, (d) => {
      if (!Number.isInteger(d) || d < 1) bad('size', 'dim deve ser um inteiro positivo.');
      return d === 1 ? r : d === 2 ? c : 1;
    });
    return [build(1, out.length, out)];
  }
  if (nargout <= 1) return [build(1, 2, Float64Array.of(r, c))];
  const outs = [r, c];
  while (outs.length < nargout) outs.push(1);
  return outs;
}

function linspace(args) {
  const a = toRealScalar(args[0], 'a');
  const b = toRealScalar(args[1], 'b');
  let n = args.length > 2 ? toRealScalar(args[2], 'n') : 100;
  if (Number.isNaN(n)) return bad('linspace', 'n não pode ser NaN.');
  n = Math.floor(n);
  if (n < 1) return [makeMatrix(1, 0)];
  const m = makeMatrix(1, n); // verifica o limite de tamanho antes de calcular
  if (Number.isFinite(a) && Number.isFinite(b)) {
    m.re.set(coreLinspace(a, b, n));
  } else if (n === 1) {
    m.re[0] = b;
  } else {
    for (let i = 1; i < n - 1; i++) m.re[i] = a + (b - a) * i / (n - 1);
    m.re[0] = a;
    m.re[n - 1] = b;
  }
  return [canon(m)];
}

function repmat(args) {
  const A = args[0];
  const [m, n] = parseDims(args.slice(1), 'repmat');
  if (typeof A === 'string') {
    if (A.length === 0 || m === 0 || n === 0) return [''];
    if (m > 1) fail('charRows');
    if (A.length * n > limits.maxElements) fail('matrixTooLarge', { n: A.length * n, mb: Math.round((A.length * n * 8) / 1e6), limit: limits.maxElements });
    return [A.repeat(n)];
  }
  const M = numeric(A, 'repmat');
  const rows = M.rows * m;
  const cols = M.cols * n;
  const out = makeMatrix(rows, cols, null, M.im ? new Float64Array(rows * cols) : null, M.logical);
  for (let jb = 0; jb < n; jb++) {
    for (let j = 0; j < M.cols; j++) {
      const src = j * M.rows;
      for (let ib = 0; ib < m; ib++) {
        const dst = (jb * M.cols + j) * rows + ib * M.rows;
        for (let i = 0; i < M.rows; i++) {
          out.re[dst + i] = M.re[src + i];
          if (M.im) out.im[dst + i] = M.im[src + i];
        }
      }
    }
  }
  return [canon(out)];
}

// ---- funções elementares -----------------------------------------------------------------------

const EPS = 2.220446049250313e-16;
const o = { re: 0, im: 0 }; // saída reutilizável dos núcleos complexos (nunca vaza para fora deste módulo)

function csqrt(a, b, out) {
  if (Number.isFinite(a) && Number.isFinite(b) && Math.max(Math.abs(a), Math.abs(b)) > 1e300) {
    // Perto do limite do double, |z| estoura: reescala por 4^k (exato) e desfaz no fim.
    csqrt(a / 4, b / 4, out);
    out.re *= 2; out.im *= 2;
    return;
  }
  if (Number.isFinite(a) && Number.isFinite(b)) {
    const z = coreSqrt({ re: a, im: b });
    out.re = z.re;
    out.im = a < 0 && Object.is(b, -0) && z.im > 0 ? -z.im : z.im;
  } else if (b === Infinity || b === -Infinity) {
    out.re = Infinity; out.im = b;
  } else if (Number.isNaN(a) || Number.isNaN(b)) {
    out.re = NaN; out.im = NaN;
  } else if (a === Infinity) {
    out.re = Infinity; out.im = b < 0 || Object.is(b, -0) ? -0 : 0;
  } else { // a = -Inf
    out.re = 0; out.im = b < 0 || Object.is(b, -0) ? -Infinity : Infinity;
  }
}

function cexp(a, b, out) {
  if (Number.isFinite(a) && Number.isFinite(b)) {
    const z = coreExp({ re: a, im: b });
    out.re = z.re; out.im = z.im;
  } else {
    const m = Math.exp(a);
    if (b === 0) { out.re = m; out.im = b; } else if (Number.isFinite(b)) { out.re = m * Math.cos(b); out.im = m * Math.sin(b); } else { out.re = NaN; out.im = NaN; }
  }
}

function clog(a, b, out) {
  const h = Math.hypot(a, b);
  if (h > 0.7 && h < 1.4) {
    // Perto de |z| = 1, log|z| = ½·log1p((x−1)(x+1) + y²), com x a maior componente: evita o cancelamento
    // de log(hypot) (log(1 + 1e-9i) tem parte real 5e-19, não 0).
    const x = Math.max(Math.abs(a), Math.abs(b)), y = Math.min(Math.abs(a), Math.abs(b));
    out.re = 0.5 * Math.log1p((x - 1) * (x + 1) + y * y);
  } else out.re = Math.log(h);
  out.im = Math.atan2(b, a);
}

function csin(a, b, out) {
  out.re = Math.sin(a) * Math.cosh(b);
  out.im = Math.cos(a) * Math.sinh(b);
}

function ccos(a, b, out) {
  out.re = Math.cos(a) * Math.cosh(b);
  out.im = -Math.sin(a) * Math.sinh(b);
}

const roundHalfAway = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));

/**
 * Aplica uma função elemento a elemento.
 * spec.real(x, idx) → número (idx: índice linear 1-based, 0 para escalar), entrada real;
 * spec.cplx(a, b, out) → escreve out.re/out.im; spec.cplxReal(a, b) → número (complexo → real);
 * spec.forceComplex: saída sempre complexa (complexsqrt, complexlog).
 */
function unary(fname, v, spec) {
  if (typeof v === 'number' && !spec.forceComplex) return spec.real(v, 0);
  const M = numeric(v, fname);
  const n = M.rows * M.cols;
  if (M.im && spec.cplxReal) {
    const re = new Float64Array(n);
    for (let k = 0; k < n; k++) re[k] = spec.cplxReal(M.re[k], M.im[k]);
    return build(M.rows, M.cols, re);
  }
  if (M.im || spec.forceComplex) {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      spec.cplx(M.re[k], M.im ? M.im[k] : 0, o);
      re[k] = o.re; im[k] = o.im;
    }
    return build(M.rows, M.cols, re, im);
  }
  const re = new Float64Array(n);
  const idxOf = n === 1 ? () => 0 : (k) => k + 1;
  for (let k = 0; k < n; k++) re[k] = spec.real(M.re[k], idxOf(k));
  return build(M.rows, M.cols, re);
}

const domain = (what, suggestion) => (x, idx) => fail('domainError', { what, index: idx, value: x, suggestion });

const SPECS = {
  abs: { real: Math.abs, cplxReal: Math.hypot },
  sqrt: {
    real: (x, idx) => (x < 0 ? domain('Raiz quadrada de número negativo', 'complexsqrt(x)')(x, idx) : Math.sqrt(x)),
    cplx: csqrt,
  },
  complexsqrt: { forceComplex: true, cplx: csqrt },
  exp: { real: Math.exp, cplx: cexp },
  log: {
    real: (x, idx) => (x < 0 ? domain('Logaritmo de número negativo', 'complexlog(x)')(x, idx) : Math.log(x)),
    cplx: clog,
  },
  complexlog: { forceComplex: true, cplx: clog },
  sin: { real: Math.sin, cplx: csin },
  cos: { real: Math.cos, cplx: ccos },
  real: { real: (x) => x, cplxReal: (a) => a },
  imag: { real: () => 0, cplxReal: (a, b) => b },
  conj: { real: (x) => x, cplx: (a, b, out) => { out.re = a; out.im = -b; } },
  angle: { real: (x) => (x < 0 ? Math.PI : Number.isNaN(x) ? NaN : 0), cplxReal: (a, b) => Math.atan2(b, a) },
  round: { real: roundHalfAway, cplx: (a, b, out) => { out.re = roundHalfAway(a); out.im = roundHalfAway(b); } },
};

const elementary = (name) => (args) => [unary(name, args[0], SPECS[name])];

/** Resto com o sinal do divisor, como o mod do Octave (liboctave). */
function modScalar(x, y) {
  if (y === 0) return x;
  const q = x / y;
  let r;
  const nq = Math.floor(q + 0.5);
  if (Math.floor(y + 0.5) !== y && Math.abs((q - nq) / nq) < EPS) {
    r = 0;
  } else {
    r = x - y * Math.floor(q);
  }
  if (x !== y && !Number.isNaN(r)) r = Math.abs(r) * (y < 0 ? -1 : 1);
  return r;
}

// ---- broadcasting de dois argumentos -----------------------------------------------------------

function zip(A, B, fname, complexOut, kernel) {
  const dim = (a, b) => (a === b ? a : a === 1 ? b : b === 1 ? a : -1);
  const rows = dim(A.rows, B.rows);
  const cols = dim(A.cols, B.cols);
  if (rows < 0 || cols < 0) fail('dimMismatch', { op: fname, r1: A.rows, c1: A.cols, r2: B.rows, c2: B.cols });
  const out = makeMatrix(rows, cols, null, complexOut ? new Float64Array(rows * cols) : null);
  let k = 0;
  for (let j = 0; j < cols; j++) {
    const ja = A.cols === 1 ? 0 : j * A.rows;
    const jb = B.cols === 1 ? 0 : j * B.rows;
    for (let i = 0; i < rows; i++, k++) {
      const ka = ja + (A.rows === 1 ? 0 : i);
      const kb = jb + (B.rows === 1 ? 0 : i);
      kernel(ka, kb, k, out);
    }
  }
  return canon(out);
}

function mod(args) {
  const [a, b] = args;
  if (typeof a === 'number' && typeof b === 'number') return [modScalar(a, b)];
  const A = numeric(a, 'mod');
  const B = numeric(b, 'mod');
  if (A.im || B.im) return bad('mod', 'não é definida para argumentos complexos.');
  return [zip(A, B, 'mod', false, (ka, kb, k, out) => { out.re[k] = modScalar(A.re[ka], B.re[kb]); })];
}

// ---- reduções ----------------------------------------------------------------------------------

/** sum, prod e mean por dimensão. */
function fold(kind, args) {
  const fname = kind;
  const M = numeric(args[0], fname);
  const explicit = args.length > 1;
  const dim = explicit ? dimArg(args[1], fname) : defaultDim(M);
  const init = kind === 'prod' ? 1 : kind === 'mean' ? NaN : 0;
  if (!explicit && M.rows === 0 && M.cols === 0) {
    return build(1, 1, Float64Array.of(init), M.im ? new Float64Array(1) : null);
  }
  if (dim > 2) {
    return build(M.rows, M.cols, M.re.slice(), M.im ? M.im.slice() : null);
  }
  const outR = dim === 1 ? 1 : M.rows;
  const outC = dim === 1 ? M.cols : 1;
  const count = dim === 1 ? M.rows : M.cols;
  const slices = dim === 1 ? M.cols : M.rows;
  const re = new Float64Array(outR * outC);
  const im = M.im ? new Float64Array(outR * outC) : null;
  for (let s = 0; s < slices; s++) {
    const offset = dim === 1 ? s * M.rows : s;
    const step = dim === 1 ? 1 : M.rows;
    let ar = kind === 'prod' ? 1 : 0;
    let ai = 0;
    for (let p = 0; p < count; p++) {
      const x = M.re[offset + p * step];
      const y = M.im ? M.im[offset + p * step] : 0;
      if (kind === 'prod') {
        if (M.im) { const t = ar * x - ai * y; ai = ar * y + ai * x; ar = t; } else ar *= x;
      } else { ar += x; ai += y; }
    }
    if (kind === 'mean') { ar /= count; ai /= count; }
    re[s] = ar;
    if (im) im[s] = ai;
  }
  return build(outR, outC, re, im);
}

/** Maior (isMax) ou menor elemento; NaN ignorado; complexos por abs e depois ângulo. */
function extremum(M, dim, isMax, wantIdx) {
  if (dim > 2) {
    const copy = build(M.rows, M.cols, M.re.slice(), M.im ? M.im.slice() : null);
    return [copy, wantIdx ? build(M.rows, M.cols, new Float64Array(M.rows * M.cols).fill(1)) : null];
  }
  const count = dim === 1 ? M.rows : M.cols;
  const slices = dim === 1 ? M.cols : M.rows;
  const outR = dim === 1 ? (count === 0 ? 0 : 1) : M.rows;
  const outC = dim === 1 ? M.cols : (count === 0 ? 0 : 1);
  const n = outR * outC;
  const re = new Float64Array(n);
  const im = M.im ? new Float64Array(n) : null;
  const idx = wantIdx ? new Float64Array(n) : null;
  const better = M.im ? complexBetter(M, isMax) : (x, y) => (isMax ? M.re[x] > M.re[y] : M.re[x] < M.re[y]);
  const isNaNAt = M.im ? (k) => Number.isNaN(M.re[k]) || Number.isNaN(M.im[k]) : (k) => Number.isNaN(M.re[k]);
  if (count > 0) {
    for (let s = 0; s < slices; s++) {
      const offset = dim === 1 ? s * M.rows : s;
      const step = dim === 1 ? 1 : M.rows;
      let best = -1;
      let bestP = 0;
      for (let p = 0; p < count; p++) {
        const k = offset + p * step;
        if (isNaNAt(k)) continue;
        if (best < 0 || better(k, best)) { best = k; bestP = p; }
      }
      if (best < 0) { best = offset; bestP = 0; }
      re[s] = M.re[best];
      if (im) im[s] = M.im[best];
      if (idx) idx[s] = bestP + 1;
    }
  }
  return [build(outR, outC, re, im), idx ? build(outR, outC, idx) : null];
}

function complexBetter(M, isMax) {
  return (x, y) => {
    const ax = Math.hypot(M.re[x], M.im[x]);
    const ay = Math.hypot(M.re[y], M.im[y]);
    if (ax !== ay) return isMax ? ax > ay : ax < ay;
    const gx = Math.atan2(M.im[x], M.re[x]);
    const gy = Math.atan2(M.im[y], M.re[y]);
    return isMax ? gx > gy : gx < gy;
  };
}

function pairwiseExtremum(A, B, fname, isMax) {
  const cplx = !!(A.im || B.im);
  const take = (ka, kb) => { // true se B vence A
    const ar = A.re[ka], ai = A.im ? A.im[ka] : 0;
    const br = B.re[kb], bi = B.im ? B.im[kb] : 0;
    const aN = Number.isNaN(ar) || Number.isNaN(ai);
    const bN = Number.isNaN(br) || Number.isNaN(bi);
    if (aN) return !bN;
    if (bN) return false;
    if (!cplx) return isMax ? br > ar : br < ar;
    const ma = Math.hypot(ar, ai), mb = Math.hypot(br, bi);
    if (ma !== mb) return isMax ? mb > ma : mb < ma;
    const ga = Math.atan2(ai, ar), gb = Math.atan2(bi, br);
    return isMax ? gb > ga : gb < ga;
  };
  return zip(A, B, fname, cplx, (ka, kb, k, out) => {
    const useB = take(ka, kb);
    out.re[k] = useB ? B.re[kb] : A.re[ka];
    if (cplx) out.im[k] = useB ? (B.im ? B.im[kb] : 0) : (A.im ? A.im[ka] : 0);
  });
}

function minmax(isMax) {
  const fname = isMax ? 'max' : 'min';
  return (args, nargout) => {
    const A = numeric(args[0], fname);
    if (args.length === 2) {
      if (nargout > 1) fail('tooManyOutputs', { name: fname, max: 1 });
      return [pairwiseExtremum(A, numeric(args[1], fname), fname, isMax)];
    }
    if (args.length === 3 && !isEmptyArg(args[1])) {
      return bad(fname, 'com três argumentos, o segundo deve ser [] (use max(A, [], dim)).');
    }
    const dim = args.length === 3 ? dimArg(args[2], fname) : defaultDim(A);
    const [val, idx] = extremum(A, dim, isMax, nargout > 1);
    return nargout > 1 ? [val, idx] : [val];
  };
}

// ---- tabela ------------------------------------------------------------------------------------

const ENTRY_DEFAULTS = {
  aliases: [], minIn: 1, maxIn: 1, maxOut: 1, retClass: 'alwaysReal', onComplex: 'sameAsInput',
  retKind: 'double', pure: true,
};

const entry = (e) => Object.freeze({ ...ENTRY_DEFAULTS, ...e, aliases: Object.freeze([...(e.aliases || [])]) });

const shapeCtor = (name, doc, example, fn) => entry({
  name, fn: (args, nargout) => fn(args, nargout, name), minIn: 0, maxIn: Infinity, onComplex: 'n/a', doc, example,
});

const ENTRIES = [
  shapeCtor('zeros', 'Matriz de zeros: zeros(n), zeros(m,n) ou zeros([m n]).', 'zeros(2,3)', fill(0)),
  shapeCtor('ones', 'Matriz de uns: ones(n), ones(m,n) ou ones([m n]).', 'ones(2,3)', fill(1)),
  shapeCtor('eye', 'Matriz identidade: eye(n), eye(m,n) ou eye([m n]).', 'eye(3)', (a) => eye(a)),
  entry({
    name: 'size', fn: size, maxIn: 2, maxOut: Infinity, onComplex: 'real', retKind: 'double',
    doc: 'Tamanho: size(A) dá [linhas colunas]; size(A,k) dá uma dimensão; [r,c] = size(A).', example: '[r, c] = size(A)',
  }),
  entry({ name: 'numel', fn: (a) => [numelOf(a[0])], onComplex: 'real', doc: 'Número de elementos.', example: 'numel(zeros(3,4))' }),
  entry({
    name: 'length', fn: (a) => { const [r, c] = sizeOf(a[0]); return [r === 0 || c === 0 ? 0 : Math.max(r, c)]; },
    onComplex: 'real', doc: 'Maior dimensão (0 se vazio).', example: 'length([1 2 3])',
  }),
  entry({
    name: 'isempty', fn: (a) => [numelOf(a[0]) === 0], onComplex: 'real', retKind: 'logical',
    doc: 'Verdadeiro se o valor não tem elementos.', example: 'isempty([])',
  }),
  entry({
    name: 'linspace', fn: linspace, minIn: 2, maxIn: 3, onComplex: 'error',
    doc: 'n pontos igualmente espaçados de a até b (n = 100 por padrão).', example: 'linspace(0, 1, 5)',
  }),
  entry({
    name: 'repmat', fn: repmat, minIn: 2, maxIn: Infinity, retKind: 'sameAsInput',
    doc: 'Repete a matriz: repmat(A, m, n) ou repmat(A, [m n]).', example: 'repmat([1 2], 2, 3)',
  }),
  entry({ name: 'abs', fn: elementary('abs'), onComplex: 'real', doc: 'Valor absoluto (módulo, se complexo). Sempre real.', example: 'abs(3+4i)' }),
  entry({
    name: 'sqrt', fn: elementary('sqrt'), aliases: ['realsqrt'], retClass: 'realToReal',
    doc: 'Raiz quadrada. Real negativo é erro (use complexsqrt); complexo dá complexo.', example: 'sqrt(16)',
  }),
  entry({
    name: 'complexsqrt', fn: elementary('complexsqrt'), retClass: 'complexVariant', onComplex: 'complex',
    doc: 'Raiz quadrada com resultado sempre complexo.', example: 'complexsqrt(-4)',
  }),
  entry({ name: 'exp', fn: elementary('exp'), doc: 'Exponencial elemento a elemento.', example: 'exp(1)' }),
  entry({
    name: 'log', fn: elementary('log'), aliases: ['reallog'], retClass: 'realToReal',
    doc: 'Logaritmo natural. Real negativo é erro (use complexlog); log(0) = -Inf.', example: 'log(10)',
  }),
  entry({
    name: 'complexlog', fn: elementary('complexlog'), retClass: 'complexVariant', onComplex: 'complex',
    doc: 'Logaritmo natural com resultado sempre complexo.', example: 'complexlog(-1)',
  }),
  entry({
    name: 'power', fn: (a) => [opPower(a[0], a[1])], aliases: ['realpow'], minIn: 2, maxIn: 2, retClass: 'realToReal',
    doc: 'Potência elemento a elemento (a.^b). Base negativa com expoente não inteiro é erro (use complexpower).', example: 'power(2, 10)',
  }),
  entry({
    name: 'complexpower', fn: (a) => [opComplexPower(a[0], a[1])], aliases: ['complexpow'], minIn: 2, maxIn: 2,
    retClass: 'complexVariant', onComplex: 'complex',
    doc: 'Potência elemento a elemento com resultado sempre complexo.', example: 'complexpower(-8, 1/3)',
  }),
  entry({ name: 'sin', fn: elementary('sin'), doc: 'Seno (radianos).', example: 'sin(pi/2)' }),
  entry({ name: 'cos', fn: elementary('cos'), doc: 'Cosseno (radianos).', example: 'cos(0)' }),
  entry({ name: 'real', fn: elementary('real'), onComplex: 'real', doc: 'Parte real.', example: 'real(3+4i)' }),
  entry({ name: 'imag', fn: elementary('imag'), onComplex: 'real', doc: 'Parte imaginária.', example: 'imag(3+4i)' }),
  entry({ name: 'conj', fn: elementary('conj'), doc: 'Complexo conjugado.', example: 'conj(3+4i)' }),
  entry({ name: 'angle', fn: elementary('angle'), onComplex: 'real', doc: 'Argumento em radianos, em (-π, π].', example: 'angle(-1)' }),
  entry({ name: 'round', fn: elementary('round'), doc: 'Arredonda para o inteiro mais próximo; metades se afastam de zero.', example: 'round(-2.5)' }),
  entry({
    name: 'mod', fn: mod, minIn: 2, maxIn: 2, onComplex: 'error',
    doc: 'Resto da divisão com o sinal do divisor; mod(x, 0) = x.', example: 'mod(-1, 3)',
  }),
  entry({
    name: 'sum', fn: (a) => [fold('sum', a)], maxIn: 2, minIn: 1,
    doc: 'Soma por coluna (ou ao longo de dim).', example: 'sum([1 2; 3 4], 2)',
  }),
  entry({
    name: 'prod', fn: (a) => [fold('prod', a)], maxIn: 2,
    doc: 'Produto por coluna (ou ao longo de dim).', example: 'prod([1 2 3 4])',
  }),
  entry({
    name: 'mean', fn: (a) => [fold('mean', a)], maxIn: 2,
    doc: 'Média por coluna (ou ao longo de dim); mean([]) = NaN.', example: 'mean([1 2; 3 4])',
  }),
  entry({
    name: 'max', fn: minmax(true), maxIn: 3, maxOut: 2,
    doc: 'Máximo: max(A), [m,i] = max(A), max(A,[],dim) e max(A,B) com broadcasting. NaN é ignorado.', example: '[m, i] = max([3 9 2])',
  }),
  entry({
    name: 'min', fn: minmax(false), maxIn: 3, maxOut: 2,
    doc: 'Mínimo: min(A), [m,i] = min(A), min(A,[],dim) e min(A,B) com broadcasting. NaN é ignorado.', example: '[m, i] = min([3 9 2])',
  }),
];

export const registry = new Map();
for (const e of ENTRIES) {
  registry.set(e.name, e);
  for (const a of e.aliases) registry.set(a, e);
}

export const names = () => ENTRIES.map((e) => e.name);

export function lookup(name) {
  return registry.get(name) || null;
}

/** Chama uma função do registro validando a aridade. Devolve array com max(1, nargout) saídas. */
export function callFunction(name, args, nargout = 1) {
  const e = lookup(name);
  if (!e) return fail('undefinedFunction', { name });
  if (args.length < e.minIn) fail('tooFewInputs', { name: e.name, min: e.minIn });
  if (args.length > e.maxIn) fail('tooManyInputs', { name: e.name, max: e.maxIn });
  const want = Math.max(1, nargout);
  if (want > e.maxOut) fail('tooManyOutputs', { name: e.name, max: e.maxOut });
  const res = e.fn(args, want);
  const outs = Array.isArray(res) ? res : [res];
  return outs.slice(0, want);
}
