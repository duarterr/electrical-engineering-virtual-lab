import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const dir = new URL('../experiments/script-studio/', import.meta.url);
const read = (name) => readFile(new URL(name, dir), 'utf8');
const LANGS = ['pt-BR', 'en', 'es'];

test('locales.json: mesmas chaves e mesmos placeholders em pt-BR, en e es', async () => {
  const loc = JSON.parse(await read('locales.json'));
  assert.deepEqual(Object.keys(loc).sort(), [...LANGS].sort());
  const keys = Object.keys(loc.en).sort();
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(loc[l]).sort(), keys, `chaves de ${l}`);
    for (const k of keys) {
      assert.ok(typeof loc[l][k] === 'string' && loc[l][k].length, `${l}/${k} vazio`);
      const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
      assert.equal(ph(loc[l][k]), ph(loc.en[k]), `placeholders ${l}/${k}`);
    }
  }
});

test('todas as chaves usadas pela página existem em locales.json', async () => {
  const loc = JSON.parse(await read('locales.json'));
  const html = await read('index.html');
  const js = await read('app.js');
  const used = new Set();
  for (const m of html.matchAll(/data-m(?:-aria|-tip|-placeholder)?="(\w+)"/g)) used.add(m[1]);
  for (const m of js.matchAll(/\btr\('(\w+)'/g)) used.add(m[1]);
  for (const m of js.matchAll(/tr\('(stateIdle|stateRunning|stateLongRunning|stateStopped|stateError|stateDone|statePaused|stateNoHost)'/g)) used.add(m[1]);
  for (const key of used) assert.ok(key in loc.en, `chave ausente: ${key}`);
});

test('index.html: CSP por meta e nenhum script ou estilo inline', async () => {
  const html = await read('index.html');
  const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(meta, 'meta CSP ausente');
  for (const part of ["default-src 'self'", "script-src 'self' blob:", "worker-src 'self' blob:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'"]) {
    assert.ok(meta[1].includes(part), `CSP sem ${part}`);
  }
  assert.ok(!meta[1].includes('unsafe-eval') && !meta[1].includes('unsafe-inline'));
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    assert.match(m[1], /\bsrc=/, 'script inline');
    assert.equal(m[2].trim(), '', 'script com src e corpo');
  }
  assert.ok(!/<style\b/i.test(html), 'bloco <style> inline');
  assert.ok(!/\sstyle\s*=/i.test(html), 'atributo style inline');
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'manipulador de evento inline');
});

test('app.js não usa eval nem new Function e importa o host real', async () => {
  const js = await read('app.js');
  assert.ok(!/\beval\s*\(/.test(js) && !/new\s+Function/.test(js));
  assert.match(js, /from '\.\.\/\.\.\/assets\/js\/script\/exec\/host\.js'/);
  assert.match(js, /from '\.\.\/\.\.\/assets\/js\/script\/lexer\.js'/);
});
