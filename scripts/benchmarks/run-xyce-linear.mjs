// Optional external validation; Xyce is never a browser/runtime dependency.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import os from 'node:os';
import {benchmark} from './runner.mjs';
import {aggregateReports,collectionMarkdown} from './aggregate.mjs';
import {LINEAR_XYCE_CASES,eevlNetlist,xyceNetlist,runEEVL,parseXyceCSV,commonRows,validateLinearOutput} from './xyce-linear.mjs';
const exec=promisify(execFile),sha=b=>createHash('sha256').update(b).digest('hex');
const exe=process.env.XYCE;
if(!exe)throw new Error('Set XYCE to the external Xyce executable path');
const out=resolve(process.argv[2]??'artifacts/xyce-linear');await mkdir(out,{recursive:true});
const version=(await exec(exe,['-v'],{timeout:30000,windowsHide:true})).stdout.trim();
const environment={node:process.version,v8:process.versions.v8,os:os.platform(),release:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model,date:new Date().toISOString(),xyce:version,
  xyceExecutableSHA256:sha(await readFile(exe)),eevlCommit:(await exec('git',['rev-parse','HEAD'])).stdout.trim(),
  workingDiff:(await exec('git',['status','--porcelain'])).stdout.trim()};
const reports=[],evidence=[];
for(const c of LINEAR_XYCE_CASES){
  const dir=join(out,c.id);await mkdir(dir,{recursive:true});
  const input=join(dir,'circuit.cir'),csv=input+(c.kind==='ac'?'.FD.csv':'.csv');
  const xyceText=xyceNetlist(c);await writeFile(input,xyceText);await writeFile(join(dir,'eevl.cir'),eevlNetlist(c));
  let firstXyce,firstEEVL;
  const report=await benchmark({id:'xyce-linear/'+c.id,metadata:{kind:c.kind,absoluteTolerance:c.absoluteTolerance,relativeTolerance:c.relativeTolerance,
    physicalBodySHA256:sha(c.body),eevlNetlistSHA256:sha(eevlNetlist(c)),xyceNetlistSHA256:sha(xyceText),
    workload:'EEVL: in-process parse/assemble/solve/output. Xyce: process launch, netlist I/O, parse/assemble/solve/CSV read. No solver-speed ranking.',
    grid:c.kind==='tran'?'Same uniform output grid; Xyce interpolates, EEVL lands exactly. Xyce first-step seed dt/1000, common maximum step dt/10.':'Same DC point or logarithmic frequency grid'},
    makeInput:()=>c,candidates:[{id:'eevl-editor-analysis',run:()=>{const r=runEEVL(c);firstEEVL??=r;return r;}},
      {id:'xyce-external',run:async()=>{
        await rm(csv,{force:true});
        const {stdout,stderr}=await exec(exe,[input],{cwd:dir,timeout:60000,maxBuffer:16*1024*1024,windowsHide:true});
        const text=await readFile(csv,'utf8'),r=parseXyceCSV(text,c);
        if(!firstXyce){firstXyce=r;await writeFile(join(dir,'stdout.log'),stdout);await writeFile(join(dir,'stderr.log'),stderr);}
        return r;
      }}],validate:(r)=>validateLinearOutput(r,c)},
    {warmups:Number(process.env.WARMUPS??5),samples:Number(process.env.SAMPLES??30),environment});
  reports.push(report);
  if(firstEEVL&&firstXyce){
    await writeFile(join(dir,'eevl-output.json'),JSON.stringify(firstEEVL)+'\n');
    await writeFile(join(dir,'xyce-output.json'),JSON.stringify(firstXyce)+'\n');
    const a=commonRows(firstEEVL,c),b=commonRows(firstXyce,c);
    if(a.length!==b.length)throw new Error('Cross-engine grid length mismatch');
    let maximumDifference=0;
    for(let i=0;i<a.length;i++){
      if(Math.abs(a[i].x-b[i].x)>1e-7*Math.max(c.dt??0,Math.abs(a[i].x),1e-20))throw new Error('Cross-engine grid mismatch');
      for(let j=0;j<a[i].values.length;j++)maximumDifference=Math.max(maximumDifference,Math.abs(a[i].values[j]-b[i].values[j]));
    }
    evidence.push({id:c.id,points:a.length,maximumDifference});
  }
  console.log(c.id,report.results.map(r=>`${r.id}: ${r.failures} failures (${r.warmupFailures} warmup)`).join('; '));
}
const result={...aggregateReports(reports),crossEngine:evidence};
await writeFile(join(out,'node.json'),JSON.stringify(result,null,2)+'\n');
await writeFile(join(out,'node.md'),collectionMarkdown(result));
console.log(result.summary);if(result.summary.ineligible)process.exitCode=1;
