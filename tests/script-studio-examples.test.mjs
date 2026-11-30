// Menu "Exemplos" do Script Studio: contrato de examples.js, código idêntico nos 3 idiomas (só comentários e textos
// impressos mudam) e execução de TODAS as fontes pelo caminho real (tradutor + condutor + runtime) em Run e Fast Run.
// Exemplos que ainda dependem de correção no runtime ficam como `todo` (o teste de execução completa falha sem derrubar a
// suíte); testes à parte documentam o ponto exato da falha e provam que o restante do script roda.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, exampleSource } from '../experiments/script-studio/examples.js';
import { tokenize } from '../assets/js/script/lexer.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import { runScript, showValue } from './helpers/run-script.mjs';

const LANGS = ['pt-BR', 'en', 'es'];
const FILES = { 'fast-run': 'exemplo_fast_run.evls', filter: 'exemplo_filtro.evls', 'plane-fit': 'exemplo_plano_mmq.evls', 'classic-control': 'exemplo_controle_classico.evls', 'state-space': 'exemplo_espaco_estados.evls' };
// Figuras esperadas quando o exemplo roda inteiro.
const FIGURES = { 'fast-run': [1], filter: [1, 2], 'plane-fit': [1, 2, 3, 4], 'classic-control': [1, 2, 3, 4], 'state-space': [3] };
// Dependem de correção no runtime (ver docs do relatório do exemplo): marcados como todo no teste de execução completa.
const TODO = {
  filter: 'depende de correção no runtime: butter não existe (undefinedFunction, linha 16)',
  'plane-fit': 'depende de correção no runtime: scatter3, surf e zlabel não existem (visualização 3-D, linha 58)',
  'classic-control': 'depende de correção no runtime: bode(G1, G2) e step(G1, G2) com dois sistemas (linhas 21 e 56); ptrim apaga coeficientes pequenos do produto de tf',
  'state-space': 'depende de correção no runtime: `format long` como comando (commandSyntax, linha 5)',
};
// Marcas de tamanho do fast-run: a fonte real usa N = 3000000 (Run leva segundos); o teste reduz N e dt (mantém a onda quadrada).
const shrink = (src) => src.replace(/^N = [^;]+;/m, 'N = 30000;').replace(/^dt = [^;]+;/m, 'dt = 1e-6;');

/** Código sem comentários e com strings neutras: o que precisa ser idêntico entre idiomas. */
const codeShape = (src) => {
  const { tokens, errors } = tokenize(src);
  assert.deepEqual(errors, [], 'erros de léxico');
  return tokens.map((t) => (t.type === 'str' || t.type === 'section' ? t.type : t.type === 'nl' ? 'NL' : `${t.type}:${t.value}`)).join(' ');
};

async function exec(src, mode) {
  runtime.resetFigures();
  const r = await runScript(src, { mode });
  const figs = runtime.snapshotFigures().map((f) => f.id);
  return { ...r, figs };
}
const byId = (id) => EXAMPLES.find((e) => e.id === id);
const prepared = (id, lang) => (id === 'fast-run' ? shrink(exampleSource(id, lang)) : exampleSource(id, lang));

test('contrato: 5 exemplos, ids e arquivos, títulos, resumos de uma linha e fontes nos 3 idiomas', () => {
  assert.deepEqual(EXAMPLES.map((e) => e.id), ['fast-run', 'filter', 'plane-fit', 'classic-control', 'state-space']);
  assert.ok(Object.isFrozen(EXAMPLES));
  for (const ex of EXAMPLES) {
    assert.equal(ex.file, FILES[ex.id]);
    for (const field of ['title', 'summary', 'source']) for (const lg of LANGS) assert.ok(typeof ex[field][lg] === 'string' && ex[field][lg].trim(), `${ex.id}.${field}.${lg}`);
    for (const lg of LANGS) { assert.ok(!ex.summary[lg].includes('\n')); assert.equal(exampleSource(ex.id, lg), ex.source[lg]); }
    assert.equal(exampleSource(ex.id, 'fr'), ex.source['pt-BR'], 'idioma desconhecido cai para pt-BR');
  }
  assert.equal(exampleSource('nao-existe', 'en'), '');
});

test('fast-run: fonte real com N = 3000000 e marcas de tamanho que o teste substitui', () => {
  for (const lg of LANGS) {
    const src = exampleSource('fast-run', lg);
    assert.match(src, /^N = 3000000;/m);
    assert.match(src, /^dt = 1e-8;/m);
    assert.match(src, /tic/); assert.match(src, /toc/);
  }
});

test('código sem comentários e sem strings é idêntico nos 3 idiomas; textos e comentários mudam', () => {
  for (const ex of EXAMPLES) {
    const base = codeShape(ex.source['pt-BR']);
    for (const lg of ['en', 'es']) {
      assert.equal(codeShape(ex.source[lg]), base, `${ex.id}: código difere em ${lg}`);
      assert.notEqual(ex.source[lg], ex.source['pt-BR'], `${ex.id}: ${lg} sem tradução`);
    }
  }
});

test('exemplos do autor (controle clássico e espaço de estados) mantêm o código original, sem adaptações', () => {
  const cc = exampleSource('classic-control', 'en');
  for (const piece of ['bode(GatrasoPWM*Gnom, GatrasoPWM*GRmax)', 'step(Gcl1, Gcl2)', 'tf([1/wz2, 1], [0, 1])']) assert.ok(cc.includes(piece), piece);
  assert.ok(/^\s*format long\b/m.test(exampleSource('state-space', 'en')), 'format long como comando');
  assert.ok(exampleSource('state-space', 'en').includes('colab.research.google.com/drive/1M0gTI-YfUmmsHvnHdkk-c351l2APqOk7'));
  assert.match(exampleSource('state-space', 'es'), /^%\s+Ke = acker\(G', C', Pobs\)'/m, 'observador continua comentado');
});

// ---- execução completa: Run e Fast Run, 3 idiomas ----------------------------------------------------------------
for (const ex of EXAMPLES) {
  const opts = TODO[ex.id] ? { todo: TODO[ex.id] } : {};
  for (const lang of LANGS) {
    test(`${ex.id} (${lang}): roda sem erro em Run e Fast Run e cria as figuras esperadas`, opts, async () => {
      const src = prepared(ex.id, lang);
      for (const mode of ['debug', 'fast']) {
        const r = await exec(src, mode);
        assert.equal(r.error, null, `${mode}: ${JSON.stringify(r.error)}`);
        assert.deepEqual(r.figs, FIGURES[ex.id], `${mode}: figuras`);
      }
    });
  }
}

test('fast-run: mesma saída numérica em Run e Fast Run e figura decimada (1000 pontos)', async () => {
  for (const lang of LANGS) {
    const src = prepared('fast-run', lang);
    const a = await exec(src, 'debug');
    const energia = (txt) => txt.split('\n').filter((l) => /\d J/.test(l))[0].match(/[\d.e+-]+ J/)[0];
    const b = await exec(src, 'fast');
    assert.equal(energia(b.text), energia(a.text));
    const spec = runtime.snapshotFigures()[0];
    assert.ok(spec.axes.every((ax) => ax.traces[0].x.length === 1000));
  }
});

// ---- falhas conhecidas do runtime, documentadas com o ponto exato e prova de que o resto roda -----------------------
test('filter: falha só em butter (linha 16); com o projeto de 1ª ordem do comentário, roda em Run e Fast Run e cria as figuras 1 e 2', async () => {
  for (const lang of LANGS) {
    const src = exampleSource('filter', lang);
    for (const mode of ['debug', 'fast']) {
      const r = await exec(src, mode);
      assert.equal(r.error?.code, 'undefinedFunction'); assert.equal(r.error.line, 16); assert.match(r.error.message, /butter/);
    }
    const alt = src.replace(/^\[b, a\] = butter.*$/m, 'b = 1 - exp(-2*pi*20/1000); a = [1, -exp(-2*pi*20/1000)];');
    assert.notEqual(alt, src);
    for (const mode of ['debug', 'fast']) {
      const r = await exec(alt, mode);
      assert.equal(r.error, null, JSON.stringify(r.error));
      assert.deepEqual(r.figs, [1, 2]);
    }
  }
});

test('plane-fit: figuras 2-D 1 a 3 são criadas antes da falha do 3-D (scatter3, linha 58)', async () => {
  for (const lang of LANGS) {
    for (const mode of ['debug', 'fast']) {
      const r = await exec(exampleSource('plane-fit', lang), mode);
      assert.equal(r.error?.code, 'undefinedFunction'); assert.equal(r.error.line, 58); assert.match(r.error.message, /scatter3/);
      assert.match(r.text, /θ/);
      const specs = runtime.snapshotFigures();
      assert.deepEqual(specs.slice(0, 3).map((f) => f.axes[0].traces.length > 0), [true, true, true]);
    }
  }
});

test('classic-control: bode e step com dois sistemas falham (linhas 21 e 56); sem essas duas chamadas o resto roda e cria as figuras 2 a 4', async () => {
  for (const lang of LANGS) {
    const src = exampleSource('classic-control', lang);
    for (const mode of ['debug', 'fast']) {
      const r = await exec(src, mode);
      assert.equal(r.error?.code, 'badArgument'); assert.equal(r.error.line, 21); assert.match(r.error.message, /'bode'/);
    }
    const rest = src.replace(/^bode\(GatrasoPWM.*$/m, '').replace(/^step\(Gcl1, Gcl2\)$/m, '');
    for (const mode of ['debug', 'fast']) {
      const r = await exec(rest, mode);
      assert.equal(r.error, null, JSON.stringify(r.error));
      assert.deepEqual(r.figs, [2, 3, 4]);
    }
  }
});

test('state-space: `format long` como comando falha (commandSyntax, linha 5); com format("long") o resto roda e cria a figura 3 com título, ylabel e sgtitle', async () => {
  for (const lang of LANGS) {
    const src = exampleSource('state-space', lang);
    for (const mode of ['debug', 'fast']) {
      const r = await exec(src, mode);
      assert.equal(r.error?.code, 'commandSyntax'); assert.equal(r.error.line, 5);
    }
    const rest = src.replace(/^(\s*)format long/m, '$1format("long")');
    assert.notEqual(rest, src);
    for (const mode of ['debug', 'fast']) {
      const r = await exec(rest, mode);
      assert.equal(r.error, null, JSON.stringify(r.error));
      assert.deepEqual(r.figs, [3]);
      const f = runtime.snapshotFigures()[0];
      assert.ok(f.sgtitle && f.axes[0].title && f.axes[0].ylabel === 'iL2 (A)');
    }
  }
});

test('produto de tf mal escalada mantém o grau (classic-control: Gc*GatrasoPWM*Gnom)', { todo: 'depende de correção no runtime: ptrim (rel = 1e-14 do maior coeficiente) apaga os termos de maior grau do produto' }, async () => {
  const r = await exec("Gc = tf([7.96e-11 9.547e-07 0.003794 5], [4.336e-5 1 0]); P = tf([-1 2e4], [1 2e4]); G = tf(300, [4.7e-8 2e-4 1]);\nL = Gc*P*G; [n, d] = tfdata(L, 'v'); ok = numel(n) == 5 && numel(d) == 6;", 'debug');
  assert.equal(r.error, null);
  assert.equal(showValue(r.env.ok), 'ok = 1'.slice(5), 'num deveria ter 5 coeficientes e den 6 (perde o grau mais alto)');
});
