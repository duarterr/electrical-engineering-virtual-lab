// Node-only adapter for trusted engineering scripts. Never accepts raw JavaScript.
import {runScript} from '../tests/helpers/run-script.mjs';
const tool='script-studio.run';
const envelope=(ok,payload)=>({protocol:'eevl-tools/1',tool,ok,...payload});
let output;
try {
  if (!process.permission || !process.execArgv.includes('--disallow-code-generation-from-strings')) throw Error('Run with Node permission model and disallowed string code generation as documented');
  let text='';
  for await(const chunk of process.stdin){text+=chunk.toString('utf8');if(text.length>400000)throw Error('Request too large');}
  const req=JSON.parse(text);
  if(!req||req.tool!==tool||Object.keys(req).some(k=>!['tool','input'].includes(k))||!req.input||Object.keys(req.input).some(k=>k!=='code')||typeof req.input.code!=='string'||req.input.code.length>65536)throw Error('Invalid request');
  const start=performance.now();
  const r=await runScript(req.input.code,{mode:'fast',format:'long',lang:'en'});
  if(r.figureExports.length)throw Error('Figure export requires the browser rendering command in the catalog');
  output=envelope(r.ok,{result:{ok:r.ok,console:r.text.slice(-200000),truncated:r.text.length>200000,errors:r.error?[r.error]:[],stats:{ok:r.ok,ms:performance.now()-start}}});
} catch(e){output=envelope(false,{error:String(e.message??e)});}
process.stdout.write(JSON.stringify(output)+'\n');
