import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
test('AI Connection is a dedicated integration link, not a simulator', async () => {
  const html = await read('index.html');
  assert.match(html, /href="\.\/experiments\/ai-connection\/index\.html" data-i18n="aiConnection"/);
  const catalogue = JSON.parse(await read('data/simulators.json'));
  assert.ok(!catalogue.some(entry => entry.id === 'ai-connection'));
  const manifest = JSON.parse(await read('data/offline-manifest.json'));
  assert.ok(!Object.hasOwn(manifest.simulators, 'ai-connection'));
  assert.equal(manifest.integrations['ai-connection'].path, 'experiments/ai-connection/index.html');
  assert.ok(manifest.integrations['ai-connection'].files.includes('experiments/ai-connection/render-exports.js'));
  for (const lang of ['en','pt-BR','es']) assert.ok(JSON.parse(await read('locales/'+lang+'.json')).aiConnection);
  assert.ok((await read('experiments/ai-connection/index.html')).includes('AI Connection'));
});
