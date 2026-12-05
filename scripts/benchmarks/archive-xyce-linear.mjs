// Archive real measurements and common-grid waveforms; no executable/vendor files.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {loadXyceCases,comparisonRows} from './xyce-suite.mjs';
const extended=process.argv.includes('--extended'),cases=await loadXyceCases(extended);
const [nodeDir,browserDir,destination]=process.argv.slice(2).filter(a=>!a.startsWith('--'));
assert.ok(nodeDir&&browserDir,'Usage: archive-xyce-linear.mjs node-directory browser-directory [destination]');
const out=resolve(destination??(extended?'docs/validation/benchmarks/xyce-extended':'docs/validation/benchmarks/xyce-linear'));await mkdir(out,{recursive:true});
const manifest={schema:'eevl-xyce-evidence/1',files:[],sources:[]},sha=b=>createHash('sha256').update(b).digest('hex');
async function save(path,bytes){await writeFile(join(out,path),bytes);manifest.files.push({path,sha256:sha(bytes)});}
const n=JSON.parse(await readFile(join(nodeDir,'node.json'),'utf8'));
const b=JSON.parse(await readFile(join(browserDir,'report.json'),'utf8'));
for(const [name,report,expectedCandidates] of [['node',n,2*cases.length],['browser',b,cases.length]]){
  assert.equal(report.summary.reports,cases.length);assert.equal(report.summary.candidates,expectedCandidates);assert.equal(report.summary.ineligible,0);
  const prefix=extended?'xyce-extended':'xyce-linear';
  assert.deepEqual(report.reports.map(r=>r.id),cases.map(c=>`${prefix}${name==='browser'?'-browser':''}/${c.id}`));
  for(const [i,r] of report.reports.entries()){
    assert.deepEqual(r.results.map(c=>c.id),name==='node'?['eevl-editor-analysis','xyce-external']:['eevl-editor-analysis']);
    assert.equal(r.metadata.eevlNetlistSHA256,sha(cases[i].eevlNetlist),'EEVL netlist changed since measurement');
    if(name==='node')assert.equal(r.metadata.xyceNetlistSHA256,sha(cases[i].xyceNetlist),'Xyce netlist changed since measurement');
  }
  assert.ok(report.reports.every(r=>r.warmups===5&&r.samples===30&&r.results.every(c=>c.eligible&&c.trials.length===35&&c.trials.every(t=>t.valid))));
  await save(`${name}.json.gz`,gzipSync(JSON.stringify(report,null,2)+'\n',{level:9}));
}
assert.equal(n.crossEngineFailures??0,0);
assert.deepEqual(n.crossEngine.map(c=>c.id),cases.map(c=>c.id));
const waves=[];
for(const c of cases){
  const e=JSON.parse(await readFile(join(nodeDir,c.id,'eevl-output.json'),'utf8'));
  const x=JSON.parse(await readFile(join(nodeDir,c.id,'xyce-output.json'),'utf8'));
  waves.push({id:c.id,eevlNetlist:await readFile(join(nodeDir,c.id,'eevl.cir'),'utf8'),xyceNetlist:await readFile(join(nodeDir,c.id,'circuit.cir'),'utf8'),
    metadata:c.metadata,eevl:comparisonRows(c,e),xyce:comparisonRows(c,x)});
}
await save('waveforms.json.gz',gzipSync(JSON.stringify(waves,null,2)+'\n',{level:9}));
if(extended){
  const bytes=await readFile(join(nodeDir,'diagnostics.json')),diagnostics=JSON.parse(bytes);
  assert.equal(diagnostics.probeRoundoff.afterSourceSHA256,sha(await readFile(new URL('../../assets/js/circuits/linear-transient.js',import.meta.url))));
  await save('diagnostics.json.gz',gzipSync(bytes,{level:9}));
}
const lines=[extended?'# Medições de componentes e análises EEVL / Xyce':'# Medições lineares EEVL / Xyce','',
  'Gerado por `scripts/benchmarks/archive-xyce-linear.mjs`. Tempos em ms; p95 nearest-rank. Sem ranking de solvers: Xyce inclui processo e CSV.',
  '',`Ambiente Node: ${JSON.stringify(n.reports[0].environment)}`,'',
  '| Caso | Erro analítico EEVL | Erro analítico Xyce | Diferença na grade comum | EEVL mediana / p95 (ms) | Xyce mediana / p95 (ms) |',
  '|---|---:|---:|---:|---:|---:|'];
const fmt=n=>n.toExponential(6),time=c=>`${c.statistics.runMs.median.toFixed(4)} / ${c.statistics.runMs.p95.toFixed(4)}`;
for(const r of n.reports){
  const [e,x]=r.results,cross=n.crossEngine.find(c=>r.id.endsWith('/'+c.id));
  const max=c=>Math.max(...c.trials.map(t=>t.metrics.maxAbsolute));
  lines.push(`| ${r.id} | ${fmt(max(e))} | ${fmt(max(x))} | ${fmt(cross.maximumDifference)} | ${time(e)} | ${time(x)} |`);
}
lines.push('','Erros absolutos são por componente real/imaginária; V ou A conforme a sonda. Não agregar unidades para inferir precisão física.',
  'EEVL: erro verificado nos pontos registrados pelo adaptador. Xyce: pontos do CSV. Interpolação ou pousos exatos e critérios adicionais estão nos metadados de cada caso.',
  '',`Ambiente navegador: ${JSON.stringify(b.reports[0].environment)}`,'',
  '| Caso | Erro analítico máximo | Mediana / p95 (ms) |','|---|---:|---:|');
for(const r of b.reports){const c=r.results[0];lines.push(`| ${r.id} | ${fmt(Math.max(...c.trials.map(t=>t.metrics.maxAbsolute)))} | ${time(c)} |`);}
await save('results.md',lines.join('\n')+'\n');
for(const path of ['scripts/benchmarks/xyce-linear.mjs','scripts/benchmarks/run-xyce-linear.mjs','scripts/benchmarks/xyce-linear-browser.mjs',
  'scripts/benchmarks/xyce-suite.mjs',...(extended?['scripts/benchmarks/xyce-extended-dc.mjs','scripts/benchmarks/xyce-extended-dependent.mjs','scripts/benchmarks/xyce-extended-waveforms.mjs',
    'assets/js/circuits/diode-model.js','assets/js/circuits/dc-sweep.js','assets/js/circuits/meter-signals.js','assets/js/editor/document.js',
    'assets/js/editor/commands.js','assets/js/editor/domains/analog.js','assets/js/editor/domains/analog-sync.js','scripts/benchmarks/diagnose-xyce.mjs']:[]),
  'scripts/benchmarks/check-browser.mjs','scripts/benchmarks/runner.mjs','scripts/benchmarks/aggregate.mjs','scripts/benchmarks/archive-xyce-linear.mjs',
  'assets/js/circuits/analysis-core.js','assets/js/circuits/linear-netlist.js','assets/js/circuits/linear-ac.js','assets/js/circuits/linear-transient.js',
  'assets/js/circuits/nonlinear-dc.js','assets/js/circuits/nonlinear-ac.js','assets/js/circuits/nonlinear-transient.js'])
  manifest.sources.push({path,sha256:sha(await readFile(new URL('../../'+path,import.meta.url)))});
await writeFile(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(`Archived ${cases.length*90} samples + ${cases.length*15} warmups, source hashes and common-grid waveforms.`);
