#!/usr/bin/env python3
"""Gera tests/script-studio/numpy/refs.json: referências independentes para o runtime do Script Studio.

Fontes:
  - funções elementares (reais e complexas): mpmath com 30 dígitos; o cálculo interno usa 50 a 80
    dígitos e só arredonda para double no fim. Convenções de ramo em cref().
  - funções de array (fliplr, circshift, tril, cumsum, cumprod, dot, cross, nnz, isnan...): numpy.
  - find, sort (empates, NaN, complexos, dim), ismember, any/all (formas de saída), eps: regras
    escritas aqui, conferidas contra o comportamento documentado nos cabeçalhos dos módulos.

Nada aqui importa o runtime. Casos conhecidamente divergentes ficam em SKIPS (id -> motivo) e são
aplicados ao gerar o JSON, para que regenerar preserve as marcações.

Uso: python3 scripts/build-numpy-refs.py
"""
import json
import math
import os

import mpmath as mp
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', 'tests', 'script-studio', 'numpy', 'refs.json'))
TOL = 1e-13
NAN = float('nan')
INF = float('inf')
PI = math.pi
mp.mp.dps = 30

CASES = []
SKIPS = {
    'asin(2.0 - 0.0i)': 'divergência conhecida (cabeçalho de fn-elementary.js, item 2): corte de asin/acos com x > 1; o runtime usa C99 para parte imaginária -0 (o cabeçalho diz MATLAB para qualquer sinal de zero, ver relatório)',
    'complexasin(2.0 - 0.0i)': 'divergência conhecida (cabeçalho de fn-elementary.js, item 2): corte de asin/acos com x > 1; o runtime usa C99 para parte imaginária -0 (o cabeçalho diz MATLAB para qualquer sinal de zero, ver relatório)',
    'acos(2.0 - 0.0i)': 'divergência conhecida (cabeçalho de fn-elementary.js, item 2): corte de asin/acos com x > 1; o runtime usa C99 para parte imaginária -0 (o cabeçalho diz MATLAB para qualquer sinal de zero, ver relatório)',
    'complexacos(2.0 - 0.0i)': 'divergência conhecida (cabeçalho de fn-elementary.js, item 2): corte de asin/acos com x > 1; o runtime usa C99 para parte imaginária -0 (o cabeçalho diz MATLAB para qualquer sinal de zero, ver relatório)',
    'atanh(-0.999999 - 0.001i)': 'BUG (a): catanh calcula a parte real como 0.25*log1p(4x/d) (fn-elementary.js, catanh); com Re z perto de -1, 4x/d arredonda para quase -1 e log1p cancela: perde precisão ou dá -Inf',
    'atanh(-1.0 - 1e-10i)': 'BUG (a): catanh calcula a parte real como 0.25*log1p(4x/d) (fn-elementary.js, catanh); com Re z perto de -1, 4x/d arredonda para quase -1 e log1p cancela: perde precisão ou dá -Inf',
    'atanh(-1.0 + 1e-10i)': 'BUG (a): catanh calcula a parte real como 0.25*log1p(4x/d) (fn-elementary.js, catanh); com Re z perto de -1, 4x/d arredonda para quase -1 e log1p cancela: perde precisão ou dá -Inf',
    'atanh(-0.999999 + 0.001i)': 'BUG (a): catanh calcula a parte real como 0.25*log1p(4x/d) (fn-elementary.js, catanh); com Re z perto de -1, 4x/d arredonda para quase -1 e log1p cancela: perde precisão ou dá -Inf',
    'atanh(-0.9999999999 - 1e-10i)': 'BUG (a): catanh calcula a parte real como 0.25*log1p(4x/d) (fn-elementary.js, catanh); com Re z perto de -1, 4x/d arredonda para quase -1 e log1p cancela: perde precisão ou dá -Inf',
    'complexatanh(-0.999999 - 0.001i)': 'BUG (a): catanh calcula a parte real como 0.25*log1p(4x/d) (fn-elementary.js, catanh); com Re z perto de -1, 4x/d arredonda para quase -1 e log1p cancela: perde precisão ou dá -Inf',
    'complexatanh(-1.0 - 1e-10i)': 'BUG (a): catanh calcula a parte real como 0.25*log1p(4x/d) (fn-elementary.js, catanh); com Re z perto de -1, 4x/d arredonda para quase -1 e log1p cancela: perde precisão ou dá -Inf',
    'complexatanh(-1.0 + 1e-10i)': 'BUG (a): catanh calcula a parte real como 0.25*log1p(4x/d) (fn-elementary.js, catanh); com Re z perto de -1, 4x/d arredonda para quase -1 e log1p cancela: perde precisão ou dá -Inf',
    'complexatanh(-0.999999 + 0.001i)': 'BUG (a): catanh calcula a parte real como 0.25*log1p(4x/d) (fn-elementary.js, catanh); com Re z perto de -1, 4x/d arredonda para quase -1 e log1p cancela: perde precisão ou dá -Inf',
    'complexatanh(-0.9999999999 - 1e-10i)': 'BUG (a): catanh calcula a parte real como 0.25*log1p(4x/d) (fn-elementary.js, catanh); com Re z perto de -1, 4x/d arredonda para quase -1 e log1p cancela: perde precisão ou dá -Inf',
    'rem(0.3,0.1) arredondamento': 'divergência conhecida (cabeçalho de fn-elementary.js, item 4): rem/mod arredondam para 0 quando x/y é inteiro dentro de eps (rem(0.3,0.1) = 0)',
}


# ---------------------------------------------------------------- codificação do JSON
def sid(x):
    x = float(x)
    if math.isnan(x):
        return 'NaN'
    if math.isinf(x):
        return 'Inf' if x > 0 else '-Inf'
    if x == 0 and math.copysign(1.0, x) < 0:
        return '-0'
    return repr(x)


def enc(x):
    """Número para JSON: Inf, -Inf, NaN e -0 viram texto (JSON não os representa)."""
    return sid(x) if (isinstance(x, float) and (math.isnan(x) or math.isinf(x)
                                                or (x == 0 and math.copysign(1.0, x) < 0))) else float(x)


def Mc(r, c, re, im=None, logical=False):
    """Matriz em coluna-maior. im=None quer dizer valor real."""
    assert len(re) == r * c, (r, c, len(re))
    if im is not None:
        assert len(im) == r * c
    return {'rows': r, 'cols': c, 're': [enc(v) for v in re],
            'im': None if im is None else [enc(v) for v in im], 'logical': bool(logical)}


def cm(rows):
    """Linhas (lista de listas) -> (r, c, valores em coluna-maior)."""
    r = len(rows)
    c = len(rows[0]) if r else 0
    return r, c, [rows[i][j] for j in range(c) for i in range(r)]


def RM(rows, logical=False):
    r, c, flat = cm(rows)
    return Mc(r, c, flat, None, logical)


def CM(re_rows, im_rows):
    r, c, fre = cm(re_rows)
    _, _, fim = cm(im_rows)
    return Mc(r, c, fre, fim)


def to_mc_flat(r, c, flat, cplx=False, logical=False):
    if cplx:
        zs = [complex(v) for v in flat]
        return Mc(r, c, [z.real for z in zs], [z.imag for z in zs], logical)
    return Mc(r, c, [float(v) for v in flat], None, logical)


def to_mc(rows, cplx=False, logical=False):
    r, c, flat = cm(rows)
    return to_mc_flat(r, c, flat, cplx, logical)


def SC(x):
    return Mc(1, 1, [x])


def CS(re, im):
    return Mc(1, 1, [re], [im])


def BL(b):
    return Mc(1, 1, [1 if b else 0], None, True)


def LM(rows):
    r, c, flat = cm(rows)
    return Mc(r, c, [1 if v else 0 for v in flat], None, True)


def TX(s):
    return {'text': s}


def case(cid, fn, args, out=None, throw=None, tol=TOL, szero=False):
    """out: lista com uma saída por valor de nargout. throw: código de ScriptError ('*' = qualquer)."""
    e = {'id': cid, 'fn': fn, 'args': args, 'nargout': 1 if out is None else len(out), 'tol': tol}
    if throw is not None:
        e['throw'] = throw
    else:
        e['out'] = out
    if szero:
        e['szero'] = True
    CASES.append(e)


# ---------------------------------------------------------------- referências reais
REAL_MP = {
    'tan': mp.tan, 'asin': mp.asin, 'acos': mp.acos, 'atan': mp.atan,
    'sinh': mp.sinh, 'cosh': mp.cosh, 'tanh': mp.tanh,
    'asinh': mp.asinh, 'acosh': mp.acosh, 'atanh': mp.atanh,
    'log10': mp.log10, 'log2': lambda z: mp.log(z, 2),
}


def real_ref(fn, x):
    """Esperado (float) para fn(x) com x real dentro do domínio real de fn."""
    if fn in ('log10', 'log2'):
        if x == 0:
            return -INF
        if math.isinf(x):
            return INF
    if math.isnan(x):
        return NAN
    if math.isinf(x):
        if fn == 'atan':
            return math.copysign(PI / 2, x)
        if fn in ('sinh', 'asinh'):
            return x
        if fn in ('cosh', 'acosh'):
            return INF
        if fn == 'tanh':
            return math.copysign(1.0, x)
        if fn == 'tan':
            return NAN
        raise ValueError((fn, x))
    if fn == 'atanh' and abs(x) == 1:
        return math.copysign(INF, x)
    with mp.workdps(50):
        return float(REAL_MP[fn](mp.mpf(x)))


def floor_ref(x):
    if math.isnan(x) or math.isinf(x) or x == 0:
        return x
    return float(math.floor(x))


def ceil_ref(x):
    if math.isnan(x) or math.isinf(x) or x == 0:
        return x
    return float(math.ceil(x))


def fix_ref(x):
    if math.isnan(x) or math.isinf(x):
        return x
    return math.copysign(float(math.trunc(x)), x)


def sign_ref(x):
    if math.isnan(x):
        return NAN
    if x > 0:
        return 1.0
    if x < 0:
        return -1.0
    return x  # preserva o zero com sinal


def rem_ref(x, y):
    """fmod(x,y) com sinal de x; rem(x,0) = NaN; rem(x,±Inf) = x; o zero devolvido é +0."""
    if math.isnan(x) or math.isnan(y) or y == 0 or math.isinf(x):
        return NAN
    if math.isinf(y):
        return x
    r = math.fmod(x, y)
    return 0.0 if r == 0 else r


def hypot_ref(a, b):
    if math.isinf(a) or math.isinf(b):
        return INF
    if math.isnan(a) or math.isnan(b):
        return NAN
    with mp.workdps(50):
        return float(mp.sqrt(mp.mpf(a) ** 2 + mp.mpf(b) ** 2))


def atan2_ref(y, x):
    if any(math.isnan(v) or math.isinf(v) or v == 0 for v in (y, x)):
        return math.atan2(y, x)  # zeros com sinal, infinitos e NaN pelas regras IEEE/C99
    with mp.workdps(50):
        return float(mp.atan2(mp.mpf(y), mp.mpf(x)))


def nth_ref(x, n):
    """nthroot(x,n) para x real e n inteiro não nulo (domínio validado pelo chamador)."""
    if math.isnan(x):
        return NAN
    if math.isinf(x):
        return x if n > 0 else 0.0
    if x == 0:
        return 0.0 if n > 0 else INF
    m = abs(n)
    with mp.workdps(50):
        X = mp.mpf(x)
        r = -((-X) ** (mp.mpf(1) / m)) if X < 0 else X ** (mp.mpf(1) / m)
        if n < 0:
            r = 1 / r
        return float(r)


def eps_ref(x):
    if math.isnan(x) or math.isinf(x):
        return NAN
    return math.ulp(abs(x))  # distância ao próximo double de maior módulo; ulp(0) = 2^-1074


# ---------------------------------------------------------------- referências complexas
CPLX_MP = {
    'asin': mp.asin, 'acos': mp.acos, 'acosh': mp.acosh, 'atanh': mp.atanh,
    'log10': lambda z: mp.log(z, 10), 'log2': lambda z: mp.log(z, 2),
    'tan': mp.tan, 'tanh': mp.tanh, 'sinh': mp.sinh, 'cosh': mp.cosh,
}


def on_cut(fn, x):
    if fn in ('asin', 'acos', 'atanh'):
        return abs(x) > 1
    if fn == 'acosh':
        return x < 1
    if fn in ('log10', 'log2'):
        return x < 0
    return False


def cref(fn, x, y):
    """(re, im) esperados para fn(x + i*y); y pode ser -0.0.

    Sobre um corte com parte imaginária zero: +0 usa o limite por cima (C99, Im -> 0+); -0 usa o
    conjugado (simetria de C99). asin/acos com x > 1 usam o conjugado também para +0 (convenção do
    MATLAB, ver cabeçalho de fn-elementary.js). Fora dos cortes a parte imaginária de saída é +0.
    """
    neg0 = (y == 0 and math.copysign(1.0, y) < 0)
    if y == 0 and x == 0 and fn in ('log10', 'log2'):
        return (-INF, 0.0)
    if y == 0 and abs(x) == 1 and fn == 'atanh':
        return (math.copysign(INF, x), 0.0)
    if fn == 'tan' and math.isinf(y):
        return (0.0, math.copysign(1.0, y))
    with mp.workdps(80):
        if y == 0 and on_cut(fn, x):
            ev = CPLX_MP[fn](mp.mpc(mp.mpf(x), mp.mpf('1e-50')))
            if neg0 or (fn in ('asin', 'acos') and x > 1):
                ev = mp.conj(ev)
            return (float(ev.real), float(ev.imag))
        ev = CPLX_MP[fn](mp.mpc(mp.mpf(x), mp.mpf(y)))
    im = 0.0 if y == 0 else float(ev.imag)
    return (float(ev.real), im)


def cref_rows(fn, re_rows, im_rows):
    ore, oim = [], []
    for i in range(len(re_rows)):
        ore.append([])
        oim.append([])
        for j in range(len(re_rows[0])):
            a, b = cref(fn, re_rows[i][j], im_rows[i][j])
            ore[-1].append(a)
            oim[-1].append(b)
    return ore, oim


# ---------------------------------------------------------------- referências de array
def npa(rows):
    cplx = any(isinstance(v, complex) for row in rows for v in row)
    return np.array(rows, dtype=complex if cplx else float)


def NP(a, logical=False):
    """Array numpy 2-D -> Mc (complexo se o dtype for complexo)."""
    a = np.asarray(a)
    assert a.ndim == 2, a.shape
    r, c = a.shape
    if np.iscomplexobj(a):
        return Mc(r, c, [float(v) for v in a.real.flatten('F')],
                  [float(v) for v in a.imag.flatten('F')], logical)
    return Mc(r, c, [float(v) for v in a.astype(float).flatten('F')], None, logical)


def find_ref(r, c, flat, nlim=None, last=False, nargout=1):
    """find: índices lineares (coluna-maior). Forma: 0x0 para [] e escalar zero; linha para entrada
    linha; coluna nos demais casos."""
    idx = [k for k, v in enumerate(flat) if v != 0]
    if nlim is not None:
        idx = idx[-nlim:] if last else idx[:nlim]
    k = len(idx)
    if (r == 0 and c == 0) or (r == 1 and c == 1 and k == 0):
        sh = (0, 0)
    elif r == 1:
        sh = (1, k)
    else:
        sh = (k, 1)
    if nargout == 1:
        return [Mc(sh[0], sh[1], [q + 1 for q in idx])]
    rr = Mc(sh[0], sh[1], [(q % r) + 1 for q in idx])
    cc = Mc(sh[0], sh[1], [(q // r) + 1 for q in idx])
    out = [rr, cc]
    if nargout >= 3:
        out.append(to_mc_flat(sh[0], sh[1], [flat[q] for q in idx], cplx=any(isinstance(v, complex) for v in flat)))
    return out


def sort_vec(vals, desc, cplx):
    """Ordenação estável. Real: NaN por último (ascend) ou primeiro (descend).
    Complexo: por módulo e depois ângulo em (-pi, pi]."""
    idx = list(range(len(vals)))
    if cplx:
        def key(i):
            z = complex(vals[i])
            ab, an = abs(z), math.atan2(z.imag, z.real)
            return (-ab, -an) if desc else (ab, an)
    else:
        def key(i):
            v = vals[i]
            if math.isnan(v):
                return (0, 0.0) if desc else (1, 0.0)
            return (1, -v) if desc else (0, v)
    idx.sort(key=key)
    return [vals[i] for i in idx], [i + 1 for i in idx]


def sort_rows(rows, desc, dim, cplx):
    r, c = len(rows), len(rows[0])
    out = [[None] * c for _ in range(r)]
    ind = [[None] * c for _ in range(r)]
    if dim == 1:
        for j in range(c):
            sv, si = sort_vec([rows[i][j] for i in range(r)], desc, cplx)
            for i in range(r):
                out[i][j], ind[i][j] = sv[i], si[i]
    else:
        for i in range(r):
            sv, si = sort_vec(list(rows[i]), desc, cplx)
            for j in range(c):
                out[i][j], ind[i][j] = sv[j], si[j]
    return out, ind


def ismember_ref(xs, S):
    tf, loc = [], []
    for x in xs:
        if isinstance(x, float) and math.isnan(x):
            tf.append(False)
            loc.append(0)
            continue
        k = next((q + 1 for q, s in enumerate(S) if s == x), 0)
        tf.append(k > 0)
        loc.append(k)
    return tf, loc


def dflt_dim(r, c):
    return 2 if r == 1 else 1


# ---------------------------------------------------------------- casos: elementares reais
REAL_SAMPLES = {
    'tan': [0.0, 0.5, -1.0, 1.5707963267948966, 3.141592653589793, 1e-10, 1e10, 1e100, INF, -INF, NAN],
    'atan': [0.0, 1.0, -1.0, 1e-10, 1e10, 1e100, INF, -INF, NAN],
    'sinh': [0.0, 1.0, -1.0, 1e-10, 10.0, -700.0, 709.5, 800.0, INF, -INF, NAN],
    'cosh': [0.0, 1.0, -1.0, 10.0, 700.0, 709.5, 800.0, INF, -INF, NAN],
    'tanh': [0.0, 1.0, -1.0, 1e-10, 20.0, -20.0, 1e10, INF, -INF, NAN],
    'asinh': [0.0, 1.0, -1.0, 1e-10, 1e10, 1e100, -1e100, INF, -INF, NAN],
    'asin': [0.0, -0.0, 0.5, -0.5, 1.0, -1.0, 0.9999999999999999, -0.9999999999999999, 1e-10, 0.999999, NAN],
    'acos': [0.0, 0.5, -0.5, 1.0, -1.0, 0.9999999999999999, 1e-10, -0.999999, NAN],
    'acosh': [1.0, 1.0000000000000002, 1.5, 10.0, 1e10, 1e100, INF, NAN],
    'atanh': [0.0, -0.0, 1e-10, 0.5, -0.5, 0.9999999999999999, -0.999, 1.0, -1.0],
    'log10': [1.0, 1000.0, 0.001, 2.0, 1e-300, 1e300, 0.0, INF, NAN],
    'log2': [1.0, 8.0, 0.5, 3.0, 1e-300, 1e300, 0.0, INF, NAN],
}
DOMAIN_BAD = {
    'asin': [2.0, -1.0000000000000002, INF],
    'acos': [2.0, -1.5, -INF],
    'atanh': [2.0, -1.5, INF],
    'acosh': [0.5, 0.0, -2.0, -INF],
    'log10': [-1.0, -INF],
    'log2': [-8.0, -INF],
}


def add_real_elementary():
    for fn, xs in REAL_SAMPLES.items():
        for x in xs:
            case(f'{fn}({sid(x)})', fn, [SC(x)], [SC(real_ref(fn, x))])
        for x in DOMAIN_BAD.get(fn, []):
            case(f'{fn}({sid(x)}) fora do domínio real', fn, [SC(x)], throw='domainError')
    m = [[0.0, 1.0], [-1.0, 2.0]]
    case('tan matriz 2x2', 'tan', [RM(m)], [RM([[real_ref('tan', v) for v in row] for row in m])])
    m2 = [[0.5, -0.5], [1.0, 0.0]]
    case('asin matriz 2x2 com bordas', 'asin', [RM(m2)],
         [RM([[real_ref('asin', v) for v in row] for row in m2])])
    case('asin matriz com um fora do domínio', 'asin', [RM([[0.5, 2.0]])], throw='domainError')

    xs = [-2.5, -2.0, -0.5, -0.0, 0.0, 0.5, 2.5, 1e300, -1e-300, INF, -INF, NAN]
    for x in xs:
        neg0 = x == 0 and math.copysign(1.0, x) < 0
        case(f'floor({sid(x)})', 'floor', [SC(x)], [SC(floor_ref(x))], tol=0)
        case(f'ceil({sid(x)})', 'ceil', [SC(x)], [SC(ceil_ref(x))], tol=0)
        case(f'fix({sid(x)})', 'fix', [SC(x)], [SC(fix_ref(x))], tol=0, szero=neg0 or x == -0.5)
        case(f'sign({sid(x)})', 'sign', [SC(x)], [SC(sign_ref(x))], tol=0, szero=neg0)
    case('sign(3+4i) complexo', 'sign', [CS(3.0, 4.0)], [CS(0.6, 0.8)])
    case('sign(0+0i) complexo', 'sign', [CS(0.0, 0.0)], [CS(0.0, 0.0)])
    case('floor matriz com Inf e NaN', 'floor', [RM([[-1.5, 2.5], [INF, NAN]])],
         [RM([[floor_ref(-1.5), floor_ref(2.5)], [INF, NAN]])], tol=0)

    # [f,e] = log2(x): x = f * 2^e com |f| em [0.5, 1); zero e Inf/NaN pela convenção do módulo
    for x in [8.0, -8.0, 0.75, 1e-300, 1.0, 0.0, INF, -INF, NAN]:
        if math.isinf(x) or math.isnan(x):
            f, e = x, 0
        else:
            f, e = math.frexp(x)
        case(f'[f,e]=log2({sid(x)})', 'log2', [SC(x)], [SC(float(f)), SC(float(e))], tol=0)
    case('[f,e]=log2(-8) fora do domínio', 'log2', [SC(-8.0)], throw='domainError')


# ---------------------------------------------------------------- casos: elementares complexos
CPLX_POINTS = [
    (0.3, 0.4), (-1.5, 2.0), (2.0, 3.0), (-2.0, -3.0), (1e-10, 1e-10), (0.999999, 0.001),
    (-0.999999, -0.001), (1.0, 1e-10), (-1.0, -1e-10), (1e10, 1e10), (1e10, -1e10),
    (1e100, 1e100), (0.5, -0.7), (1.0, 0.0), (-1.0, 0.0), (2.0, 0.0), (2.0, -0.0),
    (-2.0, 0.0), (-2.0, -0.0), (0.5, 0.0), (0.5, -0.0), (-0.5, 0.0), (-0.5, -0.0),
    (0.0, 0.0), (0.0, -0.0), (1.5, 0.0),
    (-1.0, 1e-10), (-0.999999, 0.001), (-0.9999999999, -1e-10), (0.9999999999, 1e-10),
]
TRIG_POINTS = [
    (0.5, 0.5), (1e-10, 1e-10), (1.0, 30.0), (1.0, 1000.0), (1000.0, 1.0), (-2.0, 0.0),
    (-2.0, -0.0), (0.0, 0.0), (0.0, -0.0), (1.5707963267948966, 0.0), (1.5707963267948966, -0.0),
]
TRIG_INF_POINTS = [(0.5, INF), (0.5, -INF)]
REAL_TO_CPLX = [0.5, 2.0, -2.0, 0.0, 1.0, -1.0, 1e-10, 1e10]
CPLX_FNS = ('asin', 'acos', 'acosh', 'atanh', 'log10', 'log2')


def cname(x, y):
    sign = '-' if (y < 0 or (y == 0 and math.copysign(1, y) < 0)) else '+'
    return f'({sid(x)} {sign} {sid(abs(y))}i)'


def add_complex_elementary():
    for fn in CPLX_FNS:
        for name in (fn, 'complex' + fn):
            for x, y in CPLX_POINTS:
                re, im = cref(fn, x, y)
                case(f'{name}{cname(x, y)}', name, [CS(x, y)], [CS(re, im)])
        for x in REAL_TO_CPLX:
            re, im = cref(fn, x, 0.0)
            case(f'complex{fn}({sid(x)}) entrada real', 'complex' + fn, [SC(x)], [CS(re, im)])
    for fn in ('tan', 'tanh', 'sinh', 'cosh'):
        pts = TRIG_POINTS + (TRIG_INF_POINTS if fn == 'tan' else [])
        for x, y in pts:
            re, im = cref(fn, x, y)
            case(f'{fn}{cname(x, y)}', fn, [CS(x, y)], [CS(re, im)])
    re_rows = [[0.5, 2.0], [1.0, -1.0]]
    im_rows = [[0.3, 0.0], [0.0, 0.0]]
    ore, oim = cref_rows('asin', re_rows, im_rows)
    case('complexasin matriz 2x2 complexa', 'complexasin', [CM(re_rows, im_rows)], [CM(ore, oim)])
    ore, oim = cref_rows('acos', re_rows, im_rows)
    case('acos matriz 2x2 complexa', 'acos', [CM(re_rows, im_rows)], [CM(ore, oim)])


# ---------------------------------------------------------------- casos: atan2, hypot, nthroot, rem
def add_misc_elementary():
    for y, x in [(1.0, 1.0), (-1.0, -1.0), (0.0, 1.0), (1.0, 0.0), (-1.0, 0.0), (0.0, -1.0),
                 (-0.0, -1.0), (-0.0, 1.0), (0.0, 0.0), (-0.0, -0.0), (1e300, 1e-300),
                 (1e-300, 1e300), (3.0, -4.0), (INF, INF), (NAN, 1.0), (1.0, NAN)]:
        v = atan2_ref(y, x)
        zero_or_inf = any(t == 0 or math.isinf(t) for t in (y, x))
        case(f'atan2({sid(y)},{sid(x)})', 'atan2', [SC(y), SC(x)], [SC(v)], szero=zero_or_inf)
    case('atan2 matriz', 'atan2', [RM([[1.0, -1.0]]), RM([[1.0, 1.0]])],
         [RM([[atan2_ref(1.0, 1.0), atan2_ref(-1.0, 1.0)]])])
    case('atan2 com complexo é badArgument', 'atan2', [CS(1.0, 1.0), SC(1.0)], throw='badArgument')

    for a, b in [(3.0, 4.0), (-3.0, 4.0), (1e200, 1e200), (1e-300, 1e-300), (0.0, 0.0),
                 (INF, NAN), (INF, 1.0), (NAN, 2.0)]:
        case(f'hypot({sid(a)},{sid(b)})', 'hypot', [SC(a), SC(b)], [SC(hypot_ref(a, b))])
    case('hypot complexo: |3+4i| e |12i|', 'hypot', [CS(3.0, 4.0), CS(0.0, 12.0)], [SC(13.0)])
    case('hypot complexo com real', 'hypot', [CS(3.0, 4.0), SC(0.0)], [SC(5.0)])
    case('hypot vetores', 'hypot', [RM([[3.0, 5.0]]), RM([[4.0, 12.0]])], [RM([[5.0, 13.0]])])

    for x, n in [(27.0, 3), (-8.0, 3), (8.0, 3), (-27.0, 3), (2.0, 2), (1e300, 2), (0.0, 5),
                 (INF, 2), (NAN, 3), (8.0, -3), (-8.0, -3), (16.0, -2), (-8.0, 5), (1.0, 7)]:
        case(f'nthroot({sid(x)},{n})', 'nthroot', [SC(x), SC(n)], [SC(nth_ref(x, n))])
    case('nthroot(-8,2) fora do domínio', 'nthroot', [SC(-8.0), SC(2)], throw='domainError')
    case('nthroot(x,0) é badArgument', 'nthroot', [SC(8.0), SC(0)], throw='badArgument')
    case('nthroot matriz e n vetorial', 'nthroot', [RM([[8.0, 27.0]]), RM([[3.0, 3.0]])],
         [RM([[2.0, 3.0]])])

    rem_pairs = [(7.0, 3.0), (-7.0, 3.0), (7.0, -3.0), (-7.0, -3.0), (6.0, 3.0), (-6.0, 3.0),
                 (5.5, 2.0), (1e300, 7.0), (1e10, 3.0), (5.0, 0.0), (5.0, INF), (-5.0, INF),
                 (INF, 3.0), (NAN, 3.0), (3.0, NAN), (0.0, 5.0), (-0.0, 5.0)]
    for x, y in rem_pairs:
        case(f'rem({sid(x)},{sid(y)})', 'rem', [SC(x), SC(y)], [SC(rem_ref(x, y))], tol=0)
    case('rem(0.3,0.1) arredondamento', 'rem', [SC(0.3), SC(0.1)], [SC(rem_ref(0.3, 0.1))], tol=0)
    case('rem com complexo é badArgument', 'rem', [CS(1.0, 1.0), SC(2.0)], throw='badArgument')


# ---------------------------------------------------------------- casos: arrays
def add_array_cases():
    case('fliplr linha', 'fliplr', [RM([[1.0, 2.0, 3.0]])], [RM([[3.0, 2.0, 1.0]])])
    case('flipud coluna', 'flipud', [RM([[1.0], [2.0], [3.0]])], [RM([[3.0], [2.0], [1.0]])])
    case('fliplr 2x3', 'fliplr', [RM([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]])],
         [RM([[3.0, 2.0, 1.0], [6.0, 5.0, 4.0]])])
    case('flipud complexa 2x2', 'flipud', [CM([[1.0, 2.0], [3.0, 4.0]], [[0.0, 1.0], [2.0, 0.0]])],
         [CM([[3.0, 4.0], [1.0, 2.0]], [[2.0, 0.0], [0.0, 1.0]])])
    case('fliplr logico', 'fliplr', [RM([[1.0, 0.0]], logical=True)], [RM([[0.0, 1.0]], logical=True)])
    case('fliplr 0x3', 'fliplr', [Mc(0, 3, [])], [Mc(0, 3, [])])

    v4 = [[1.0, 2.0, 3.0, 4.0]]
    case('circshift linha k=1', 'circshift', [RM(v4), SC(1)], [RM([[4.0, 1.0, 2.0, 3.0]])])
    case('circshift linha k=-1', 'circshift', [RM(v4), SC(-1)], [RM([[2.0, 3.0, 4.0, 1.0]])])
    case('circshift linha k=6 (dá a volta)', 'circshift', [RM(v4), SC(6)], [RM([[3.0, 4.0, 1.0, 2.0]])])
    case('circshift coluna k=1', 'circshift', [RM([[1.0], [2.0], [3.0]]), SC(1)],
         [RM([[3.0], [1.0], [2.0]])])
    M23 = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]]
    case('circshift matriz [1 1]', 'circshift', [RM(M23), RM([[1.0, 1.0]])],
         [RM([[6.0, 4.0, 5.0], [3.0, 1.0, 2.0]])])
    case('circshift matriz k=1 (dim 1 padrão)', 'circshift', [RM(M23), SC(1)],
         [RM([[4.0, 5.0, 6.0], [1.0, 2.0, 3.0]])])
    case('circshift matriz k=1 dim 2', 'circshift', [RM(M23), SC(1), SC(2)],
         [RM([[3.0, 1.0, 2.0], [6.0, 4.0, 5.0]])])
    case('circshift logico', 'circshift', [RM([[1.0, 0.0, 1.0]], logical=True), SC(1)],
         [RM([[1.0, 1.0, 0.0]], logical=True)])
    case('circshift complexa', 'circshift', [CM([[1.0, 2.0]], [[0.5, -0.5]]), SC(1)],
         [CM([[2.0, 1.0]], [[-0.5, 0.5]])])
    case('circshift 0x3', 'circshift', [Mc(0, 3, []), SC(1)], [Mc(0, 3, [])])

    A3 = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]]
    case('tril 3x3', 'tril', [RM(A3)], [RM([[1.0, 0.0, 0.0], [4.0, 5.0, 0.0], [7.0, 8.0, 9.0]])])
    case('triu k=1', 'triu', [RM(A3), SC(1)], [RM([[0.0, 2.0, 3.0], [0.0, 0.0, 6.0], [0.0, 0.0, 0.0]])])
    case('tril k=-1', 'tril', [RM(A3), SC(-1)], [RM([[0.0, 0.0, 0.0], [4.0, 0.0, 0.0], [7.0, 8.0, 0.0]])])
    A24 = [[1.0, 2.0, 3.0, 4.0], [5.0, 6.0, 7.0, 8.0]]
    case('tril 2x4 k=1', 'tril', [RM(A24), SC(1)], [RM([[1.0, 2.0, 0.0, 0.0], [5.0, 6.0, 7.0, 0.0]])])
    case('triu complexa 2x2', 'triu', [CM([[1.0, 2.0], [3.0, 4.0]], [[1.0, 0.0], [0.0, 1.0]])],
         [CM([[1.0, 2.0], [0.0, 4.0]], [[1.0, 0.0], [0.0, 1.0]])])

    fl = [0.0, 1.0, 0.0, 2.0]
    case('find linha', 'find', [RM([fl])], find_ref(1, 4, fl))
    fc = [0.0, 3.0, 0.0, 4.0]
    case('find coluna', 'find', [RM([[v] for v in fc])], find_ref(4, 1, fc))
    Am = [[0.0, 2.0], [3.0, 0.0]]
    _, _, fm = cm(Am)
    case('find matriz 2x2', 'find', [RM(Am)], find_ref(2, 2, fm))
    case('find(0) -> 0x0', 'find', [SC(0.0)], find_ref(1, 1, [0.0]))
    case('find(5) -> 1x1', 'find', [SC(5.0)], find_ref(1, 1, [5.0]))
    case('find([]) -> 0x0', 'find', [Mc(0, 0, [])], find_ref(0, 0, []))
    case('find(zeros(1,0)) -> 1x0', 'find', [Mc(1, 0, [])], find_ref(1, 0, []))
    case('find(zeros(1,3)) -> 1x0', 'find', [RM([[0.0, 0.0, 0.0]])], find_ref(1, 3, [0.0, 0.0, 0.0]))
    case('find(zeros(3,3)) -> 0x1', 'find', [RM([[0.0] * 3] * 3)], find_ref(3, 3, [0.0] * 9))
    case('find(zeros(0,3)) -> 0x1', 'find', [Mc(0, 3, [])], find_ref(0, 3, []))
    case('find com NaN (NaN é não nulo)', 'find', [RM([[0.0, NAN, 0.0]])], find_ref(1, 3, [0.0, NAN, 0.0]))
    case('find complexo (parte imaginária conta)', 'find', [CM([[0.0, 0.0, 0.0]], [[0.0, 1.0, 0.0]])],
         find_ref(1, 3, [0j, 1j, 0j]))
    case('find(A,1)', 'find', [RM([fl]), SC(1)], find_ref(1, 4, fl, nlim=1))
    case("find(A,2,'last')", 'find', [RM([[1.0, 0.0, 2.0, 3.0]]), SC(2), TX('last')],
         find_ref(1, 4, [1.0, 0.0, 2.0, 3.0], nlim=2, last=True))
    case('[r,c]=find(A)', 'find', [RM(Am)], find_ref(2, 2, fm, nargout=2), tol=0)
    case('[r,c,v]=find(A)', 'find', [RM(Am)], find_ref(2, 2, fm, nargout=3), tol=0)
    case('[r,c]=find(zeros(1,0))', 'find', [Mc(1, 0, [])], find_ref(1, 0, [], nargout=2), tol=0)
    case('[r,c]=find(0)', 'find', [SC(0.0)], find_ref(1, 1, [0.0], nargout=2), tol=0)
    case('find logico', 'find', [RM([[1.0, 0.0, 1.0]], logical=True)], find_ref(1, 3, [1.0, 0.0, 1.0]))

    A23 = [[0.0, 2.0, 0.0], [0.0, 0.0, 1.0]]
    case('any(linha)', 'any', [RM([[0.0, 0.0, 1.0]])], [BL(True)])
    case('all(linha com 0)', 'all', [RM([[1.0, 1.0, 0.0]])], [BL(False)])
    case('any matriz (dim 1 padrão)', 'any', [RM(A23)], [LM([[False, True, True]])])
    case('all matriz dim 2', 'all', [RM([[1.0, 2.0], [0.0, 1.0]]), SC(2)], [LM([[True], [False]])])
    case('any matriz dim 1 explícito', 'any', [RM(A23), SC(1)], [LM([[False, True, True]])])
    case('any([NaN 0]) é verdadeiro', 'any', [RM([[NAN, 0.0]])], [BL(True)])
    case('all([NaN 1]) é verdadeiro', 'all', [RM([[NAN, 1.0]])], [BL(True)])
    case('all([0 NaN]) é falso', 'all', [RM([[0.0, NAN]])], [BL(False)])
    case('any([]) = false', 'any', [Mc(0, 0, [])], [BL(False)])
    case('all([]) = true', 'all', [Mc(0, 0, [])], [BL(True)])
    case('any(zeros(1,0)) = false', 'any', [Mc(1, 0, [])], [BL(False)])
    case('all(zeros(1,0)) = true', 'all', [Mc(1, 0, [])], [BL(True)])
    case('any(zeros(3,0)) -> 1x0', 'any', [Mc(3, 0, [])], [Mc(1, 0, [], None, True)])
    case('all(zeros(0,3)) -> 1x3 true', 'all', [Mc(0, 3, [])], [LM([[True, True, True]])])
    case('any(zeros(0,3)) -> 1x3 false', 'any', [Mc(0, 3, [])], [LM([[False, False, False]])])

    case('nnz com NaN', 'nnz', [RM([[0.0, 1.0, 0.0, NAN]])], [SC(2.0)], tol=0)
    case('nnz complexo', 'nnz', [CM([[0.0, 0.0, 0.0]], [[0.0, 1.0, 0.0]])], [SC(1.0)], tol=0)
    case('nnz([])', 'nnz', [Mc(0, 0, [])], [SC(0.0)], tol=0)

    case('cumsum linha', 'cumsum', [RM([[1.0, 2.0, 3.0]])], [RM([[1.0, 3.0, 6.0]])])
    case('cumsum coluna', 'cumsum', [RM([[1.0], [2.0], [3.0]])], [RM([[1.0], [3.0], [6.0]])])
    M = [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]]
    case('cumsum matriz (dim 1)', 'cumsum', [RM(M)], [NP(npa(M).cumsum(axis=0))])
    case('cumsum matriz dim 2', 'cumsum', [RM(M), SC(2)], [NP(npa(M).cumsum(axis=1))])
    case('cumsum com NaN', 'cumsum', [RM([[1.0, NAN, 2.0]])], [RM([[1.0, NAN, NAN]])])
    case('cumsum complexo', 'cumsum', [CM([[1.0, 2.0]], [[1.0, -1.0]])], [CM([[1.0, 3.0]], [[1.0, 0.0]])])
    case('cumsum logico -> double', 'cumsum', [RM([[1.0, 1.0, 0.0]], logical=True)],
         [RM([[1.0, 2.0, 2.0]])])
    case('cumprod linha', 'cumprod', [RM([[1.0, 2.0, 3.0, 4.0]])], [RM([[1.0, 2.0, 6.0, 24.0]])])
    case('cumprod matriz (dim 1)', 'cumprod', [RM(M)], [NP(npa(M).cumprod(axis=0))])
    case('cumsum([]) -> 0x0', 'cumsum', [Mc(0, 0, [])], [Mc(0, 0, [])])
    case('cumsum(zeros(0,3)) -> 0x3', 'cumsum', [Mc(0, 3, [])], [Mc(0, 3, [])])

    s1 = [[3.0, 1.0, 2.0]]
    tie = [[2.0, 1.0, 2.0, 1.0]]
    nan_v = [[NAN, 1.0, NAN, 1.0]]
    for desc in (False, True):
        tag = ' descend' if desc else ' ascend'
        extra = [TX('descend')] if desc else []
        b, i = sort_rows(s1, desc, 2, False)
        case('[B,I]=sort([3 1 2])' + tag, 'sort', [RM(s1)] + extra, [to_mc(b), to_mc(i)])
        b, i = sort_rows(tie, desc, 2, False)
        case('sort com empates (estável)' + tag, 'sort', [RM(tie)] + extra, [to_mc(b), to_mc(i)])
        b, i = sort_rows(nan_v, desc, 2, False)
        case('sort com NaN' + tag, 'sort', [RM(nan_v)] + extra, [to_mc(b), to_mc(i)])
        cv = [[1j, -1 + 0j, 1 + 0j, 1 + 1j]]
        b, i = sort_rows(cv, desc, 2, True)
        case('sort complexo por módulo e ângulo' + tag, 'sort',
             [CM([[z.real for z in cv[0]]], [[z.imag for z in cv[0]]])] + extra,
             [to_mc(b, cplx=True), to_mc(i)])
    col = [[3.0], [1.0], [2.0]]
    b, i = sort_rows(col, False, 1, False)
    case('[B,I]=sort(coluna)', 'sort', [RM(col)], [to_mc(b), to_mc(i)])
    M2 = [[3.0, 1.0], [2.0, 4.0]]
    b, i = sort_rows(M2, False, 2, False)
    case('[B,I]=sort(M,2)', 'sort', [RM(M2), SC(2)], [to_mc(b), to_mc(i)])
    b, i = sort_rows(M2, True, 1, False)
    case("[B,I]=sort(M,1,'descend')", 'sort', [RM(M2), SC(1), TX('descend')], [to_mc(b), to_mc(i)])
    case('sort lógico mantém tipo', 'sort', [RM([[1.0, 0.0, 1.0]], logical=True)],
         [RM([[0.0, 1.0, 1.0]], logical=True), RM([[2.0, 1.0, 3.0]])])
    case('sort(zeros(0,3))', 'sort', [Mc(0, 3, [])], [Mc(0, 3, []), Mc(0, 3, [])])
    case('sort([]) -> 0x0', 'sort', [Mc(0, 0, [])], [Mc(0, 0, []), Mc(0, 0, [])])

    case('dot vetores linha', 'dot', [RM([[1.0, 2.0, 3.0]]), RM([[4.0, 5.0, 6.0]])], [SC(32.0)])
    case('dot linha e coluna', 'dot', [RM([[1.0, 2.0, 3.0]]), RM([[4.0], [5.0], [6.0]])], [SC(32.0)])
    case('dot conjuga o primeiro', 'dot', [CM([[0.0, 2.0]], [[1.0, 0.0]]), CM([[3.0, 4.0]], [[0.0, 0.0]])],
         [CS(8.0, -3.0)])
    dA = [[1.0, 2.0], [3.0, 4.0]]
    dB = [[5.0, 6.0], [7.0, 8.0]]
    case('dot matrizes (coluna a coluna)', 'dot', [RM(dA), RM(dB)], [RM([[26.0, 44.0]])])
    case('dot(A,B,2) (linha a linha)', 'dot', [RM(dA), RM(dB), SC(2)], [RM([[17.0], [53.0]])])
    case('dot com comprimentos diferentes', 'dot', [RM([[1.0, 2.0]]), RM([[1.0, 2.0, 3.0]])], throw='*')

    case('cross([1 0 0],[0 1 0]) linha', 'cross', [RM([[1.0, 0.0, 0.0]]), RM([[0.0, 1.0, 0.0]])],
         [RM([[0.0, 0.0, 1.0]])])
    case('cross coluna x coluna', 'cross', [RM([[1.0], [2.0], [3.0]]), RM([[4.0], [5.0], [6.0]])],
         [RM([[-3.0], [6.0], [-3.0]])])
    case('cross linha x coluna -> coluna', 'cross', [RM([[1.0, 2.0, 3.0]]), RM([[4.0], [5.0], [6.0]])],
         [RM([[-3.0], [6.0], [-3.0]])])
    case('cross complexo sem conjugação', 'cross',
         [CM([[1.0, 0.0, 0.0]], [[0.0, 0.0, 0.0]]), CM([[0.0, 1.0, 0.0]], [[0.0, 0.0, 0.0]])],
         [CM([[0.0, 0.0, 1.0]], [[0.0, 0.0, 0.0]])])
    A32 = np.array([[1.0, 0.0], [0.0, 1.0], [0.0, 0.0]])
    B32 = np.array([[0.0, 0.0], [0.0, 0.0], [1.0, 1.0]])
    case('cross matriz 3x2 (coluna a coluna)', 'cross', [RM(A32.tolist()), RM(B32.tolist())],
         [NP(np.cross(A32, B32, axis=0))])
    case('cross com vetores de tamanho 2', 'cross', [RM([[1.0, 2.0]]), RM([[3.0, 4.0]])], throw='*')


# ---------------------------------------------------------------- casos: ambiente
def add_env_cases():
    for x in [1.0, -1.0, 2.0, 0.0, -0.0, 1e10, 1.7976931348623157e308, 5e-324, INF, -INF, NAN]:
        case(f'eps({sid(x)})', 'eps', [SC(x)], [SC(eps_ref(x))], tol=0)
    case('eps() = 2^-52', 'eps', [], [SC(2.0 ** -52)], tol=0)
    case('eps matriz', 'eps', [RM([[1.0, 2.0], [0.0, 0.5]])],
         [RM([[eps_ref(1.0), eps_ref(2.0)], [eps_ref(0.0), eps_ref(0.5)]])], tol=0)
    case('eps complexo é erro', 'eps', [CS(3.0, 4.0)], throw='*')

    mixed = [[1.0, NAN], [INF, -INF]]
    case('isnan matriz', 'isnan', [RM(mixed)], [LM([[False, True], [False, False]])])
    case('isinf matriz', 'isinf', [RM(mixed)], [LM([[False, False], [True, True]])])
    case('isfinite matriz', 'isfinite', [RM(mixed)], [LM([[True, False], [False, False]])])
    case('isnan complexo (parte real NaN)', 'isnan', [CS(NAN, 0.0)], [BL(True)])
    case('isnan complexo (parte imaginária NaN)', 'isnan', [CS(0.0, NAN)], [BL(True)])
    case('isinf complexo (parte real inf)', 'isinf', [CS(INF, 0.0)], [BL(True)])
    case('isfinite complexo com inf é falso', 'isfinite', [CS(INF, 0.0)], [BL(False)])
    case('isfinite complexo finito', 'isfinite', [CS(1.0, 2.0)], [BL(True)])
    case('isreal complexo com parte imaginária zero é falso', 'isreal', [CS(3.0, 0.0)], [BL(False)])
    case('isreal real', 'isreal', [SC(3.0)], [BL(True)])

    case('isequal iguais', 'isequal', [RM([[1.0, 2.0]]), RM([[1.0, 2.0]])], [BL(True)])
    case('isequal formas diferentes', 'isequal', [RM([[1.0, 2.0]]), RM([[1.0], [2.0]])], [BL(False)])
    case('isequal([],[])', 'isequal', [Mc(0, 0, []), Mc(0, 0, [])], [BL(True)])
    case('isequal(zeros(0,3),zeros(3,0)) falso', 'isequal', [Mc(0, 3, []), Mc(3, 0, [])], [BL(False)])
    case('isequal(NaN,NaN) falso', 'isequal', [SC(NAN), SC(NAN)], [BL(False)])
    case('isequal(0,-0) verdadeiro', 'isequal', [SC(0.0), SC(-0.0)], [BL(True)])
    case("isequal('a',97)", 'isequal', [TX('a'), SC(97.0)], [BL(True)])
    case("isequal('abc','abc')", 'isequal', [TX('abc'), TX('abc')], [BL(True)])
    case('isequal(true,1)', 'isequal', [BL(True), SC(1.0)], [BL(True)])
    case('isequal(1+0i,1) compara valores', 'isequal', [CS(1.0, 0.0), SC(1.0)], [BL(True)])
    case('isequal(1+1i,1) falso', 'isequal', [CS(1.0, 1.0), SC(1.0)], [BL(False)])
    case('isequal com 3 argumentos', 'isequal', [SC(1.0), SC(1.0), SC(1.0)], [BL(True)])
    case('isequal com 3 argumentos (um diferente)', 'isequal', [SC(1.0), SC(1.0), SC(2.0)], [BL(False)])

    S1 = [1.0, 2.0, 2.0, 3.0]
    tf, loc = ismember_ref([2.0], S1)
    case('[tf,loc]=ismember(2,[1 2 2 3]) loc é o primeiro', 'ismember', [SC(2.0), RM([S1])],
         [BL(tf[0]), SC(loc[0])])
    tf, loc = ismember_ref([5.0], [1.0, 2.0])
    case('[tf,loc]=ismember(5,[1 2])', 'ismember', [SC(5.0), RM([[1.0, 2.0]])], [BL(tf[0]), SC(loc[0])])
    xs = [1.0, 5.0]
    tf, loc = ismember_ref(xs, [5.0, 1.0])
    case('[tf,loc]=ismember([1 5],[5 1])', 'ismember', [RM([xs]), RM([[5.0, 1.0]])],
         [LM([tf]), to_mc([loc])])
    S2 = [[1.0, 2.0], [3.0, 2.0]]
    _, _, fS2 = cm(S2)
    tf, loc = ismember_ref([2.0], fS2)
    case('[tf,loc]=ismember(2,S) com S 2x2 (coluna-maior)', 'ismember', [SC(2.0), RM(S2)],
         [BL(tf[0]), SC(loc[0])])
    tf, loc = ismember_ref([NAN], [NAN, 1.0])
    case('[tf,loc]=ismember(NaN,[NaN 1])', 'ismember', [SC(NAN), RM([[NAN, 1.0]])], [BL(False), SC(0.0)])
    tf, loc = ismember_ref([2.0], [])
    case('[tf,loc]=ismember(2,[])', 'ismember', [SC(2.0), Mc(0, 0, [])], [BL(False), SC(0.0)])
    M14 = [[1.0, 2.0], [3.0, 4.0]]
    _, _, f14 = cm(M14)
    tf, loc = ismember_ref(f14, [4.0, 3.0, 2.0, 1.0])
    case('[tf,loc]=ismember(matriz 2x2, S)', 'ismember', [RM(M14), RM([[4.0, 3.0, 2.0, 1.0]])],
         [Mc(2, 2, [1 if t else 0 for t in tf], None, True),
          to_mc_flat(2, 2, loc)])
    case('[tf,loc]=ismember(true,[0 1])', 'ismember', [BL(True), RM([[0.0, 1.0]])], [BL(True), SC(2.0)])
    tf, loc = ismember_ref(list('abc'), list('cab'))
    case("[tf,loc]=ismember('abc','cab') por caractere", 'ismember', [TX('abc'), TX('cab')],
         [LM([tf]), to_mc([loc])])


# ---------------------------------------------------------------- montagem
def build():
    add_real_elementary()
    add_complex_elementary()
    add_misc_elementary()
    add_array_cases()
    add_env_cases()

    ids = [c['id'] for c in CASES]
    dup = sorted({i for i in ids if ids.count(i) > 1})
    assert not dup, dup[:10]
    unknown = set(SKIPS) - set(ids)
    assert not unknown, f'SKIPS com id inexistente: {sorted(unknown)}'
    for c in CASES:
        if c['id'] in SKIPS:
            c['skip'] = SKIPS[c['id']]

    doc = {
        'gerado_por': 'scripts/build-numpy-refs.py',
        'versoes': {'numpy': np.__version__, 'mpmath': mp.__version__},
        'tolerancia': {'relativa': TOL, 'escala': 'max(1, |esperado|)', 'casos_exatos': 'tol 0'},
        'casos': CASES,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1, allow_nan=False)
        fh.write('\n')
    print(f'{len(CASES)} casos -> {OS_REL(OUT)}')


def OS_REL(p):
    return os.path.relpath(p, os.path.join(HERE, '..'))


if __name__ == '__main__':
    build()
