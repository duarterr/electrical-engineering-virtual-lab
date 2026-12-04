/**
 * Native bipolar-junction-transistor large-signal model: the textbook Ebers-Moll (transport form) equations.
 * Written from first principles; no third-party simulator source was consulted.
 *
 * Units: volts, amperes, siemens. Terminal voltages vbe = V(b)-V(e), vbc = V(b)-V(c); ic, ib are the currents entering the
 * collector and base terminals, ie = -(ic+ib) enters the emitter. NPN uses the voltages directly; PNP is the mirror device:
 * every voltage and current changes sign (vbeE = -vbe, vbcE = -vbc, i = -iE), the same parameters apply.
 *
 *   If = Is (exp(vbe/Vt) - 1)      Ir = Is (exp(vbc/Vt) - 1)
 *   ic = If - Ir (1 + 1/BR)        ib = If/BF + Ir/BR
 * (equivalently ic = Is (exp(vbe/Vt) - exp(vbc/Vt)) - Is/BR (exp(vbc/Vt) - 1)). Forward gain BF = ic/ib in forward-active operation,
 * reverse gain BR. A junction gmin conductance is added across each junction (b-e and b-c). No Early effect, no emitter/base/collector
 * resistances, no high-injection roll-off, no capacitances, no temperature scaling (Vt fixed as in the diode model).
 * The exponential is continued linearly beyond DIODE_MAX_EXPONENT (same rule as diode-model.js) so currents and derivatives stay finite.
 */
import {DIODE_DEFAULTS,DIODE_MAX_EXPONENT} from './diode-model.js';

export const BJT_DEFAULTS=Object.freeze({is:1e-16,bf:100,br:1,vt:DIODE_DEFAULTS.Vt,gmin:1e-12});
/** Junction bias (volts, NPN-equivalent) above which a junction is reported as "on" in the region label only (informational). */
export const BJT_REGION_THRESHOLD=0.5;

/** Throws RangeError unless is, bf, br, vt are finite and > 0 and gmin is finite and >= 0. */
export function validateBjtParams({type,is,bf,br,vt=BJT_DEFAULTS.vt,gmin=0}){
  if(type!=='npn'&&type!=='pnp')throw new RangeError("BJT type must be 'npn' or 'pnp'");
  const pos=(v,name)=>{if(typeof v!=='number'||!Number.isFinite(v)||!(v>0))throw new RangeError(`BJT parameter ${name} must be a finite number > 0 (received ${v})`);};
  pos(is,'is');pos(bf,'bf');pos(br,'br');pos(vt,'vt');
  if(typeof gmin!=='number'||!Number.isFinite(gmin)||gmin<0)throw new RangeError(`BJT parameter gmin must be a finite number >= 0 (received ${gmin})`);
}
function expc(x){
  if(x<=DIODE_MAX_EXPONENT){const e=Math.exp(x);return {e,em1:e-1};}
  const e0=Math.exp(DIODE_MAX_EXPONENT);return {e:e0,em1:e0*(1+x-DIODE_MAX_EXPONENT)-1};
}

/**
 * Terminal currents and the 2x2 Jacobian of (ic, ib) with respect to (vbe, vbc) at (vbe, vbc).
 * @param {{type:'npn'|'pnp',is?:number,bf?:number,br?:number,vt?:number,gmin?:number}} params
 * @returns {{ic:number,ib:number,ie:number,dIcDvbe:number,dIcDvbc:number,dIbDvbe:number,dIbDvbc:number,gm:number,region:string}}
 */
export function bjtEval(vbe,vbc,params){
  const par={...BJT_DEFAULTS,...params};validateBjtParams(par);
  for(const [name,v] of [['vbe',vbe],['vbc',vbc]])if(typeof v!=='number'||!Number.isFinite(v))throw new RangeError(`BJT ${name} must be finite (received ${v})`);
  const p=par.type==='pnp'?-1:1,ve=p*vbe,vc=p*vbc,{is,bf,br,vt,gmin}=par;
  const f=expc(ve/vt),r=expc(vc/vt),If=is*f.em1,Ir=is*r.em1,gf=is*f.e/vt,gr=is*r.e/vt;
  const ic=If-Ir*(1+1/br)-gmin*vc,ib=If/bf+Ir/br+gmin*ve+gmin*vc;
  const dIcDvbe=gf,dIcDvbc=-gr*(1+1/br)-gmin,dIbDvbe=gf/bf+gmin,dIbDvbc=gr/br+gmin;
  const on=BJT_REGION_THRESHOLD,region=ve>on?(vc>on?'saturation':'forward-active'):(vc>on?'reverse-active':'cutoff');
  return {ic:p*ic,ib:p*ib,ie:-p*(ic+ib)+0,dIcDvbe,dIcDvbc,dIbDvbe,dIbDvbc,gm:dIcDvbe,region};
}

/** Critical junction voltage (NPN-equivalent) for step limiting, as the diode: Vt ln(Vt / (sqrt(2) Is)). */
export function bjtVcrit(is,vt=BJT_DEFAULTS.vt){return vt*Math.log(vt/(Math.SQRT2*is));}

/** Transport currents If, Ir and their conductances gf = dIf/dvbe, gr = dIr/dvbc of an NPN-equivalent device (no gmin). */
export function bjtJunctionCurrents(vbe,vbc,{is,bf,br,vt=BJT_DEFAULTS.vt}){
  validateBjtParams({type:'npn',is,bf,br,vt});
  for(const [name,v] of [['vbe',vbe],['vbc',vbc]])if(typeof v!=='number'||!Number.isFinite(v))throw new RangeError(`BJT ${name} must be finite (received ${v})`);
  const f=expc(vbe/vt),r=expc(vbc/vt);
  return {If:is*f.em1,Ir:is*r.em1,gf:is*f.e/vt,gr:is*r.e/vt};
}
