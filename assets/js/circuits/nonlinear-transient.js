/**
 * Transient analysis with diodes, level-1 MOSFETs and Ebers-Moll BJTs: the charge-oriented MNA system
 *     f(x, t) + dQ(x)/dt = 0,    f = G x + i_nl(x) - b(t),    Q = C x + q_nl(x)
 * is integrated with backward Euler or the trapezoidal rule and a damped Newton iteration at every step (junction voltages limited as in the
 * DC solver). Written from textbook methods; no third-party simulator source was consulted.
 *
 *   backward Euler: f(x', t') + (Q(x') - Q(x)) / h = 0
 *   trapezoidal:    f(x', t') + f(x, t) + 2 (Q(x') - Q(x)) / h = 0     (f(x, t) at the previous point stands for -dQ/dt there, so no capacitor current state is kept)
 * Device charges: diode depletion + diffusion (cjo vj m tt), BJT junction depletion + diffusion (cje vje mje cjc vjc mjc tf tr), constant MOSFET
 * gate capacitances (cgs, cgd); see device-charge.js. Waveform sources (PULSE/SIN/PWL), breakpoints, IC=/UIC and the step control (local truncation
 * error by divided differences on node voltages and inductor currents) are shared with linear-transient.js; a step whose Newton iteration
 * does not converge is retried with a smaller step. No restart step-doubling after breakpoints: the first step after a breakpoint is a short
 * backward-Euler step without error estimate.
 * Newton convergence: |dx_i| <= tol_i + reltol |x_i| (tol = vntol on nodes, abstol on branches) with no junction limiting active.
 */
import {switchEval} from './switch-model.js';
import {assembleLinearNetlist} from './linear-netlist.js';
import {parseNetlist} from './nonlinear-netlist.js';
import {solveNonlinearDC} from './nonlinear-dc.js';
import {solveLinearTransient,forceNodeVoltages,parseTransientNetlist,normalizeTransientOptions,evalWaveform,waveformBreakpoints} from './linear-transient.js';
import {diodeEval,junctionVcrit,limitJunction,limitDiodeVoltage,DIODE_DEFAULTS} from './diode-model.js';
import {mosfetEval,limitFetVoltage} from './mosfet-model.js';
import {bjtEval,bjtVcrit,BJT_DEFAULTS,assertBjtAnalysis} from './bjt-model.js';
import {diodeCharge,bjtCharges} from './device-charge.js';
import {createSparseFactorization} from '../core/sparse.js';

export const NONLINEAR_TRANSIENT_DEFAULTS=Object.freeze({maxNewton:30});
const find=(G,col,row)=>{for(let p=G.colPtr[col];p<G.colPtr[col+1];p++)if(G.rowIndex[p]===row)return p;return -1;};
function matvecAdd(A,x,y){const {colPtr,rowIndex,values}=A;for(let j=0;j<x.length;j++){const xj=x[j];if(xj===0)continue;for(let p=colPtr[j];p<colPtr[j+1];p++)y[rowIndex[p]]+=values[p]*xj;}}

/**
 * Transient of any supported netlist: circuits without diodes/MOSFETs/BJTs go to solveLinearTransient unchanged.
 * @param {string|object} input netlist text (with a .tran card or options.tran)
 * @param {object} [options] linear-transient options plus {maxNewton?:number, gmin?:number, dc?:object (solveNonlinearDC options of the initial operating point; default reltol 1e-9, vntol 1e-9, abstol 1e-14)}
 */
export function solveNonlinearTransient(input,options={}){
  if(typeof input!=='string'&&!(input&&typeof input.linearText==='string'&&input.tran))throw new TypeError('Expected netlist text or parseTransientNetlist() result');
  const {maxNewton=NONLINEAR_TRANSIENT_DEFAULTS.maxNewton,gmin=DIODE_DEFAULTS.gmin,dc={},...linearOptions}=options;
  if(!Number.isInteger(maxNewton)||maxNewton<2)throw new RangeError('options.maxNewton must be an integer >= 2');
  const opt=normalizeTransientOptions(linearOptions),fit=linearOptions.firstLineIsTitle??true;
  const parsed=typeof input==='string'?parseTransientNetlist(input,{firstLineIsTitle:fit,tran:linearOptions.tran,nonlinear:true}):input;
  const forcedText=t=>forceNodeVoltages(t,linearOptions.initialNodes,{firstLineIsTitle:parsed.firstLineIsTitle});   // .ic: nodes held in the t = 0 operating point
  const nlDc=parseNetlist(forcedText(parsed.linearText),{firstLineIsTitle:parsed.firstLineIsTitle});   // DC placeholders only (initial operating point)
  const nl=parseNetlist(parsed.linearText,{firstLineIsTitle:parsed.firstLineIsTitle,capacitivePattern:true});
  for(const q of nl.bjts)assertBjtAnalysis(q,'tran');
  if(!nl.diodes.length&&!nl.mosfets.length&&!nl.bjts.length&&!nl.switches.length)return solveLinearTransient(typeof input==='string'?input:parsed,linearOptions);

  const {tran}=parsed,{tstep,tstop,tstart,uic}=tran;
  const hmax=opt.hmax??Math.min(tran.tmax>0?tran.tmax:Infinity,(tstop-tstart)/50),hmin=opt.hmin??1e-12*tstop;
  if(hmin>hmax)throw new RangeError('options.hmin must be <= hmax');
  const sys=assembleLinearNetlist(nl.linearText,{firstLineIsTitle:parsed.firstLineIsTitle});
  const N=sys.nodes.length,size=N+sys.branches.length,nodeIdx=new Map(sys.nodes.map((n,i)=>[n,i])),brIdx=new Map(sys.branches.map((n,i)=>[n,N+i]));
  const {G,C}=sys,idx=name=>nodeIdx.get(String(name).toLowerCase())??-1;
  const at=(row,col)=>row>=0&&col>=0?find(G,col,row):-1;

  /* ---- devices: remove the placeholder stamps from the linear base values, keep the stamp positions ---- */
  const base=Float64Array.from(G.values);
  const subtract=(row,col,v)=>{if(row>=0&&col>=0){const k=find(G,col,row);if(k>=0)base[k]-=v;}};
  const stampRes=(a,b)=>{subtract(a,a,1);subtract(b,b,1);subtract(a,b,-1);subtract(b,a,-1);};
  const diodes=nl.diodes.map(d=>{
    const p=idx(d.anode),n=idx(d.cathode);stampRes(p,n);
    return {name:d.name,p,n,par:{Is:d.Is,n:d.n,Vt:DIODE_DEFAULTS.Vt,gmin,bv:d.bv??0,ibv:d.ibv??DIODE_DEFAULTS.ibv},cap:{Is:d.Is,n:d.n,cjo:d.cjo,vj:d.vj,m:d.m,tt:d.tt},nVt:d.n*DIODE_DEFAULTS.Vt,vcrit:junctionVcrit(d.Is,d.n,DIODE_DEFAULTS.Vt),bv:d.bv??0,vcritRev:(d.bv??0)>0?junctionVcrit(d.ibv??DIODE_DEFAULTS.ibv,d.n,DIODE_DEFAULTS.Vt):undefined,
      pp:at(p,p),nn:at(n,n),pn:at(p,n),np:at(n,p)};
  });
  const fets=nl.mosfets.map(m=>{
    const d=idx(m.drain),g=idx(m.gate),s=idx(m.source),bk=idx(m.bulk);
    stampRes(d,s);subtract(d,g,1);subtract(d,s,-1);subtract(s,g,-1);subtract(s,s,1);
    if(m.placeholders.bulk)stampRes(bk,s);
    if(m.placeholders.gs)stampRes(g,s);if(m.placeholders.gd)stampRes(g,d);
    return {name:m.name,d,g,s,par:{type:m.type,vto:m.vto,kp:m.kp,lambda:m.lambda,w:m.w,l:m.l,gmin},cgs:m.cgs,cgd:m.cgd,
      dd:at(d,d),dg:at(d,g),ds:at(d,s),sd:at(s,d),sg:at(s,g),ss:at(s,s)};
  });
  const bjts=nl.bjts.map(q=>{
    const c=idx(q.collector),b=idx(q.base),e=idx(q.emitter);
    for(const [a,b2] of [[b,e],[b,c],[c,e]])if(a!==b2)stampRes(a,b2);
    const nodes=[c,b,e];
    return {name:q.name,c,b,e,par:{type:q.type,is:q.is,bf:q.bf,br:q.br,gmin},cap:{type:q.type,is:q.is,bf:q.bf,br:q.br,cje:q.cje,vje:q.vje,mje:q.mje,cjc:q.cjc,vjc:q.vjc,mjc:q.mjc,tf:q.tf,tr:q.tr},
      vcrit:bjtVcrit(q.is,BJT_DEFAULTS.vt),sign:q.type==='pnp'?-1:1,pos:nodes.map(r=>nodes.map(col=>at(r,col)))};
  });
  const switches=nl.switches.map(w=>{
    const p=idx(w.p),n=idx(w.n),cp=idx(w.cp),cn=idx(w.cn);
    stampRes(p,n);subtract(p,cp,1);subtract(p,cn,-1);subtract(n,cp,-1);subtract(n,cn,1);
    return {name:w.name,p,n,cp,cn,par:{vt:w.vt,vh:w.vh,ron:w.ron,roff:w.roff},pp:at(p,p),pn:at(p,n),np:at(n,p),nn:at(n,n),pcp:at(p,cp),pcn:at(p,cn),ncp:at(n,cp),ncn:at(n,cn)};
  });
  const volt=(x,i)=>i<0?0:x[i];

  /* ---- device capacitor elements: (a,b) nodes, charge q(v) and capacitance c(v) of the voltage v = V(a) - V(b) ---- */
  const caps=[];
  diodes.forEach((d,k)=>caps.push({a:d.p,b:d.n,eval:v=>diodeCharge(v,d.cap),src:{kind:'d',k}}));
  fets.forEach((f,k)=>{
    if(f.cgs>0)caps.push({a:f.g,b:f.s,eval:v=>({q:f.cgs*v,c:f.cgs}),src:{kind:'x'}});
    if(f.cgd>0)caps.push({a:f.g,b:f.d,eval:v=>({q:f.cgd*v,c:f.cgd}),src:{kind:'x'}});
  });
  bjts.forEach((q,k)=>{
    caps.push({a:q.b,b:q.e,eval:v=>{const r=bjtCharges(v,0,q.cap);return {q:r.qbe,c:r.cbe};},src:{kind:'be',k}});
    caps.push({a:q.b,b:q.c,eval:v=>{const r=bjtCharges(0,v,q.cap);return {q:r.qbc,c:r.cbc};},src:{kind:'bc',k}});
  });
  // the pattern positions of a capacitor stamp (a,b) live in G (placeholders cover every device node pair); capacitors between two device
  // nodes always find them: diode a-k, MOSFET g-s / g-d (G__ placeholder), BJT b-e / b-c.
  for(const cp of caps){cp.aa=at(cp.a,cp.a);cp.bb=at(cp.b,cp.b);cp.ab=at(cp.a,cp.b);cp.ba=at(cp.b,cp.a);}

  // initial state
  let x0,initial;
  // tighter than the DC default (reltol 1e-3 stops Newton early): the transient must start from a true equilibrium, otherwise it drifts
  const dcOpt={reltol:1e-9,vntol:1e-9,abstol:1e-14,...dc,firstLineIsTitle:parsed.firstLineIsTitle};
  if(!uic){
    const r=solveNonlinearDC(nlDc,{...dcOpt,gmin,nodeset:linearOptions.nodeset});
    if(!r.converged)throw Object.assign(new Error(`The initial operating point did not converge (${r.reason}); use UIC or fix the bias`),{code:'TRAN_OP_NOT_CONVERGED'});
    x0=new Float64Array(size);for(const [n,i] of nodeIdx)x0[i]=r.nodeVoltages[n];for(const [n,i] of brIdx)x0[i]=r.branchCurrents[n];initial='dc-op';
  }else{
    const u=solveNonlinearDC(forcedText(parsed.uicText),{...dcOpt,gmin,nodeset:linearOptions.nodeset});
    if(!u.converged)throw Object.assign(new Error(`The UIC operating point did not converge (${u.reason})`),{code:'TRAN_OP_NOT_CONVERGED'});
    x0=new Float64Array(size);for(const [n,i] of nodeIdx)x0[i]=u.nodeVoltages[n];
    for(const [n,i] of brIdx)x0[i]=parsed.ics[n]?parsed.ics[n].value:u.branchCurrents[n];
    initial='uic';
  }

  // time-varying right-hand side
  const gi=n=>n==='0'?-1:nodeIdx.get(n);
  const srcs=parsed.sources.map(s=>{
    const e=[];if(s.type==='V')e.push([brIdx.get(s.name),1]);
    else{const p=gi(s.from),q=gi(s.to);if(p>=0)e.push([p,-1]);if(q>=0)e.push([q,1]);}
    return {wave:s.wave,e,w0:evalWaveform(s.wave,0)};
  });
  const bAt=t=>{const b=Float64Array.from(sys.b);for(const s of srcs){const d=evalWaveform(s.wave,t)-s.w0;if(d!==0)for(const [i,c] of s.e)b[i]+=c*d;}return b;};
  let hard=[];const maxBp=Math.min(opt.maxSteps,1e6);let bpOverflow=false;
  for(const s of srcs){const b=waveformBreakpoints(s.wave,tstop,maxBp);if(b===null){bpOverflow=true;break;}hard.push(...b);if(hard.length>maxBp){bpOverflow=true;break;}}
  const tolT=Math.max(hmin,1e-9*tstep);
  hard.sort((a,b)=>a-b);hard=hard.filter((t,i)=>i===0||t-hard[i-1]>tolT);
  let hSin=Infinity;for(const s of srcs)if(s.wave.kind==='SIN')hSin=Math.min(hSin,1/(20*s.wave.freq));

  const stats={accepted:0,rejected:0,factorizations:0,restarts:0,newtonIterations:0,newtonFailures:0};
  const time=[],xs=[];
  const baseResult={converged:false,reason:'',method:opt.method,tran,initial,breakpoints:hard.slice(),stats,devices:{diodes:diodes.length,mosfets:fets.length,bjts:bjts.length,switches:switches.length}};
  const finish=(converged,reason,x)=>{
    const nodeVoltages={'0':new Float64Array(time.length)},branchCurrents={};
    sys.nodes.forEach((n,i)=>{nodeVoltages[n]=Float64Array.from(xs,v=>v[i]);});
    sys.branches.forEach((n,i)=>{branchCurrents[n]=Float64Array.from(xs,v=>v[N+i]);});
    return {...baseResult,converged,reason,time,nodes:sys.nodes.slice(),nodeVoltages,branchCurrents,x};
  };
  if(bpOverflow)return finish(false,'max-steps',x0);

  /* ---- device state evaluation at a solution vector ---- */
  const junctions=x=>({
    vs:Float64Array.from(diodes,d=>volt(x,d.p)-volt(x,d.n)),
    fs:Float64Array.from(fets.flatMap(f=>[volt(x,f.g)-volt(x,f.s),volt(x,f.d)-volt(x,f.s)])),
    bs:Float64Array.from(bjts.flatMap(q=>[volt(x,q.b)-volt(x,q.e),volt(x,q.b)-volt(x,q.c)]))});
  /** static nonlinear node currents at x (KCL contributions of the devices) */
  const staticCurrents=x=>{
    const f=new Float64Array(size);
    for(const d of diodes){const i=diodeEval(volt(x,d.p)-volt(x,d.n),d.par).i;if(d.p>=0)f[d.p]+=i;if(d.n>=0)f[d.n]-=i;}
    for(const m of fets){const e=mosfetEval(volt(x,m.g)-volt(x,m.s),volt(x,m.d)-volt(x,m.s),m.par);if(m.d>=0)f[m.d]+=e.id;if(m.s>=0)f[m.s]-=e.id;}
    for(const q of bjts){const e=bjtEval(volt(x,q.b)-volt(x,q.e),volt(x,q.b)-volt(x,q.c),q.par);if(q.c>=0)f[q.c]+=e.ic;if(q.b>=0)f[q.b]+=e.ib;if(q.e>=0)f[q.e]+=e.ie;}
    for(const w of switches){const i=switchEval(volt(x,w.cp)-volt(x,w.cn),w.par).g*(volt(x,w.p)-volt(x,w.n));if(w.p>=0)f[w.p]+=i;if(w.n>=0)f[w.n]-=i;}
    return f;
  };
  const capCharges=x=>caps.map(cp=>cp.eval(volt(x,cp.a)-volt(x,cp.b)).q);

  const vals=new Float64Array(base.length),Cv=C.values;
  const fact=createSparseFactorization(G);   // pattern (and a nonsingular first factorisation) from the original G with its 1 S placeholders
  const prodC=x=>{const y=new Float64Array(size);matvecAdd(C,x,y);return y;};
  const prodG=x=>{const y=new Float64Array(size);matvecAdd({...G,values:base},x,y);return y;};

  /** One implicit step from state `st` to time tNew with step h; returns {ok,x,reason}. */
  function newtonStep(st,tNew,h,kind,bNew){
    const alpha=kind==='be'?1/h:2/h;
    let x=Float64Array.from(st.x);
    const lim=junctions(x),vs=lim.vs,fs=lim.fs,bs=lim.bs;
    const rhs=new Float64Array(size),constBase=new Float64Array(size);
    // terms that do not depend on the iterate: b(t'), alpha C x_n, and for trap b_n - G x_n - i_nl(x_n)
    for(let i=0;i<size;i++)constBase[i]=bNew[i]+alpha*st.Cx[i];
    if(kind==='trap')for(let i=0;i<size;i++)constBase[i]+=st.b[i]-st.Gx[i]-st.fnl[i];
    for(let iter=1;iter<=maxNewton;iter++){
      stats.newtonIterations++;
      vals.set(base);for(let k=0;k<vals.length;k++)vals[k]+=alpha*Cv[k];
      rhs.set(constBase);
      diodes.forEach((d,k)=>{
        const e=diodeEval(vs[k],d.par),ieq=e.i-e.g*vs[k];
        if(d.pp>=0)vals[d.pp]+=e.g;if(d.nn>=0)vals[d.nn]+=e.g;if(d.pn>=0)vals[d.pn]-=e.g;if(d.np>=0)vals[d.np]-=e.g;
        if(d.p>=0)rhs[d.p]-=ieq;if(d.n>=0)rhs[d.n]+=ieq;
      });
      fets.forEach((f,k)=>{
        const e=mosfetEval(fs[2*k],fs[2*k+1],f.par),ieq=e.id-e.gm*fs[2*k]-e.gds*fs[2*k+1],gs=e.gm+e.gds;
        if(f.dd>=0)vals[f.dd]+=e.gds;if(f.dg>=0)vals[f.dg]+=e.gm;if(f.ds>=0)vals[f.ds]-=gs;
        if(f.sd>=0)vals[f.sd]-=e.gds;if(f.sg>=0)vals[f.sg]-=e.gm;if(f.ss>=0)vals[f.ss]+=gs;
        if(f.d>=0)rhs[f.d]-=ieq;if(f.s>=0)rhs[f.s]+=ieq;
      });
      switches.forEach(w=>{   // switch: i = g(vc) v linearised at the previous iterate (no limiting: the conductance is a smooth function of the control voltage)
        const v0=volt(x,w.p)-volt(x,w.n),vc0=volt(x,w.cp)-volt(x,w.cn),e=switchEval(vc0,w.par),gc=e.dg*v0,ieq=-gc*vc0;
        if(w.pp>=0)vals[w.pp]+=e.g;if(w.pn>=0)vals[w.pn]-=e.g;if(w.np>=0)vals[w.np]-=e.g;if(w.nn>=0)vals[w.nn]+=e.g;
        if(w.pcp>=0)vals[w.pcp]+=gc;if(w.pcn>=0)vals[w.pcn]-=gc;if(w.ncp>=0)vals[w.ncp]-=gc;if(w.ncn>=0)vals[w.ncn]+=gc;
        if(w.p>=0)rhs[w.p]-=ieq;if(w.n>=0)rhs[w.n]+=ieq;
      });
      bjts.forEach((q,k)=>{
        const vbe=bs[2*k],vbc=bs[2*k+1],e=bjtEval(vbe,vbc,q.par);
        const I=[e.ic,e.ib,e.ie],dBe=[e.dIcDvbe,e.dIbDvbe,-(e.dIcDvbe+e.dIbDvbe)],dBc=[e.dIcDvbc,e.dIbDvbc,-(e.dIcDvbc+e.dIbDvbc)],nodes=[q.c,q.b,q.e];
        for(let r=0;r<3;r++){
          const ieq=I[r]-dBe[r]*vbe-dBc[r]*vbc,row=q.pos[r];
          if(row[0]>=0)vals[row[0]]+=-dBc[r];if(row[1]>=0)vals[row[1]]+=dBe[r]+dBc[r];if(row[2]>=0)vals[row[2]]+=-dBe[r];
          if(nodes[r]>=0)rhs[nodes[r]]-=ieq;
        }
      });
      // device capacitors linearised at the (limited) junction voltages of this iteration; MOSFET gate capacitances at the iterate
      caps.forEach((cp,j)=>{
        let v0;
        if(cp.src.kind==='d')v0=vs[cp.src.k];else if(cp.src.kind==='be')v0=bs[2*cp.src.k];else if(cp.src.kind==='bc')v0=bs[2*cp.src.k+1];else v0=volt(x,cp.a)-volt(x,cp.b);
        const e=cp.eval(v0),g=alpha*e.c,k0=alpha*(e.q-e.c*v0-st.q[j]);
        if(cp.aa>=0)vals[cp.aa]+=g;if(cp.bb>=0)vals[cp.bb]+=g;if(cp.ab>=0)vals[cp.ab]-=g;if(cp.ba>=0)vals[cp.ba]-=g;
        if(cp.a>=0)rhs[cp.a]-=k0;if(cp.b>=0)rhs[cp.b]+=k0;
      });
      let xn;
      try{fact.refactor(vals);stats.factorizations++;xn=fact.solve(rhs);}
      catch(err){return {ok:false,reason:/nonfinite|non-finite/i.test(err.message)?'non-finite':'singular'};}
      let limited=false,ok=iter>1,maxDx=0;
      const vsn=new Float64Array(vs.length),fsn=new Float64Array(fs.length),bsn=new Float64Array(bs.length);
      diodes.forEach((d,k)=>{const r=limitDiodeVoltage(volt(xn,d.p)-volt(xn,d.n),vs[k],d);vsn[k]=r.v;if(r.limited)limited=true;});
      fets.forEach((f,k)=>{
        const a=limitFetVoltage(volt(xn,f.g)-volt(xn,f.s),fs[2*k]),b2=limitFetVoltage(volt(xn,f.d)-volt(xn,f.s),fs[2*k+1]);
        fsn[2*k]=a.v;fsn[2*k+1]=b2.v;if(a.limited||b2.limited)limited=true;
      });
      bjts.forEach((q,k)=>{
        const p=q.sign,a=limitJunction(p*(volt(xn,q.b)-volt(xn,q.e)),p*bs[2*k],BJT_DEFAULTS.vt,q.vcrit),b2=limitJunction(p*(volt(xn,q.b)-volt(xn,q.c)),p*bs[2*k+1],BJT_DEFAULTS.vt,q.vcrit);
        bsn[2*k]=p*a.v;bsn[2*k+1]=p*b2.v;if(a.limited||b2.limited)limited=true;
      });
      for(let i=0;i<size;i++){
        const dx=Math.abs(xn[i]-x[i]);maxDx=Math.max(maxDx,dx);
        if(!(dx<=(i<N?opt.vntol:opt.abstol)+opt.reltol*Math.abs(xn[i])))ok=false;
      }
      x=xn;vs.set(vsn);fs.set(fsn);bs.set(bsn);
      if(!Number.isFinite(maxDx))return {ok:false,reason:'non-finite'};
      if(ok&&!limited)return {ok:true,x};
    }
    return {ok:false,reason:'newton'};
  }

  // LTE columns: node voltages and inductor currents
  const lte=[],lteTol=[];
  for(let i=0;i<N;i++){lte.push(i);lteTol.push(opt.vntol);}
  for(const c of sys.components)if(c.type==='L'){lte.push(brIdx.get(c.name));lteTol.push(opt.abstol);}
  const errNorm=(est,xNew,xOld)=>{let m=0;for(let k=0;k<lte.length;k++){const j=lte[k],e=Math.abs(est(j))/(opt.trtol*(opt.reltol*Math.max(Math.abs(xNew[j]),Math.abs(xOld[j]))+lteTol[k]));if(!(e<=m))m=Number.isNaN(e)?Infinity:e;}return m;};

  const hStart=Math.min(hmax,tstep)/10;
  let t=0,x=x0,hctrl=hStart,hi=0,hist=[{t,x}],m=1;
  let st={x,Cx:prodC(x),Gx:prodG(x),b:bAt(0),fnl:staticCurrents(x),q:capCharges(x)};
  const store=()=>{if(t>=tstart-tolT){time.push(t);xs.push(Float64Array.from(x));}};
  store();
  let attempts=0;
  try{
    while(t<tstop-tolT){
      if(++attempts>opt.maxSteps)return finish(false,'max-steps',x);
      while(hi<hard.length&&hard[hi]<=t+tolT)hi++;
      let nextHard=hi<hard.length?hard[hi]:Infinity,nextGrid=(Math.floor(t/tstep+1e-9)+1)*tstep;
      if(Math.abs(nextGrid-nextHard)<=tolT)nextGrid=nextHard;
      let target=Math.min(nextHard,nextGrid,tstop);
      if(tstart>t+tolT&&tstart<target-tolT)target=tstart;
      const isHard=target===nextHard,dist=target-t;
      let h,landing=false;
      if(opt.fixedStep){h=dist;landing=true;}
      else{
        const ht=Math.min(hctrl,hmax,hSin);
        if(dist<=1.1*ht+tolT){h=dist;landing=true;}else if(dist<2*ht){h=dist/2;}else h=ht;
      }
      if(h<hmin&&!landing)return finish(false,'timestep-too-small',x);
      const tNew=landing?target:t+h,kind=(opt.method==='be'||m===1)?'be':'trap',bNew=bAt(tNew);
      const r=newtonStep(st,tNew,h,kind,bNew);
      if(!r.ok){
        if(r.reason==='non-finite')return finish(false,'non-finite',x);
        stats.newtonFailures++;stats.rejected++;
        hctrl=Math.min(hctrl,h)/4;
        if(opt.fixedStep||hctrl<hmin)return finish(false,r.reason==='newton'?'newton-failed':r.reason,x);
        continue;
      }
      const xNew=r.x;
      let err=0,haveEst=false;
      if(!opt.fixedStep){
        if(kind==='be'&&m>=2){
          const [p1,p2]=[hist.at(-1),hist.at(-2)];
          err=errNorm(j=>{const f01=(xNew[j]-p1.x[j])/(tNew-p1.t),f12=(p1.x[j]-p2.x[j])/(p1.t-p2.t);return h*h*(f01-f12)/(tNew-p2.t);},xNew,x);haveEst=true;
        }else if(kind==='trap'&&m>=3){
          const p1=hist.at(-1),p2=hist.at(-2),p3=hist.at(-3);
          err=errNorm(j=>{
            const f01=(xNew[j]-p1.x[j])/(tNew-p1.t),f12=(p1.x[j]-p2.x[j])/(p1.t-p2.t),f23=(p2.x[j]-p3.x[j])/(p2.t-p3.t);
            const g0=(f01-f12)/(tNew-p2.t),g1=(f12-f23)/(p1.t-p3.t);
            return 0.5*h*h*h*(g0-g1)/(tNew-p3.t);},xNew,x);haveEst=true;
        }
      }
      const order=kind==='be'?1:2;
      if(haveEst&&err>1){
        stats.rejected++;
        const f=Number.isFinite(err)?Math.max(0.1,0.9*Math.pow(err,-1/(order+1))):0.1;
        hctrl=Math.min(hctrl,h)*Math.min(f,0.9);
        if(hctrl<hmin)return finish(false,'timestep-too-small',x);
        continue;
      }
      stats.accepted++;
      if(!opt.fixedStep){
        const f=haveEst?Math.min(2,0.9*Math.pow(Math.max(err,1e-12),-1/(order+1))):2;
        if(h<hctrl){hctrl=f>=1?Math.max(hctrl,h*f):Math.min(hctrl,h*f);}
        else if(!(f>=0.85&&f<1.3))hctrl=h*f;
        hctrl=Math.min(hctrl,hmax);
      }
      const qNew=capCharges(xNew);
      t=landing?target:tNew;x=xNew;
      hist.push({t,x});if(hist.length>3)hist.shift();m++;
      store();
      if(landing&&isHard&&hi<hard.length&&Math.abs(hard[hi]-t)<=tolT){hi++;hist=[{t,x}];m=1;stats.restarts++;hctrl=hStart;}
      st={x,Cx:prodC(x),Gx:prodG(x),b:bNew,fnl:staticCurrents(x),q:qNew};
    }
  }catch(error){
    if(error&&/singular|nonfinite|non-finite|pivot/i.test(error.message))return finish(false,/nonfinite|non-finite/i.test(error.message)?'non-finite':'singular',x);
    throw error;
  }
  return finish(true,'converged',x);
}
