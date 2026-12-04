/**
 * Nonlinear DC operating point (diodes + R L V I) by damped Newton-Raphson on the MNA system.
 * Unknowns x = [node voltages; branch currents of V/L]. Linear part: G x = b (assembled once).
 * Each diode k (v = x_p - x_n, current i(v) from anode p to cathode n) is linearised at v0:
 *   i(v) ~ g v + Ieq,  g = di/dv(v0),  Ieq = i(v0) - g v0
 * and stamped as conductance g between p,n plus RHS b_p -= Ieq, b_n += Ieq. Newton: solve the
 * linearised system, then limit each junction voltage (limitJunction) before relinearising.
 * Convergence (iteration > 1, no limiting): |dx_i| <= tol_i + reltol |x_i|, tol = vntol (nodes) or abstol (branches).
 * Fallbacks (standard homotopies): gmin stepping (node-to-ground shunt 1e-2 ... 1e-12, then 0, warm
 * started) and source stepping (independent sources scaled s: 0 -> 1, adaptive step).
 * The sparsity pattern is fixed: diode stamp positions exist as structural entries via placeholder
 * resistors, so numeric refactorisation reuses the symbolic analysis.
 */
import {assembleLinearNetlist,solveLinearDC} from './linear-netlist.js';
import {parseNetlist} from './nonlinear-netlist.js';
import {diodeEval,junctionVcrit,limitJunction,DIODE_DEFAULTS} from './diode-model.js';
import {createSparseFactorization} from '../core/sparse.js';

export const NONLINEAR_DC_DEFAULTS=Object.freeze({reltol:1e-3,vntol:1e-6,abstol:1e-12,gmin:1e-12,maxIter:100,gminStepping:false,sourceStepping:false});
function normalizeOptions(o={}){
  if(o===null||typeof o!=='object')throw new TypeError('options must be an object');
  const r={...NONLINEAR_DC_DEFAULTS,...o};
  for(const k of ['reltol','vntol','abstol'])if(typeof r[k]!=='number'||!(r[k]>0)||!Number.isFinite(r[k]))throw new RangeError(`options.${k} must be a finite number > 0`);
  if(typeof r.gmin!=='number'||!(r.gmin>=0)||!Number.isFinite(r.gmin))throw new RangeError('options.gmin must be a finite number >= 0');
  if(!Number.isInteger(r.maxIter)||r.maxIter<1)throw new RangeError('options.maxIter must be an integer >= 1');
  r.gminStepping=Boolean(r.gminStepping);r.sourceStepping=Boolean(r.sourceStepping);
  return r;
}
const find=(G,col,row)=>{for(let p=G.colPtr[col];p<G.colPtr[col+1];p++)if(G.rowIndex[p]===row)return p;return -1;};

/**
 * @param {string|object} input netlist text or the result of parseNetlist
 * @param {{reltol?:number,vntol?:number,abstol?:number,gmin?:number,maxIter?:number,gminStepping?:boolean,sourceStepping?:boolean,firstLineIsTitle?:boolean}} [options]
 * @returns {{converged:boolean,reason:string,iterations:number,x:Float64Array,nodes:object[],nodeVoltages:object,branchCurrents:object,
 *   components:object[],diodes:{name:string,v:number,i:number,g:number}[],residual:number,maxKclResidual:number,
 *   maxVoltageConstraintResidual:number,powerBalanceError:number,history:{iter:number,maxDx:number,limited:boolean,phase:string}[]}}
 */
export function solveNonlinearDC(input,options={}){
  const opt=normalizeOptions(options);
  const parsed=typeof input==='string'?parseNetlist(input,{firstLineIsTitle:options.firstLineIsTitle??true}):input;
  if(!parsed||typeof parsed.linearText!=='string'||!Array.isArray(parsed.diodes))throw new TypeError('Expected netlist text or parseNetlist() result');
  // Structural DC validation (floating islands, ideal V/L loops); placeholders make diodes conductive edges.
  solveLinearDC(parsed.linearText,{firstLineIsTitle:parsed.firstLineIsTitle});
  const sys=assembleLinearNetlist(parsed.linearText,{firstLineIsTitle:parsed.firstLineIsTitle});
  const N=sys.nodes.length,size=N+sys.branches.length,nodeIndex=new Map(sys.nodes.map((n,i)=>[n,i]));
  const G=sys.G,base=Float64Array.from(G.values),b=Float64Array.from(sys.b);
  const fact=createSparseFactorization(G); // pattern of the original G (placeholder diodes = 1 S, nonsingular)
  const diodes=parsed.diodes.map(d=>{
    const p=nodeIndex.get(d.anode)??-1,n=nodeIndex.get(d.cathode)??-1;
    const par={Is:d.Is,n:d.n,Vt:DIODE_DEFAULTS.Vt,gmin:opt.gmin};
    const k={name:d.name,p,n,par,nVt:d.n*DIODE_DEFAULTS.Vt,vcrit:junctionVcrit(d.Is,d.n,DIODE_DEFAULTS.Vt),
      pp:p>=0?find(G,p,p):-1,nn:n>=0?find(G,n,n):-1,pn:p>=0&&n>=0?find(G,n,p):-1,np:p>=0&&n>=0?find(G,p,n):-1};
    // remove the 1 S placeholder resistor stamp from the linear base values
    if(k.pp>=0)base[k.pp]-=1;if(k.nn>=0)base[k.nn]-=1;if(k.pn>=0)base[k.pn]+=1;if(k.np>=0)base[k.np]+=1;
    return k;
  });
  const diag=Array.from({length:N},(_,i)=>find(G,i,i));
  const volt=(x,i)=>i<0?0:x[i];
  const values=new Float64Array(base.length),rhs=new Float64Array(size);
  const history=[];let totalIter=0;

  function newton(x0,vs0,{scale=1,shunt=0,phase='newton'}){
    let x=Float64Array.from(x0);const vs=Float64Array.from(vs0);
    for(let iter=1;iter<=opt.maxIter;iter++){
      totalIter++;
      values.set(base);for(let i=0;i<N;i++)if(diag[i]>=0)values[diag[i]]+=shunt;
      for(let i=0;i<size;i++)rhs[i]=b[i]*scale;
      diodes.forEach((d,k)=>{
        const e=diodeEval(vs[k],d.par),ieq=e.i-e.g*vs[k];
        if(d.pp>=0)values[d.pp]+=e.g;if(d.nn>=0)values[d.nn]+=e.g;if(d.pn>=0)values[d.pn]-=e.g;if(d.np>=0)values[d.np]-=e.g;
        if(d.p>=0)rhs[d.p]-=ieq;if(d.n>=0)rhs[d.n]+=ieq;
      });
      let xn;
      try{fact.refactor(values);xn=fact.solve(rhs);}
      catch(err){return {converged:false,reason:/nonfinite|non-finite/i.test(err.message)?'non-finite':'singular',x,vs};}
      let limited=false,maxDx=0,ok=iter>1;
      const vsn=new Float64Array(vs.length);
      diodes.forEach((d,k)=>{
        const vNew=volt(xn,d.p)-volt(xn,d.n),lim=limitJunction(vNew,vs[k],d.nVt,d.vcrit);
        vsn[k]=lim.v;if(lim.limited)limited=true;
      });
      for(let i=0;i<size;i++){
        const dx=Math.abs(xn[i]-x[i]);maxDx=Math.max(maxDx,dx);
        if(!(dx<=(i<N?opt.vntol:opt.abstol)+opt.reltol*Math.abs(xn[i])))ok=false;
      }
      history.push({iter:totalIter,maxDx,limited,phase});
      x=xn;vs.set(vsn);
      if(!Number.isFinite(maxDx))return {converged:false,reason:'non-finite',x,vs};
      if(ok&&!limited)return {converged:true,reason:'converged',x,vs};
    }
    return {converged:false,reason:'max-iterations',x,vs};
  }

  const zero=()=>[new Float64Array(size),new Float64Array(diodes.length)];
  let r=newton(...zero(),{});
  if(!r.converged&&opt.gminStepping){
    let [x,vs]=zero(),res;
    for(const shunt of [1e-2,1e-3,1e-4,1e-5,1e-6,1e-7,1e-8,1e-9,1e-10,1e-11,1e-12,0]){
      res=newton(x,vs,{shunt,phase:'gmin-stepping'});
      if(!res.converged)break;
      x=res.x;vs=res.vs;
    }
    if(res.converged||!opt.sourceStepping)r=res;
  }
  if(!r.converged&&opt.sourceStepping){
    let [x,vs]=zero(),s=0,step=0.1,res={converged:true};
    for(let guard=0;guard<2000&&s<1;guard++){
      const target=Math.min(1,s+step);
      res=newton(x,vs,{scale:target,phase:'source-stepping'});
      if(res.converged){s=target;x=res.x;vs=res.vs;step*=1.5;}
      else{step/=2;if(step<1e-6)break;}
    }
    r=s>=1?res:{...res,converged:false,reason:res.reason};
  }

  // Final bookkeeping at the returned x (true nonlinear residual).
  const x=r.x,res=new Float64Array(size);
  for(let j=0;j<size;j++)for(let p=G.colPtr[j];p<G.colPtr[j+1];p++)res[G.rowIndex[p]]+=base[p]*x[j];
  for(let i=0;i<size;i++)res[i]-=b[i];
  const dres=diodes.map(d=>{
    const v=volt(x,d.p)-volt(x,d.n),e=diodeEval(v,d.par);
    if(d.p>=0)res[d.p]+=e.i;if(d.n>=0)res[d.n]-=e.i;
    return {name:d.name,v,i:e.i,g:e.g};
  });
  let kcl=0,vc=0;for(let i=0;i<N;i++)kcl=Math.max(kcl,Math.abs(res[i]));for(let i=N;i<size;i++)vc=Math.max(vc,Math.abs(res[i]));
  const bIndex=new Map(sys.branches.map((n,i)=>[n,N+i])),V=name=>name==='0'?0:x[nodeIndex.get(name)];
  let pbal=0;
  const components=parsed.components.map(c=>{
    const drop=V(c.from)-V(c.to);
    const current=c.type==='R'?drop/c.value:c.type==='C'?0:c.type==='I'?c.value:x[bIndex.get(c.name)];
    pbal+=drop*current;return {...c,voltageDrop:drop,current,power:drop*current};
  });
  for(const d of dres)pbal+=d.v*d.i;
  const nodeVoltages=Object.fromEntries([['0',0],...sys.nodes.map(n=>[n,V(n)])]);
  const branchCurrents=Object.fromEntries(sys.branches.map(n=>[n,x[bIndex.get(n)]]));
  const finite=[...x].every(Number.isFinite);
  return {converged:r.converged&&finite,reason:finite?r.reason:'non-finite',iterations:totalIter,x,
    nodes:[{name:'0',voltage:0},...sys.nodes.map(name=>({name,voltage:V(name)}))],nodeVoltages,branchCurrents,components,
    diodes:dres,residual:kcl,maxKclResidual:kcl,maxVoltageConstraintResidual:vc,powerBalanceError:pbal,history};
}
