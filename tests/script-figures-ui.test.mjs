// Painel Figuras do Script Studio sem DOM: especificação -> Plotly (figures-plot.js), traduções e regras da CSP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildPlot, PALETTES, traceColor, DEFAULT_THEME } from '../experiments/script-studio/figures-plot.js';
import { PALETTE_SIZE } from '../assets/js/script/runtime/figures.js';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';

const dir = new URL('../experiments/script-studio/', import.meta.url);
const read = (n) => readFile(new URL(n, dir), 'utf8');
const rt = Object.freeze({ ...runtime, ...support });

async function specOf(src) {
  runtime.resetFigures();
  const r = translate(src, { mode: 'fast', validate: true });
  const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
  const env = Object.create(null);
  mod.main(rt, env, { env, decls: Object.create(null), write() {}, display() {}, publish() {} });
  return runtime.snapshotFigures()[0];
}

test('paletas: sete cores por tema, como o runtime espera', () => {
  assert.equal(PALETTES.light.length, PALETTE_SIZE);
  assert.equal(PALETTES.dark.length, PALETTE_SIZE);
  assert.equal(PALETTES.light[0], '#1264a2'); assert.equal(PALETTES.dark[0], '#78beee'); // --blue do site
  assert.equal(traceColor({ colorIndex: 8 }, DEFAULT_THEME), PALETTES.light[1]);
  assert.equal(traceColor({ color: '#000000' }, { ...DEFAULT_THEME, dark: true, ink: '#e7f0f5' }), '#e7f0f5');
});

test('buildPlot: subplots, escalas log, grade, legenda, limites, datatips fixos e só traços SVG', async () => {
  const spec = await specOf("subplot(2, 1, 1); semilogx([1 10 100], [1 2 3], 'o-'); grid('on'); title('A'); xlabel('f'); legend('s'); xlim([1 100]);\nsubplot(2, 1, 2); stem([1 2 3]); bar([1 2 3]); hold('on'); stairs([3 2 1]);");
  const { data, layout } = buildPlot(spec, { pins: [{ axes: 0, x: 10, y: 2 }], rev: '3' });
  assert.ok(data.every((t) => t.type === 'scatter' || t.type === 'bar'), 'só scatter e bar (SVG)');
  assert.equal(layout.xaxis.type, 'log'); assert.deepEqual(layout.xaxis.range, [0, 2]);
  assert.equal(layout.xaxis.showgrid, true); assert.equal(layout.xaxis2.showgrid, false);
  assert.ok(layout.yaxis.domain[0] > layout.yaxis2.domain[1]);
  assert.equal(layout.showlegend, true);
  assert.equal(data[0].name, 's'); assert.equal(data[0].xaxis, 'x'); assert.equal(data.find((t) => t.xaxis === 'x2').yaxis, 'y2');
  const pin = layout.annotations.find((a) => a.name === 'pin:0');
  assert.equal(pin.x, 1); // coordenada em log10 num eixo logarítmico
  assert.equal(pin.captureevents, true);
  assert.ok(layout.annotations.some((a) => a.text === 'A'));
  assert.equal(layout.uirevision, `${spec.id}:3`);
  assert.equal(JSON.stringify(data).includes('undefined'), false);
  assert.equal(data.find((t) => t.type === 'scatter' && t.line && t.line.shape === 'hv') !== undefined, true);
});

test('buildPlot: NaN e Inf viram null; axis equal e tight', async () => {
  const spec = await specOf('plot([1 2 3], [1 NaN Inf]); axis("equal");');
  const { data, layout } = buildPlot(spec);
  assert.deepEqual(data[0].y, [1, null, null]);
  assert.equal(layout.yaxis.scaleanchor, 'x');
  const t = buildPlot(await specOf('plot([1 2 3], [4 5 9]); axis("tight");')).layout;
  assert.deepEqual(t.xaxis.range, [1, 3]); assert.deepEqual(t.yaxis.range, [4, 9]);
});

test('figures-locales.json: mesmas chaves e placeholders em pt-BR, en e es; chaves usadas existem', async () => {
  const loc = JSON.parse(await read('figures-locales.json'));
  const keys = Object.keys(loc.en).sort();
  for (const l of ['pt-BR', 'en', 'es']) {
    assert.deepEqual(Object.keys(loc[l]).sort(), keys, l);
    for (const k of keys) {
      assert.ok(loc[l][k].length, `${l}/${k}`);
      const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
      assert.equal(ph(loc[l][k]), ph(loc.en[k]), `placeholders ${l}/${k}`);
    }
  }
  const js = await read('figures.js');
  for (const m of js.matchAll(/\btr\('(\w+)'/g)) assert.ok(m[1] in loc.en, `chave ausente: ${m[1]}`);
  for (const m of js.matchAll(/\bd\.(mb\w+)/g)) assert.ok(m[1] in loc.en, `chave ausente: ${m[1]}`);
});

test('figures.js: sem eval, Function, innerHTML, atributo style nem <style>; Plotly pelo caminho relativo do vendor', async () => {
  for (const f of ['figures.js', 'figures-plot.js']) {
    const js = await read(f);
    assert.ok(!/\beval\s*\(/.test(js) && !/new\s+Function/.test(js), f);
    assert.ok(!/innerHTML|insertAdjacentHTML/.test(js), f);
    assert.ok(!/setAttribute\('style'|\.cssText|\bstyle\s*=/.test(js.replace(/\/\/.*$/gm, '')), f);
  }
  const js = await read('figures.js');
  assert.match(js, /new URL\('\.\.\/\.\.\/assets\/vendor\/plotly-2\.35\.2\.min\.js', import\.meta\.url\)/);
  const css = await read('figures.css');
  assert.ok(!/@import|url\(http/.test(css));
  const app = await read('app.js');
  assert.match(app, /createFigurePanel/);
  const html = await read('index.html');
  assert.ok(!html.includes('unsafe-'), 'CSP intacta');
});
