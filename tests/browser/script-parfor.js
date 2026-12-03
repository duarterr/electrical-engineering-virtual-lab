import { createSession } from '../../assets/js/script/exec/host.js';
const checks = [], assert = (ok, message) => { if (!ok) throw Error(message); };
const wait = async predicate => { const until=performance.now()+15000; while(!predicate()){if(performance.now()>until)throw Error('timeout');await new Promise(r=>setTimeout(r,10));} };
async function check(name, run) { try { await run(); checks.push({name,passed:true}); } catch(error) { checks.push({name,passed:false,error:error.message}); } }
function setup() {
  const messages=[], workers=[];
  const session=createSession({onMessage:message=>messages.push(message), createWorker:url=>{
    const blob=URL.createObjectURL(new Blob([`import ${JSON.stringify(url)};`],{type:'text/javascript'}));
    const worker=new Worker(blob,{type:'module'}), record={worker,terminated:false};workers.push(record);
    worker.addEventListener('message',()=>URL.revokeObjectURL(blob),{once:true});
    const terminate=worker.terminate.bind(worker);worker.terminate=()=>{URL.revokeObjectURL(blob);record.terminated=true;terminate();};return worker;
  }});
  const run=async(source,mode='debug')=>{messages.length=0;session.run(source,{mode,lang:'en'});await wait(()=>messages.some(m=>m.type==='done'));return {text:messages.filter(m=>m.type==='out').map(m=>m.text).join(''),error:messages.find(m=>m.type==='error')?.error,snapshot:messages.find(m=>m.type==='snapshot')};};
  return {session,messages,workers,run};
}
for(const mode of ['debug','fast'])await check(`${mode}: explicit worker counts, defaults and per-region changes create the requested real Workers`,async()=>{
  const fixture=setup();try{
    for(const [option,count,n] of [['',2,32],[', workers = 4',4,32],[', 10',10,32],[', workers = 1',1,32],[', workers = 10',2,2],['',2,32]]){
      const before=fixture.workers.length;
      const result=await fixture.run(`y=zeros(1,${n}); parfor (i=1:${n}${option}); y(i)=i^2; end; disp(sum(y));`,mode);
      assert(!result.error,JSON.stringify(result.error));
      assert(Number(result.text.trim())===n*(n+1)*(2*n+1)/6,'wrong slices');
      assert(fixture.workers.length-before===count+(mode==='fast'?1:0),'wrong Worker count: '+option);
      assert(fixture.workers.slice(before).every(w=>w.terminated),'calculation Worker survived completion');
    }
    for(const end of [0,2]){
      const before=fixture.workers.length;
      const result=await fixture.run(`y=ones(1,2); parfor (i=1:${end}, workers=33); y(i)=i; end;`,mode);
      assert(result.error?.code==='parforFailed','invalid Worker count accepted');
      assert(fixture.workers.length-before===(mode==='fast'?1:0),'child created for invalid Worker count');
    }
  }finally{fixture.session.dispose();}
});
for(const mode of ['debug','fast'])await check(`${mode}: two real child Workers compute deterministic slices under inherited CSP`,async()=>{
  const fixture=setup();
  try{
    const source='a=1:32; y=zeros(1,32); z=zeros(32,1); parfor i=1:32; t=sin(a(i)); y(i)=t*t; z(i)=i^2; end; disp(y); disp(z);';
    const parallel=await fixture.run(source,mode), count=fixture.workers.length;
    const serial=await fixture.run(source.replace('parfor','for'),mode);
    assert(!parallel.error,JSON.stringify(parallel.error));assert(parallel.text===serial.text,'different numerical output');
    assert(count>=3,'parallel Workers not created');
    if(mode==='fast')assert(fixture.workers.slice(1,count).every(w=>w.terminated),'Fast Run Workers leaked');
  }finally{fixture.session.dispose();}
});
await check('iteration failure preserves original outputs and reports source line',async()=>{
  const fixture=setup();try{
    const result=await fixture.run('a=[1 2]; y=ones(1,3);\nparfor i=1:3\ny(i)=a(i);\nend');
    assert(result.error?.code==='parforFailed',JSON.stringify(result.error));
    assert(result.error.line===3,'wrong error line');
    assert([...result.snapshot.env.y.re].every(value=>value===1),'partial result committed');
  }finally{fixture.session.dispose();}
});
await check('Stop terminates parent and child Workers and the next run succeeds',async()=>{
  const fixture=setup();try{
    fixture.session.run('y=zeros(1,2000); parfor (i=1:2000, workers=4); t=svd(eye(150)); y(i)=sum(t); end');
    await wait(()=>fixture.workers.length>=5);await new Promise(resolve=>setTimeout(resolve,150));fixture.session.stop();
    await wait(()=>fixture.messages.some(m=>m.type==='stopped'));
    assert(fixture.workers.slice(0,5).every(w=>w.terminated),'Worker survived Stop');
    const next=await fixture.run('disp(42)');assert(!next.error&&next.text.trim()==='42','session did not recover');
  }finally{fixture.session.dispose();}
});
await check('dependent loops and side effects are rejected before child creation',async()=>{
  const fixture=setup();try{
    const result=await fixture.run('y=zeros(1,4); parfor i=1:4; y(i)=y(i-1)+1; end');
    assert(result.error?.code==='parforUnsupported','dependency accepted');assert(fixture.workers.length===1,'child launched for invalid source');
  }finally{fixture.session.dispose();}
});
for(const mode of ['debug','fast'])await check(`${mode}: independent local simulations on real Workers`,async()=>{
 const fixture=setup();try{
 const source='n=8; y=zeros(1,n); parfor (i=1:n, workers=4); y(i)=simulate(i); end; disp(y);\nfunction j=simulate(k)\nx=0;\nfor t=1:100\nx=advance(x,k);\nend\nif x>0\nj=x*x;\nelse\nj=0;\nend\nend\nfunction z=advance(x,k)\nz=x+0.01*(k-x);\nend';
 const p=await fixture.run(source,mode), count=fixture.workers.length;
 const s=await fixture.run(source.replace('parfor (i=1:n, workers=4)','for i=1:n'),mode);
 assert(!p.error,JSON.stringify(p.error));assert(!s.error,JSON.stringify(s.error));assert(p.text===s.text,'simulation differs');assert(count>=5,'missing calculation Workers');
 }finally{fixture.session.dispose();}
});
for(const mode of ['debug','fast'])await check(`${mode}: multiple vector and matrix simulation outputs`,async()=>{
 const fixture=setup();try{
 const source='n=4; Y=zeros(3,n); U=zeros(n,2); M=zeros(4,n); J=zeros(1,n); parfor i=1:n; [Y(:,i),U(i,:),J(i),v]=simulate(i); M(:,i)=v(:); end; disp(Y); disp(U); disp(M); disp(J);\nfunction [y,u,j,m]=simulate(k)\ny=[k;k+1;k+2];\nu=[2*k,3*k];\nj=k^2;\nm=[k,2*k;3*k,4*k];\nend';
 const p=await fixture.run(source,mode),s=await fixture.run(source.replace('parfor','for'),mode);
 assert(!p.error,JSON.stringify(p.error));assert(!s.error,JSON.stringify(s.error));assert(p.text===s.text,'slice result differs');
 }finally{fixture.session.dispose();}
});
window.__workerChecks=checks;document.getElementById('results').textContent=JSON.stringify(checks);

if(window.__csp?.length)checks.push({name:'CSP',passed:false,error:JSON.stringify(window.__csp)});
