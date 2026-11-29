// Estado de figuras do Script Studio (sem DOM): sequência de comandos -> especificação da figura; paridade Run × Fast Run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { takeOutput, takeWarnings } from '../assets/js/script/runtime/io.js';
import { FIGURE_LIMITS, decimate } from '../assets/js/script/runtime/figures.js';
import { readFile } from 'node:fs/promises';
import { Conductor } from '../assets/js/script/exec/conductor.js';

const rt = Object.freeze({ ...runtime, ...support });

/** Executa o script no modo pedido e devolve {error, specs, ops}. */
async function run(source, mode = 'debug') {
  runtime.resetFigures();
  const r = translate(source, { mode, validate: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
  const env = Object.create(null);
  const io = { env, decls: Object.create(null), write() {}, display() {}, publish() {}, format: 'short', lang: 'pt-BR' };
  let error = null;
  try {
    if (mode === 'debug') { const g = mod.main(rt, env, io); while (!g.next().done); } else mod.main(rt, env, io);
  } catch (e) { error = e; }
  takeOutput(); takeWarnings();
  const specs = runtime.snapshotFigures();
  return { error, specs, ops: runtime.takeFigureOps() };
}
const both = async (src) => {
  const d = await run(src, 'debug'); const f = await run(src, 'fast');
  assert.deepEqual(f.specs, d.specs, 'Run e Fast Run devem gerar a mesma figura');
  assert.equal(f.error && f.error.code, d.error && d.error.code);
  return d;
};

test('plot com LineSpec, hold, título, rótulos, grade e legenda', async () => {
  const { specs, error } = await both("x = 0:3;\nplot(x, x.^2, 'o--r');\nhold('on');\nplot(x, x, 'LineWidth', 2, 'DisplayName', 'reta');\ntitle('t'); xlabel('x'); ylabel('y'); grid('on'); legend('a', 'b');");
  assert.equal(error, null);
  assert.equal(specs.length, 1);
  const ax = specs[0].axes[0];
  assert.equal(ax.traces.length, 2);
  const [a, b] = ax.traces;
  assert.deepEqual(a.y, [0, 1, 4, 9]);
  assert.equal(a.color, '#ff0000'); assert.equal(a.colorIndex, null);
  assert.equal(a.lineStyle, '--'); assert.equal(a.marker, 'o');
  assert.equal(b.colorIndex, 0); assert.equal(b.lineWidth, 2);
  assert.deepEqual([a.name, b.name], ['a', 'b']);
  assert.deepEqual([ax.title, ax.xlabel, ax.ylabel], ['t', 'x', 'y']);
  assert.deepEqual(ax.grid, { x: true, y: true, minor: false });
  assert.equal(ax.legend.show, true); assert.equal(ax.hold, true);
});

test('ordem de cores avança só nas séries sem cor; hold off substitui o conteúdo e restaura propriedades', async () => {
  const { specs } = await both("hold('on'); plot(1:3); plot(1:3, 'k'); plot(1:3);\ntitle('x');\nhold('off'); plot(1:2);");
  const ax = specs[0].axes[0];
  assert.equal(ax.traces.length, 1);
  assert.equal(ax.traces[0].colorIndex, 0);
  assert.equal(ax.title, '');
  const two = await both("hold('on'); plot(1:3); plot(1:3, 'k'); plot(1:3);");
  assert.deepEqual(two.specs[0].axes[0].traces.map((t) => t.colorIndex), [0, null, 1]);
});

test('plot sobre eixos vazios preserva grade e rótulos definidos antes', async () => {
  const { specs } = await both("grid('on'); xlabel('t'); plot(1:3);");
  assert.equal(specs[0].axes[0].xlabel, 't');
  assert.equal(specs[0].axes[0].grid.x, true);
});

test('subplot: reativa eixos iguais, remove sobrepostos e aceita mnp e vetor de posições', async () => {
  const { specs } = await both("subplot(2, 1, 1); plot(1:3); subplot(2, 1, 2); plot(1:2); subplot(2, 1, 1); title('topo');\nfigure(2); subplot(221); plot(1); subplot(2, 2, [3 4]); plot(2); subplot(1, 2, 1); plot(3);");
  const f1 = specs[0];
  assert.equal(f1.axes.length, 2);
  assert.equal(f1.axes[0].title, 'topo');
  assert.deepEqual(f1.axes[1].cell, { m: 2, n: 1, r0: 1, c0: 0, r1: 1, c1: 0 });
  const f2 = specs[1];
  // subplot(1,2,1) ocupa a metade esquerda: remove as de baixo e a 221
  assert.equal(f2.axes.length, 1);
  assert.deepEqual(f2.axes[0].cell, { m: 1, n: 2, r0: 0, c0: 0, r1: 0, c1: 0 });
});

test('escalas, limites, axis, texto, stem, stairs, bar, scatter e area', async () => {
  const { specs } = await both("semilogx([1 10 100], [1 2 3]);\nxlim([1 1000]); ylim([0 4]);\ntext(10, 2, 'p');\nfigure; axis([0 5 -1 1]); axis('equal'); stem([1 2 3], 'filled');\nfigure; stairs([1 2 3]); hold('on'); bar([1 2 3]); scatter([1 2], [3 4], 50, 'g', 'filled'); area([1 2 3]);\nfigure; loglog([1 10], [1 100]); ylim('auto');");
  const a = specs[0].axes[0];
  assert.equal(a.xscale, 'log'); assert.deepEqual(a.xlim, [1, 1000]); assert.deepEqual(a.ylim, [0, 4]);
  assert.deepEqual(a.texts, [{ x: 10, y: 2, text: 'p' }]);
  const b = specs[1].axes[0];
  assert.deepEqual(b.xlim, [0, 5]); assert.equal(b.equal, true);
  assert.equal(b.traces[0].kind, 'stem'); assert.equal(b.traces[0].filled, true); assert.deepEqual(b.traces[0].x, [1, 2, 3]);
  const c = specs[2].axes[0];
  assert.deepEqual(c.traces.map((t) => t.kind), ['stairs', 'bar', 'scatter', 'area']);
  assert.equal(c.traces[0].shape, 'hv');
  assert.equal(c.traces[2].color, '#00ff00'); assert.equal(c.traces[2].markerSize, Math.sqrt(50));
  const d = specs[3].axes[0];
  assert.deepEqual([d.xscale, d.yscale], ['log', 'log']); assert.equal(d.ylim, null);
});

test('dados complexos, matrizes e vários pares', async () => {
  const { specs } = await both("plot(1 + 2i);\nfigure; plot([1 2 3]', [1 2; 3 4; 5 6]);\nfigure; plot(1:2, 3:4, 'r', 1:2, 5:6, 'b--');");
  assert.deepEqual([specs[0].axes[0].traces[0].x, specs[0].axes[0].traces[0].y], [[1], [2]]);
  assert.equal(specs[1].axes[0].traces.length, 2);
  assert.deepEqual(specs[1].axes[0].traces[1].y, [2, 4, 6]);
  assert.equal(specs[2].axes[0].traces[1].lineStyle, '--');
});

test('figure, gcf, clf, close e numeração', async () => {
  const { specs } = await both("figure; plot(1); figure; plot(2); figure(5); plot(3);\nn = gcf();\nclose(2); clf(); plot(9); close('all'); figure(); plot(7);");
  assert.equal(specs.length, 1);
  assert.equal(specs[0].id, 1);
  const r = await run('figure(3); plot(1); figure(1); plot(2); close(3); n = figure();');
  assert.deepEqual(r.specs.map((s) => s.id), [1, 2]); // o número livre mais baixo
});

test('erros: pares incompletos, LineSpec, tamanho, comando, handle, limites', async () => {
  for (const [src, code] of [
    ['plot(1:3, 1:2)', 'badArgument'], ["plot(1:3, 'Q')", 'badArgument'], ["plot(1:3, 'LineWidth')", 'badArgument'],
    ['h = plot(1:3)', 'noOutput'], ["legend(1)", 'badArgument'], ['subplot(2, 2, 5)', 'badArgument'], ['xlim([2 1])', 'badArgument'],
    ["hold('talvez')", 'badArgument'], ["plot(1:3, 'Marker', 'zz')", 'badArgument'], ['bar(1:6000)', 'figureLimit'],
  ]) {
    const r = await run(src);
    assert.equal(r.error && r.error.code, code, src);
  }
  const t = translate('hold on', { mode: 'debug' });
  assert.equal(t.errors[0].code, 'commandSyntax');
  assert.equal(t.errors[0].params.suggestion, 'hold("on")');
  const many = await run(`for k = 1:${FIGURE_LIMITS.maxFigures + 1}\n figure(k);\nend`);
  assert.equal(many.error.code, 'figureLimit');
});

test('decimação preserva o envelope e avisa; o gráfico fica com no máximo maxTracePoints pontos', async () => {
  const n = 100000;
  const x = Array.from({ length: n }, (_, i) => i);
  const y = x.map((i) => Math.sin(i / 100));
  y[54321] = 5; y[77777] = -5;
  const d = decimate(x, y);
  assert.ok(d.y.length <= FIGURE_LIMITS.maxTracePoints + 2);
  assert.ok(d.y.includes(5) && d.y.includes(-5));
  assert.equal(d.x[0], 0); assert.equal(d.x[d.x.length - 1], n - 1);
  runtime.resetFigures();
  const r = await run(`plot(1:${n}, sin((1:${n})/100));`);
  assert.equal(r.error, null);
  const tr = r.specs[0].axes[0].traces[0];
  assert.ok(tr.y.length <= FIGURE_LIMITS.maxTracePoints + 2);
  assert.equal(tr.decimated, n);
});

test('funções automáticas: bode, step, impulse, margin, nyquist, nichols, pzmap, rlocus, freqz, hist', async () => {
  const pre = 'G = tf(10, [1 2 10]); L = tf(5, [1 3 3 1]);\n';
  const bode = await both(`${pre}bode(G);`);
  const f = bode.specs[0];
  assert.equal(f.axes.length, 2);
  assert.deepEqual(f.axes.map((a) => a.xscale), ['log', 'log']);
  assert.equal(f.axes[0].ylabel, 'Magnitude (dB)'); assert.equal(f.axes[1].ylabel, 'Phase (deg)');
  assert.equal(f.axes[0].title, 'Bode Diagram');
  assert.ok(Math.abs(f.axes[0].traces[0].y[0] - 20 * Math.log10(1)) < 0.1); // |G(0)| = 1
  assert.equal(f.axes.every((a) => a.hold === false), true);
  const step = await both(`${pre}step(G);`);
  assert.equal(step.specs[0].axes[0].title, 'Step Response');
  assert.ok(Math.abs(step.specs[0].axes[0].traces[0].y.at(-1) - 1) < 0.05);
  const disc = await both(`${pre}step(c2d(G, 0.1));`);
  assert.equal(disc.specs[0].axes[0].traces[0].kind, 'stairs');
  await both(`${pre}impulse(G);`);
  const mar = await both(`${pre}margin(L);`);
  assert.match(mar.specs[0].axes[0].title, /Gm = .* dB.*Pm = /);
  const ny = await both(`${pre}nyquist(G);`);
  const nt = ny.specs[0].axes[0].traces;
  assert.equal(nt.length, 3);
  assert.deepEqual(nt[1].y, nt[0].y.map((v) => -v).reverse()); // ramo ω < 0 espelhado
  assert.equal(nt[1].colorIndex, nt[0].colorIndex);
  const pz = await both(`${pre}pzmap(G);`);
  const pt = pz.specs[0].axes[0].traces;
  assert.equal(pt[0].marker, 'x'); assert.equal(pt.length, 1);
  const pz2 = await both('pzmap(tf([1 1], [1 2 3]));');
  assert.deepEqual(pz2.specs[0].axes[0].traces.map((t) => t.marker), ['x', 'o']);
  const rl = await both(`${pre}rlocus(G);`);
  assert.ok(rl.specs[0].axes[0].traces.length >= 3);
  assert.equal(rl.specs[0].axes[0].title, 'Root Locus');
  await both(`${pre}nichols(G);`);
  const fz = await both('freqz([1 1], 1, 64);');
  assert.equal(fz.specs[0].axes.length, 2);
  assert.equal(fz.specs[0].axes[0].traces[0].x[0], 0);
  const h = await both('hist([1 2 2 3 3 3 9], 4);');
  const bt = h.specs[0].axes[0].traces[0];
  assert.equal(bt.kind, 'bar'); assert.equal(bt.y.reduce((p, q) => p + q, 0), 7);
  // com saída não desenha
  const none = await run(`${pre}[y, t] = step(G); [m, p, w] = bode(G); [c, xc] = hist([1 2 3]);`);
  assert.equal(none.specs.length, 0);
});

test('mensagens fig do condutor: ops coalescidas por lote, na ordem out, ws, fig; Run e Fast Run iguais', async () => {
  for (const mode of ['debug', 'fast']) {
    const sent = [];
    const c = new Conductor({ post: (m) => sent.push(m), env: Object.create(null), decls: Object.create(null), rt, now: () => 0 });
    const r = translate("fprintf('a\\n'); plot(1:3); plot(1:4); figure(2); plot(5); close(2);", { mode, validate: true });
    const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
    runtime.resetFigures();
    if (mode === 'debug') await c.run(mod.main(rt, c.env, c.io)); else c.runFast(() => mod.main(rt, c.env, c.io));
    const figs = sent.filter((m) => m.type === 'fig');
    assert.equal(figs.length, 1, mode);
    assert.deepEqual(figs[0].ops.map((o) => o.op), ['reset', 'set', 'close'], mode);
    assert.equal(figs[0].ops[1].id, 1);
    assert.deepEqual(figs[0].ops[1].spec.axes[0].traces[0].y, [1, 2, 3, 4].slice(0, 4).length === 4 ? [1, 2, 3, 4] : []);
    assert.ok(sent.findIndex((m) => m.type === 'out') < sent.findIndex((m) => m.type === 'fig'));
  }
});

// ---- depuração (fase 8): pausa, Run Section e Run Selection ------------------------------------------------
const tickFig = () => new Promise((r) => setImmediate(r));

async function conduct(source, { bps = [], env = Object.create(null) } = {}) {
  const tr = translate(source, { mode: 'debug', knownVariables: Object.keys(env) });
  assert.ok(tr.ok, JSON.stringify(tr.errors));
  const mod = await import(`data:text/javascript;base64,${Buffer.from(tr.code).toString('base64')}`);
  const msgs = [];
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls: Object.create(null), now: () => 0, yieldFn: async () => {}, rt });
  c.setBreakpoints(bps);
  let finished = false;
  const done = c.run(mod.main(rt, env, c.io), { executableLines: tr.executableLines }).then(() => { finished = true; });
  let seen = 0;
  while (!finished) {
    await tickFig();
    const ps = msgs.filter((m) => m.type === 'paused');
    if (ps.length > seen && c.state === 'paused') { seen = ps.length; c.handle('continue'); }
  }
  await done;
  return msgs;
}

test('em pausa as figuras pendentes saem antes de `paused` (ordem out, ws, fig, paused)', async () => {
  runtime.resetFigures();
  const msgs = await conduct("fprintf('a\\n');\nx = 1;\nplot(1:3);\ny = 2;\n", { bps: [4] });
  const types = msgs.map((m) => m.type);
  const iFig = types.indexOf('fig'); const iPaused = types.indexOf('paused');
  assert.ok(iFig >= 0 && iPaused >= 0 && iFig < iPaused, types.join(','));
  assert.deepEqual(msgs[iFig].ops.map((o) => o.op), ['reset', 'set']);
  assert.equal(types.filter((t) => t === 'fig').length, 1); // nada novo depois da pausa
});

test('Run Section e Run Selection continuam as figuras da sessão (sem reset); só o Run do editor as recomeça', async () => {
  runtime.resetFigures();
  await conduct("plot(1:3);\n");
  runtime.takeFigureOps();
  // trecho (Run Section/Selection): o Worker não chama resetFigures; hold off substitui o conteúdo dos mesmos eixos da figura 1
  const sec = await conduct("hold('on'); plot(4:6);\n");
  const fig = sec.find((m) => m.type === 'fig');
  assert.ok(fig && !fig.ops.some((o) => o.op === 'reset'));
  const spec = fig.ops.find((o) => o.op === 'set').spec;
  assert.equal(spec.id, 1);
  assert.deepEqual(spec.axes[0].traces.map((t) => t.y), [[1, 2, 3], [4, 5, 6]]);
  const worker = await readFile(new URL('../assets/js/script/exec/runtime-worker.js', import.meta.url), 'utf8');
  assert.match(worker, /wholeScript && typeof rt\.resetFigures === 'function'/);
  assert.equal((worker.match(/rt\.resetFigures\(\)/g) || []).length, 2); // Run (depuração) e Fast Run
});
