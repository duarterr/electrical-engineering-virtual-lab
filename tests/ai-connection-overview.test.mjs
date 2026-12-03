import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read = p => readFile(new URL('../experiments/ai-connection/'+p,import.meta.url),'utf8');
test('AI Connection overview is localized and preserves runner controls',async()=>{
 const html=await read('index.html'),locales=JSON.parse(await read('locales.json'));
 for(const lang of ['en','pt-BR','es']) for(const [,key] of html.matchAll(/data-local="([^"]+)"/g)) assert.ok(locales[lang][key],lang+': '+key);
 for(const id of ['tool','load','defaults','request','run','stop','status','result','copy-result','result-files','copy-instructions']) assert.ok(html.includes('id="'+id+'"'),id);
 assert.equal((html.match(/<h3 data-local="(?:tokens|tested|efficiency|reproduce|expertise|files|local|trace)Title"/g)||[]).length,8);
 assert.ok(html.indexOf('overview-title')<html.indexOf('connect-title'));
});
