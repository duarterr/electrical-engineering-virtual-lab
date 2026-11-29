// Gráficos automáticos (fase 7): funções do registro que, no MATLAB, desenham quando chamadas SEM argumentos de saída
// (bode, step, impulse, lsim, initial, margin, nyquist, nichols, pzmap, rlocus, freqz, hist). `drawAuto(nome, args)` calcula os dados
// com a própria função do registro e desenha por figures.js. Chamado por rt.callStmt (translate/support.js).
// Estilo MATLAB: títulos e rótulos em inglês (como o MATLAB); a interface da página é que é traduzida.

import { fail } from './errors.js';
import { lookup, callFunction } from './registry.js';
import { toMatrix } from './value.js';
import * as F from './figures.js';

const col = (v) => { const M = toMatrix(v); return Array.from(M.re); };
const colIm = (v) => { const M = toMatrix(v); return M.im ? Array.from(M.im) : new Array(M.re.length).fill(0); };
const db = (a) => a.map((m) => 20 * Math.log10(m));

function unwrapDeg(ph) {
  const out = []; let off = 0;
  for (let i = 0; i < ph.length; i++) {
    if (i > 0) { const d = ph[i] - ph[i - 1]; if (d > 180) off -= 360 * Math.ceil((d - 180) / 360); else if (d < -180) off += 360 * Math.ceil((-d - 180) / 360); }
    out.push(ph[i] + off);
  }
  return out;
}

const line = (x, y, o = {}) => F.addSeries({ kind: 'line', x, y, ...o });
function frame(title, xl, yl) { F.setTitle(title); F.setXLabel(xl); F.setYLabel(yl); F.setGrid('on'); }

/** Nova figura-padrão do MATLAB: usa a figura atual e a substitui (hold off). */
function fresh() { F.clf(); F.setHold('on'); }
const sub = (m, n, p) => { F.subplot(m, n, [p]); F.setHold('on'); };

function bodeLike(args, name, withMargin) {
  const ng = name === 'margin' ? 1 : args.length;
  const [mag, ph, w] = callFunction('bode', args.slice(0, ng), 3);
  fresh();
  const wv = col(w);
  sub(2, 1, 1);
  line(wv, db(col(mag)));
  F.setScale('log', null);
  frame('Bode Diagram', '', 'Magnitude (dB)');
  sub(2, 1, 2);
  line(wv, col(ph));
  F.setScale('log', null);
  frame('', 'Frequency (rad/s)', 'Phase (deg)');
  if (withMargin) {
    const [gm, pm, wcg, wcp] = callFunction('margin', args, 4);
    const g = (v) => (typeof v === 'number' ? v : toMatrix(v).re[0]);
    const fmt = (v) => (Number.isFinite(v) ? v.toPrecision(3) : 'Inf');
    sub(2, 1, 1);
    line([wv[0], wv[wv.length - 1]], [0, 0], { color: '#808080', lineStyle: '--' });
    F.setTitle(`Bode Diagram  Gm = ${Number.isFinite(g(gm)) ? fmt(20 * Math.log10(g(gm))) : 'Inf'} dB (at ${fmt(g(wcg))} rad/s), Pm = ${fmt(g(pm))} deg (at ${fmt(g(wcp))} rad/s)`);
    sub(2, 1, 2);
    line([wv[0], wv[wv.length - 1]], [-180, -180], { color: '#808080', lineStyle: '--' });
  }
}

function timeResp(name, args) {
  const [y, t] = callFunction(name, args, 2);
  const sys = args[0];
  const discrete = sys && sys.type === 'sys' && sys.Ts > 0;
  const T = toMatrix(y); const tv = col(t);
  fresh();
  const title = { step: 'Step Response', impulse: 'Impulse Response', lsim: 'Linear Simulation Results', initial: 'Initial Condition Results' }[name];
  for (let j = 0; j < T.cols; j++) {
    F.addSeries({ kind: discrete ? 'stairs' : 'line', shape: discrete ? 'hv' : null, x: tv, y: Array.from(T.re.subarray(j * T.rows, (j + 1) * T.rows)) });
  }
  frame(title, 'Time (seconds)', 'Amplitude');
}

function nyquist(args) {
  const [re, im] = callFunction('nyquist', args, 3);
  fresh();
  const x = col(re); const y = col(im);
  line(x, y, { name: 'ω > 0' });
  F.addSeries({ kind: 'line', x: x.slice().reverse(), y: y.map((v) => -v).reverse(), lineStyle: '--', name: 'ω < 0' });
  // ramo ω < 0 na mesma cor: o espelho é desenhado com a mesma colorIndex da curva
  const ax = F.curAxes(); const tr = ax.traces; tr[tr.length - 1].colorIndex = tr[tr.length - 2].colorIndex; ax.nextColor -= 1;
  F.addSeries({ kind: 'line', x: [-1], y: [0], marker: '+', lineStyle: 'none', color: '#ff0000', markerSize: 9, name: '-1' });
  frame('Nyquist Diagram', 'Real Axis', 'Imaginary Axis');
}

function nichols(args) {
  const [mag, ph] = callFunction('nichols', args, 3);
  fresh();
  line(unwrapDeg(col(ph)), db(col(mag)));
  frame('Nichols Chart', 'Open-Loop Phase (deg)', 'Open-Loop Gain (dB)');
}

function markers(p, z) {
  if (p.x.length) F.addSeries({ kind: 'line', x: p.x, y: p.y, marker: 'x', lineStyle: 'none', markerSize: 8, color: '#1264a2', name: 'poles', markerEdge: '#1264a2' });
  if (z.x.length) F.addSeries({ kind: 'line', x: z.x, y: z.y, marker: 'o', lineStyle: 'none', markerSize: 8, color: '#1264a2', name: 'zeros', markerFace: 'none' });
}
const cplx = (v) => ({ x: col(v), y: colIm(v) });

function pzmap(args) {
  const [p, z] = callFunction('pzmap', args, 2);
  fresh();
  markers(cplx(p), cplx(z));
  frame('Pole-Zero Map', 'Real Axis', 'Imaginary Axis');
}

function rlocus(args) {
  const [r] = callFunction('rlocus', args, 2);
  const [p, z] = callFunction('pzmap', [args[0]], 2);
  fresh();
  const R = toMatrix(r);
  for (let i = 0; i < R.rows; i++) {
    const x = []; const y = [];
    for (let j = 0; j < R.cols; j++) { x.push(R.re[j * R.rows + i]); y.push(R.im ? R.im[j * R.rows + i] : 0); }
    F.addSeries({ kind: 'line', x, y, color: '#1264a2' });
  }
  markers(cplx(p), cplx(z));
  frame('Root Locus', 'Real Axis', 'Imaginary Axis');
}

function freqz(args) {
  const [h, w] = callFunction('freqz', args, 2);
  fresh();
  const hv = toMatrix(h); const wv = col(w).map((v) => v / Math.PI);
  const mag = []; const ph = [];
  for (let i = 0; i < hv.re.length; i++) { const im = hv.im ? hv.im[i] : 0; mag.push(20 * Math.log10(Math.hypot(hv.re[i], im))); ph.push((Math.atan2(im, hv.re[i]) * 180) / Math.PI); }
  sub(2, 1, 1);
  line(wv, mag); frame('', 'Normalized Frequency (×π rad/sample)', 'Magnitude (dB)');
  sub(2, 1, 2);
  line(wv, unwrapDeg(ph)); frame('', 'Normalized Frequency (×π rad/sample)', 'Phase (degrees)');
}

function hist(args) {
  const [counts, centers] = callFunction('hist', args, 2);
  fresh();
  const c = col(centers); const n = col(counts);
  const width = c.length > 1 ? c[1] - c[0] : 1;
  F.addSeries({ kind: 'bar', x: c, y: n, barWidth: width });
  F.setGrid('off');
}

const DRAWERS = {
  bode: (a) => bodeLike(a, 'bode', false), margin: (a) => bodeLike(a, 'margin', true),
  step: (a) => timeResp('step', a), impulse: (a) => timeResp('impulse', a), lsim: (a) => timeResp('lsim', a), initial: (a) => timeResp('initial', a),
  nyquist, nichols, pzmap, rlocus, freqz, hist,
};

/** Desenha o gráfico da função `name` chamada como instrução. */
export function drawAuto(name, args) {
  const e = lookup(name);
  const d = e && DRAWERS[e.name];
  if (!d) return fail('graphicsNotAvailable', { name, hint: e && e.plotsWithoutOutput ? e.plotsWithoutOutput : '' });
  d(args);
  F.releaseHold();
}
export const AUTO_DRAWN = Object.freeze(Object.keys(DRAWERS));
