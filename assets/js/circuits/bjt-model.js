/**
 * Native bipolar-junction-transistor model: Ebers-Moll and a DC Gummel-Poon base-charge subset.
 * Written from first principles; no third-party simulator source was consulted.
 *
 * Units: volts, amperes, siemens. Terminal voltages vbe = V(b)-V(e), vbc = V(b)-V(c); ic, ib are the currents entering the
 * collector and base terminals, ie = -(ic+ib) enters the emitter. NPN uses the voltages directly; PNP is the mirror device:
 * every voltage and current changes sign (vbeE = -vbe, vbcE = -vbc, i = -iE), the same parameters apply.
 *
 *   If = Is (exp(vbe/Vt) - 1)      Ir = Is (exp(vbc/Vt) - 1)
 *   ic = If - Ir (1 + 1/BR)        ib = If/BF + Ir/BR
 * (equivalently ic = Is (exp(vbe/Vt) - exp(vbc/Vt)) - Is/BR (exp(vbc/Vt) - 1)). Forward gain BF = ic/ib in forward-active operation,
 * reverse gain BR. Optional Gummel-Poon replaces the transport current If-Ir by (If-Ir)/qb, where
 * qb = (1 + sqrt(1 + 4 (If/IKF + Ir/IKR))) / (2 (1-vbc/VAF-vbe/VAR)). Zero disables each correction.
 * A junction gmin conductance is added across each junction (b-e and b-c). No emitter/base/collector resistances,
 * leakage, capacitances or temperature scaling (Vt fixed as in the diode model). See docs/GUMMEL-POON.md for domain and limits.
 * The exponential is continued linearly beyond DIODE_MAX_EXPONENT (same rule as diode-model.js) so currents and derivatives stay finite.
 */
import {DIODE_DEFAULTS,DIODE_MAX_EXPONENT} from './diode-model.js';

export const BJT_DEFAULTS=Object.freeze({is:1e-16,bf:100,br:1,vt:DIODE_DEFAULTS.Vt,gmin:1e-12,vaf:0,var:0,ikf:0,ikr:0});
export const BJT_MODELS=Object.freeze(['ebers-moll','gummel-poon']);
export const BJT_GP_PARAMETERS=Object.freeze(['vaf','var','ikf','ikr']);
const gpEffectsOn=params=>BJT_GP_PARAMETERS.some(k=>(params[k]??0)>0);
/** Junction bias (volts, NPN-equivalent) above which a junction is reported as "on" in the region label only (informational). */
export const BJT_REGION_THRESHOLD=0.5;

/** Validates polarity, gains, thermal voltage and optional nonnegative DC base-charge parameters. */
export function validateBjtParams({type,is,bf,br,vt=BJT_DEFAULTS.vt,gmin=0,vaf=0,var:reverseEarly=0,ikf=0,ikr=0,bjtModel}){
  if(type!=='npn'&&type!=='pnp')throw new RangeError("BJT type must be 'npn' or 'pnp'");
  const pos=(v,name)=>{if(typeof v!=='number'||!Number.isFinite(v)||!(v>0))throw new RangeError(`BJT parameter ${name} must be a finite number > 0 (received ${v})`);};
  pos(is,'is');pos(bf,'bf');pos(br,'br');pos(vt,'vt');
  for(const [name,value] of [['VAF',vaf],['VAR',reverseEarly],['IKF',ikf],['IKR',ikr]])
    if(typeof value!=='number'||!Number.isFinite(value)||value<0)throw new RangeError(`BJT parameter ${name} must be finite and >= 0 (zero disables it)`);
  if(bjtModel!==undefined&&!BJT_MODELS.includes(bjtModel))throw new RangeError('Unknown BJT model');
  if(bjtModel==='ebers-moll'&&[vaf,reverseEarly,ikf,ikr].some(v=>v>0))throw new RangeError('Ebers-Moll does not accept active Gummel-Poon parameters');
  if(typeof gmin!=='number'||!Number.isFinite(gmin)||gmin<0)throw new RangeError(`BJT parameter gmin must be a finite number >= 0 (received ${gmin})`);
}
/** Optional DC base-charge effects; zero means the Ebers-Moll limit. */
export function hasGummelPoon(params){return params.bjtModel==='gummel-poon'||(params.bjtModel===undefined&&gpEffectsOn(params));}
/** Charges and dynamic analyses of this DC-only extension are not implemented. */
export function assertBjtAnalysis(params,kind){
  if(kind!=='op'&&kind!=='dc'&&hasGummelPoon(params))throw Object.assign(new RangeError(`Gummel-Poon parameters are supported only in OP/DC, not ${kind}`),{code:'BJT_GP_DC_ONLY'});
}
function expc(x){
  if(x<=DIODE_MAX_EXPONENT){const e=Math.exp(x);return {e,em1:e-1};}
  const e0=Math.exp(DIODE_MAX_EXPONENT);return {e:e0,em1:e0*(1+x-DIODE_MAX_EXPONENT)-1};
}
function chargeDomain(ve,vc,forward,reverse,par){
  const af=par.vaf>0?1/par.vaf:0,ar=par.var>0?1/par.var:0;
  const kf=par.ikf>0?1/par.ikf:0,kr=par.ikr>0?1/par.ikr:0;
  return {af,ar,kf,kr,den:1-vc*af-ve*ar,arg:1+4*(forward*kf+reverse*kr)};
}
/** Domain predicate for validated model parameters, used by Newton damping. */
export function bjtBiasInDomain(vbe,vbc,params){
  if(!Number.isFinite(vbe)||!Number.isFinite(vbc))return false;
  if(!gpEffectsOn(params))return true;
  const p=params.type==='pnp'?-1:1,ve=p*vbe,vc=p*vbc,vt=params.vt??BJT_DEFAULTS.vt;
  const {den,arg}=chargeDomain(ve,vc,params.is*expc(ve/vt).em1,params.is*expc(vc/vt).em1,params);
  return den>0&&arg>0&&Number.isFinite(den)&&Number.isFinite(arg);
}

/**
 * Terminal currents and the 2x2 Jacobian of (ic, ib) with respect to (vbe, vbc) at (vbe, vbc).
 * @param {{type:'npn'|'pnp',is?:number,bf?:number,br?:number,vt?:number,gmin?:number,bjtModel?:string,vaf?:number,var?:number,ikf?:number,ikr?:number}} params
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
  if(gpEffectsOn(par)){
    // Published level-1 DC normalization, independently differentiated here.
    // The additive base-junction currents retain their Ebers-Moll definition.
    const {af,ar,kf,kr,den,arg}=chargeDomain(ve,vc,If,Ir,par);
    if(!(den>0)||!(arg>0)||![den,arg].every(Number.isFinite))throw Object.assign(new RangeError('BJT Gummel-Poon base-charge domain requires finite D > 0 and 1 + 4*q2 > 0'),{code:'BJT_GP_DOMAIN'});
    const root=Math.sqrt(arg),charge=0.5*(1+root),inverseQ=den/charge;
    const dqBe=gf*kf/root,dqBc=gr*kr/root;
    const dInverseBe=(-ar-inverseQ*dqBe)/charge,dInverseBc=(-af-inverseQ*dqBc)/charge;
    const transport=If-Ir;
    const collector=transport*inverseQ-Ir/br-gmin*vc;
    const dCollectorBe=gf*inverseQ+transport*dInverseBe;
    const dCollectorBc=-gr*inverseQ+transport*dInverseBc-gr/br-gmin;
    if(![collector,dCollectorBe,dCollectorBc].every(Number.isFinite))throw Object.assign(new RangeError('Nonfinite BJT Gummel-Poon result'),{code:'NONFINITE_RESULT'});
    return {ic:p*collector,ib:p*ib,ie:-p*(collector+ib)+0,dIcDvbe:dCollectorBe,dIcDvbc:dCollectorBc,dIbDvbe,dIbDvbc,gm:dCollectorBe,region};
  }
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
