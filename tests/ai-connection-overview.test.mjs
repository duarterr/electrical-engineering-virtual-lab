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

test('connection and test prompts are independently copyable',async()=>{
 const html=await read('index.html'),js=await read('app.js'),locales=JSON.parse(await read('locales.json'));
 for(const id of ['connect-prompt','test-prompt','copy-instructions','copy-example','connect-status','test-status']) assert.ok(html.includes('id="'+id+'"'),id);
 for(const [button,prompt] of [['copy-instructions','connect-prompt'],['copy-example','test-prompt']]) assert.ok(js.includes("el('"+button+"').addEventListener('click',()=>copy(el('"+prompt+"').textContent"));
 for(const lang of ['en','pt-BR','es']){assert.ok(!Object.hasOwn(locales[lang],'connectPrompt'));assert.ok(locales[lang].skillLoadError);assert.match(locales[lang].testPrompt,/Butterworth/);assert.match(locales[lang].testPrompt,/eevl-files\/1/);assert.match(locales[lang].testPrompt,/SVG/);}
});

test('connection field loads the complete canonical Skill without translation or truncation',async()=>{
 const html=await read('index.html'),js=await read('app.js'),skill=await read('skills/eevl/SKILL.md');
 assert.match(skill,/tools\.json/);
 assert.ok(js.includes("fetch('skills/eevl/SKILL.md')"));
 assert.ok(js.includes("el('connect-prompt').textContent=skill"));
 assert.ok(js.includes("el('copy-instructions').disabled=false"));
 assert.ok(html.includes('id="copy-instructions" type="button" disabled'));
 assert.ok(!html.includes('data-local="connectPrompt"'));
});
