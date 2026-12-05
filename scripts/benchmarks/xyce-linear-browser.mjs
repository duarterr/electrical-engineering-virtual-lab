import {benchmark} from './runner.mjs';
import {aggregateReports,collectionMarkdown} from './aggregate.mjs';
import {LINEAR_XYCE_CASES,runEEVL,validateLinearOutput} from './xyce-linear.mjs';
try{
  const reports=[];
  for(const c of LINEAR_XYCE_CASES){
    window.benchmarkProgress=c.id;
    const r=await benchmark({id:'xyce-linear-browser/'+c.id,makeInput:()=>c,
      candidates:[{id:'eevl-editor-analysis',run:()=>runEEVL(c),cleanup:()=>new Promise(r=>setTimeout(r,0))}],
      validate:output=>validateLinearOutput(output,c)},
      {warmups:5,samples:30,environment:{userAgent:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency,date:new Date().toISOString(),note:'EEVL analytic validation in browser; Xyce executes externally in Node harness'}});
    reports.push(r);
  }
  window.benchmarkReport=aggregateReports(reports);
  document.querySelector('#report').textContent=collectionMarkdown(window.benchmarkReport);
}catch(e){window.benchmarkError=String(e?.stack??e);}
