import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdtemp,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../../',import.meta.url));
const out=resolve(process.argv[2]??'artifacts/benchmark');
const temp=await mkdtemp(join(tmpdir(),'eevl-bench-'));
const server=createServer(async(req,res)=>{
  try{
    const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
    if(!path.startsWith(resolve(root)+sep))throw Error('path');
    const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.svg':'image/svg+xml'};
    res.setHeader('Content-Type',mime[extname(path)]??'application/octet-stream');
    res.end(await readFile(path));
  }catch{res.writeHead(404);res.end();}
});
let chrome,ws;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
  await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
  const args=['--headless','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--remote-debugging-port=0','--user-data-dir='+temp,'--window-size=1200,800'];
  if(process.env.EEVL_CHROME_NO_SANDBOX==='1')args.push('--no-sandbox');
  chrome=spawn(process.env.CHROME||'google-chrome',args,{stdio:'ignore'});
  let launchError;chrome.on('error',e=>{launchError=e;});
  let port;
  for(let i=0;i<100&&!port;i++){if(launchError)throw launchError;try{port=(await readFile(join(temp,'DevToolsActivePort'),'utf8')).split('\n')[0];}catch{await sleep(100);}}
  assert.ok(port,'Chromium debugging port unavailable');
  const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
  let seq=0;const pending=new Map();
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}});
  function call(method,params={}){return new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error(method+' timeout'));},10000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});}
  await call('Page.enable');
  await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/scripts/benchmarks/browser.html'});
  let report;
  for(let i=0;i<150&&!report;i++){
    const x=await call('Runtime.evaluate',{expression:'({report:window.benchmarkReport,error:window.benchmarkError})',returnByValue:true});
    if(x.result.value?.error)throw Error(x.result.value.error);
    report=x.result.value?.report;if(!report)await sleep(100);
  }
  assert.ok(report,'Browser benchmark did not finish');
  assert.equal(report.results.length,2);
  assert.ok(report.results.every(r=>r.eligible&&r.trials.length===4));
  await mkdir(out,{recursive:true});
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  const shot=await call('Page.captureScreenshot',{format:'png'});
  await writeFile(join(out,'preview.png'),Buffer.from(shot.data,'base64'));
  console.log('Chromium benchmark smoke passed; report and preview saved');
}finally{
  ws?.close();
  if(chrome&&chrome.exitCode===null&&chrome.pid){const exited=new Promise(r=>chrome.once('exit',r));chrome.kill();await Promise.race([exited,sleep(3000)]);}
  server.closeAllConnections();await new Promise(r=>server.close(r));
  await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
