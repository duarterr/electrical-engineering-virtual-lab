import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const cwd=resolve(process.argv[2]);
function run(code){
 const r=spawnSync(process.execPath,['--permission','--allow-fs-read=.','--disallow-code-generation-from-strings','--max-old-space-size=256','scripts/run-computational-script.mjs'],{cwd,input:JSON.stringify({tool:'script-studio.run',input:{code}}),encoding:'utf8',timeout:30000,maxBuffer:2000000,env:{}});
 assert.equal(r.status,0,r.stderr||String(r.error));return JSON.parse(r.stdout);
}
const m=run('A = [1 2; 3 4];\ndisp(A*A);');
assert.equal(m.ok,true,JSON.stringify(m));assert.deepEqual(m.result.console.trim().split(/\s+/).map(Number),[7,10,15,22]);
const s=run('disp(sum(1:10));');assert.equal(s.ok,true,JSON.stringify(s));assert.equal(Number(s.result.console.trim()),55);
const c=run('disp(eig([2 0; 0 3]));');assert.equal(c.ok,true,JSON.stringify(c));assert.deepEqual(c.result.console.trim().split(/\s+/).map(Number).sort((a,b)=>a-b),[2,3]);
assert.equal(run('A = ;').ok,false);
assert.equal(run('disp(process);').ok,false);
console.log(JSON.stringify({matrix:m.result.console,sum:s.result.console,eigenvalues:c.result.console}));
