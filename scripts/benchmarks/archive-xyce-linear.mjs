// Archive real measurements and common-grid waveforms; no executable/vendor files.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {LINEAR_XYCE_CASES,commonRows} from './xyce-linear.mjs';
const [nodeDir,browserDir,destination]=process.argv.slice(2);
assert.ok(nodeDir&&browserDir,'Usage: archive-xyce-linear.mjs node-directory browser-directory [destination]');
const out=resolve(destination??'docs/validation/benchmarks/xyce-linear');await mkdir(out,{recursive:true});
const manifest={schema:'eevl-xyce-evidence/1',files:[],sources:[]},sha=b=>createHash('sha256').update(b).digest('hex');
async function save(path,bytes){await writeFile(join(out,path),bytes);manifest.files.push({path,sha256:sha(bytes)});}
const n=JSON.parse(await readFile(join(nodeDir,'node.json'),'utf8'));
const b=JSON.parse(await readFile(join(browserDir,'report.json'),'utf8'));
for(const [name,report,expectedCandidates] of [['node',n,14],['browser',b,7]]){
  assert.equal(report.summary.reports,7);assert.equal(report.summary.candidates,expectedCandidates);assert.equal(report.summary.ineligible,0);
  assert.ok(report.reports.every(r=>r.warmups===5&&r.samples===30&&r.results.every(c=>c.eligible&&c.trials.length===35&&c.trials.every(t=>t.valid))));
  await save(`${name}.json.gz`,gzipSync(JSON.stringify(report,null,2)+'\n',{level:9}));
}
const waves=[];
for(const c of LINEAR_XYCE_CASES){
  const e=JSON.parse(await readFile(join(nodeDir,c.id,'eevl-output.json'),'utf8'));
  const x=JSON.parse(await readFile(join(nodeDir,c.id,'xyce-output.json'),'utf8'));
  waves.push({id:c.id,eevlNetlist:await readFile(join(nodeDir,c.id,'eevl.cir'),'utf8'),xyceNetlist:await readFile(join(nodeDir,c.id,'circuit.cir'),'utf8'),
    eevl:commonRows(e,c),xyce:commonRows(x,c)});
}
await save('waveforms.json.gz',gzipSync(JSON.stringify(waves,null,2)+'\n',{level:9}));
const lines=['# Medições lineares EEVL / Xyce','',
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
  'EEVL: erro verificado em todos os pontos internos. Xyce: pontos do CSV; transientes interpolados pelo próprio Xyce na grade comum.',
  '',`Ambiente navegador: ${JSON.stringify(b.reports[0].environment)}`,'',
  '| Caso | Erro analítico máximo | Mediana / p95 (ms) |','|---|---:|---:|');
for(const r of b.reports){const c=r.results[0];lines.push(`| ${r.id} | ${fmt(Math.max(...c.trials.map(t=>t.metrics.maxAbsolute)))} | ${time(c)} |`);}
await save('results.md',lines.join('\n')+'\n');
for(const path of ['scripts/benchmarks/xyce-linear.mjs','scripts/benchmarks/run-xyce-linear.mjs','scripts/benchmarks/xyce-linear-browser.mjs',
  'scripts/benchmarks/check-browser.mjs','scripts/benchmarks/runner.mjs','scripts/benchmarks/aggregate.mjs','scripts/benchmarks/archive-xyce-linear.mjs',
  'assets/js/circuits/analysis-core.js','assets/js/circuits/linear-netlist.js','assets/js/circuits/linear-ac.js','assets/js/circuits/linear-transient.js',
  'assets/js/circuits/nonlinear-dc.js','assets/js/circuits/nonlinear-ac.js','assets/js/circuits/nonlinear-transient.js'])
  manifest.sources.push({path,sha256:sha(await readFile(new URL('../../'+path,import.meta.url)))});
await writeFile(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('Archived 630 samples + 105 warmups, source hashes and common-grid waveforms.');
