import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {sparseSolve,createSparseFactorization} from '../assets/js/core/sparse.js';
import {sparseCase} from '../scripts/benchmarks/cases.mjs';
import {fixtureSpecs,asDense,asSparse} from '../scripts/benchmarks/spice-lu.mjs';
import {linearMetrics} from '../scripts/benchmarks/metrics.mjs';
import {SparseMatrix} from '../assets/vendor/spice-ts/solver/dist/solver/sparse-matrix.js';
import {toCsc} from '../assets/vendor/spice-ts/solver/dist/solver/csc-matrix.js';

function canonical(f){
  if(f.A.format==='csc')return f.A;
  const {csc}=toCsc(asSparse(f,SparseMatrix).A);
  return {format:'csc',rows:csc.size,cols:csc.size,colPtr:csc.colPtr,rowIndex:csc.rowIdx,values:csc.values};
}
test('published sparse API: known solutions, MNA, prescribed conditioning and input ownership',()=>{
  for(const spec of fixtureSpecs()){
    const f=spec.make(),A=canonical(f),b=Float64Array.from(f.B,v=>Array.isArray(v)?v[0]:v),before=structuredClone({A,b});
    const x=sparseSolve(A,b),m=linearMetrics(asDense(f),Array.from(x,v=>[v]));
    assert.ok(m.absolute<=1e-8+1e-7*m.scale,spec.id);assert.ok(m.backwardError<=1e-12,spec.id);
    assert.deepEqual({A,b},before);
  }
});
test('fixed pattern changes numeric values, owns its buffers and preserves RHS',()=>{
  const f=sparseCase({n:100,seed:42}),before=structuredClone(f),factor=createSparseFactorization(f.A);
  // Mutation of caller pattern/values after creation must not reach the solver.
  f.A.colPtr.fill(0);f.A.rowIndex.fill(0);f.A.values.fill(0);
  for(let i=1;i<=35;i++){
    const values=before.A.values.map(v=>v*(1+i*.001)),b=before.B.map(v=>v*(1+i*.001)),rhs=[...b];
    factor.refactor(values);const x=factor.solve(b);
    assert.deepEqual(b,rhs);assert.ok(x.every((v,j)=>Math.abs(v-before.expected[j])<1e-12));
    assert.equal(factor.statistics.numericFactorizations,i+1);
    // A repeated identical input may legitimately reuse its factors.
    factor.refactor(values);assert.equal(factor.statistics.numericFactorizations,i+1);
  }
  assert.ok(factor.statistics.pivotReuseFactorizations>0);
});
test('singularity, failed refactor recovery, explicit structural zeros and pivot boundary',()=>{
  const A={format:'csc',rows:2,cols:2,colPtr:[0,2,4],rowIndex:[0,1,0,1],values:[0,1,1,0]};
  const factor=createSparseFactorization(A);assert.deepEqual([...factor.solve([2,3])],[3,2]);
  assert.throws(()=>factor.refactor([0,0,0,0]),{code:'SINGULAR_MATRIX'});
  assert.throws(()=>factor.solve([2,3]),/No valid numeric factorization/);
  factor.refactor(A.values);assert.deepEqual([...factor.solve([2,3])],[3,2]);
  assert.throws(()=>factor.refactor([NaN,1,1,0]),TypeError);
  assert.deepEqual([...factor.solve([2,3])],[3,2],'invalid values leave last valid factors intact');
  const tiny={format:'csc',rows:1,cols:1,colPtr:[0,1],rowIndex:[0],values:[1e-18]};
  assert.deepEqual([...sparseSolve(tiny,[1e-18])],[1]);
  assert.throws(()=>sparseSolve({...tiny,values:[1e-19]},[1e-19]),{code:'SINGULAR_MATRIX'});
});
test('canonical CSC and RHS invalid inputs are rejected before vendor execution',()=>{
  const A={format:'csc',rows:2,cols:2,colPtr:[0,2,3],rowIndex:[0,1,1],values:[2,1,3]};
  for(const patch of [{format:'csr'},{rows:0,cols:0},{cols:3},{colPtr:[1,2,3]},{colPtr:[0,3,2]},
    {colPtr:[0,2.5,3]},{rowIndex:[0,0,1]},{rowIndex:[1,0,1]},{rowIndex:[0,2,1]},
    {rowIndex:[-1,1,1]},{values:[2,NaN,3]},{values:[2,Infinity,3]},{values:[2,'1',3]}])
    assert.throws(()=>sparseSolve({...A,...patch},[1,1]));
  for(const rhs of [[1],[1,2,3],[1,NaN],[1,Infinity],['1',2],null])assert.throws(()=>sparseSolve(A,rhs));
});
test('published vendor sources and JS retain original and emitted benchmark hashes',async()=>{
  const root=new URL('../assets/vendor/spice-ts/solver/',import.meta.url),p=JSON.parse(await readFile(new URL('UPSTREAM.json',root),'utf8'));
  assert.equal(p.commit,'21159f75ea841530c8cdcaf64e5a98a844d79d47');
  const sha=b=>createHash('sha256').update(b).digest('hex');
  for(const f of p.files)assert.equal(sha(await readFile(new URL('source/'+f.path,root))),f.sha256,f.path);
  for(const f of p.emitted)assert.equal(sha(await readFile(new URL('dist/'+f.path,root))),f.sha256,f.path);
  assert.equal(sha(await readFile(new URL('LICENSE',root))),p.files.find(f=>f.path==='LICENSE').sha256);
  const baseline=JSON.parse(gunzipSync(await readFile(new URL('../docs/validation/benchmarks/spice-lu-node.json.gz',import.meta.url))));
  assert.deepEqual(p.emitted,baseline.provenance.emitted);
});
test('offline catalogue follows the unbundled solver imports without caching source archives',async()=>{
  const manifest=JSON.parse(await readFile(new URL('../data/offline-manifest.json',import.meta.url),'utf8'));
  const files=manifest.simulators['script-studio'].files;
  assert.ok(files.includes('assets/js/core/sparse.js'));
  for(const path of ['solver/sparse-solver.js','solver/gilbert-peierls.js','solver/amd-ordering.js','errors.js'])
    assert.ok(files.includes('assets/vendor/spice-ts/solver/dist/'+path),path);
  assert.ok(!files.some(f=>f.startsWith('assets/vendor/spice-ts/solver/source/')));
});
