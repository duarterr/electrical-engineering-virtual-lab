// Netlist adapter adding Shockley diodes (D cards, .model D(IS,N)) and level-1 MOSFETs (M cards, .model NMOS|PMOS(VTO,KP,LAMBDA))
// on top of the linear RLCVI + dependent-source parser.
// Strategy: each D card is rewritten to a placeholder 1-ohm resistor R__<name> (same line number) so
// the linear parser/assembler supply node indices, sparsity pattern and structural DC checks.
// Each M card (drain gate source bulk model [W=..] [L=..]) becomes R__<name> d s 1 in place plus, appended before .end,
// G__<name> d s g s 1 (so the Jacobian entries (d,g) and (s,g) exist) and, when bulk differs from source, R__<name>_b b s 1
// (registers the bulk node; the level-1 model has no body effect). The solver subtracts every placeholder stamp again.
// The existing linear API (parseLinearNetlist/solveLinearDC) is unchanged.
import {parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {endOfLineCommentStart} from '../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';
import {parseLinearNetlist,LINEAR_NETLIST_LIMITS} from './linear-netlist.js';
import {DIODE_DEFAULTS,validateDiodeParams} from './diode-model.js';
import {MOSFET_DEFAULTS,validateMosfetParams} from './mosfet-model.js';

export const DIODE_PLACEHOLDER_PREFIX='R__';
export const SUPPORTED_DIODE_MODEL_PARAMS=Object.freeze(['IS','N']);
export const SUPPORTED_MOSFET_MODEL_PARAMS=Object.freeze(['LEVEL','VTO','KP','LAMBDA']);
export const SUPPORTED_MOSFET_INSTANCE_PARAMS=Object.freeze(['W','L']);
export const MOSFET_PLACEHOLDER_PREFIXES=Object.freeze(['R__','G__']);
function fail(code,message,lineNumber){throw Object.assign(new Error(message),{code,...(lineNumber===undefined?{}:{lineNumber})});}

function numberParam(text,label,lineNumber){
  let value;try{value=parseNumber(text);}catch{fail('PARSE_ERROR',`Invalid numeric value for ${label}`,lineNumber);}
  return value;
}
function parseModel(tokens,lineNumber){
  if(tokens.length<3)fail('PARSE_ERROR','Expected .model <name> D(IS=.. N=..) | NMOS(VTO=.. KP=.. LAMBDA=..) | PMOS(...)',lineNumber);
  const name=tokens[1].toLowerCase(),type=tokens[2].toUpperCase();
  if(type==='NMOS'||type==='PMOS')return parseMosModel(name,type,tokens.slice(3),lineNumber);
  if(type!=='D')fail('NETLIST_UNSUPPORTED',`Unsupported .model type "${tokens[2]}" (supported: D, NMOS, PMOS)`,lineNumber);
  const par={Is:DIODE_DEFAULTS.Is,n:DIODE_DEFAULTS.n},seen=new Set();
  for(const tok of tokens.slice(3)){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected PARAM=value in .model, received "${tok}"`,lineNumber);
    const key=m[1].toUpperCase();
    if(!SUPPORTED_DIODE_MODEL_PARAMS.includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported diode model parameter "${m[1]}" (supported: IS, N)`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate diode model parameter ${key}`,lineNumber);
    seen.add(key);
    par[key==='IS'?'Is':'n']=numberParam(m[2],key,lineNumber);
  }
  try{validateDiodeParams({...par,Vt:DIODE_DEFAULTS.Vt});}catch(e){fail('PARSE_ERROR',e.message,lineNumber);}
  return {name,type:'D',Is:par.Is,n:par.n,lineNumber};
}
function parseMosModel(name,type,tokens,lineNumber){
  const par={type:type==='NMOS'?'n':'p',vto:MOSFET_DEFAULTS.vto,kp:MOSFET_DEFAULTS.kp,lambda:MOSFET_DEFAULTS.lambda},seen=new Set();
  for(const tok of tokens){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected PARAM=value in .model, received "${tok}"`,lineNumber);
    const key=m[1].toUpperCase();
    if(!SUPPORTED_MOSFET_MODEL_PARAMS.includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported MOSFET model parameter "${m[1]}" (level 1 supports: ${SUPPORTED_MOSFET_MODEL_PARAMS.join(', ')}; no body effect or capacitances)`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate MOSFET model parameter ${key}`,lineNumber);
    seen.add(key);
    const v=numberParam(m[2],key,lineNumber);
    if(key==='LEVEL'){if(v!==1)fail('NETLIST_UNSUPPORTED','Only MOSFET LEVEL=1 is supported',lineNumber);}
    else par[key.toLowerCase()]=v;
  }
  try{validateMosfetParams({...par,w:MOSFET_DEFAULTS.w,l:MOSFET_DEFAULTS.l});}catch(e){fail('PARSE_ERROR',e.message,lineNumber);}
  return {name,type,mos:par,lineNumber};
}

function parseMosCard(tokens,lineNumber){
  if(tokens.length<6)fail('NETLIST_UNSUPPORTED','Expected Mname drain gate source bulk modelName [W=..] [L=..]',lineNumber);
  const [name,drain,gate,source,bulk,model,...rest]=tokens,out={name,drain,gate,source,bulk,model:model.toLowerCase(),lineNumber};
  const seen=new Set();
  for(const tok of rest){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected W=value or L=value, received "${tok}"`,lineNumber);
    const key=m[1].toUpperCase();
    if(!SUPPORTED_MOSFET_INSTANCE_PARAMS.includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported MOSFET instance parameter "${m[1]}" (supported: W, L)`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate MOSFET instance parameter ${key}`,lineNumber);
    seen.add(key);out[key.toLowerCase()]=numberParam(m[2],key,lineNumber);
  }
  return out;
}

/**
 * Parse a netlist with R C L V I, dependent sources, Dname anode cathode model cards (`.model name D(IS=.. N=..)`) and
 * Mname drain gate source bulk model [W=..] [L=..] cards (`.model name NMOS|PMOS(VTO=.. KP=.. LAMBDA=..)`).
 * @returns {{nodes:string[],components:object[],diodes:{name:string,anode:string,cathode:string,model:string,Is:number,n:number,lineNumber:number}[],
 *   mosfets:{name:string,drain:string,gate:string,source:string,bulk:string,model:string,type:'n'|'p',vto:number,kp:number,lambda:number,w:number,l:number,
 *     lineNumber:number,placeholders:{ds:string,gate:string,bulk:string|null}}[],
 *   models:Map<string,object>,linearText:string,firstLineIsTitle:boolean}}
 */
export function parseNetlist(text,{firstLineIsTitle=true}={}){
  if(typeof text!=='string'||typeof firstLineIsTitle!=='boolean')throw new TypeError('Expected netlist text and boolean firstLineIsTitle');
  if(text.length>LINEAR_NETLIST_LIMITS.maxCharacters)fail('NETLIST_LIMIT','Netlist character limit exceeded');
  const lines=text.split('\n'),out=lines.slice(),models=new Map(),cards=[];
  const clean=i=>{let l=lines[i],c=endOfLineCommentStart(l);if(c>=0)l=l.slice(0,c);return l.trim();};
  let ended=false;
  for(let i=firstLineIsTitle?1:0;i<lines.length;i++){
    const line=clean(i);
    if(!line||line.startsWith('*')||line.startsWith(';'))continue;
    if(/^\.end$/i.test(line))ended=true;
    const isModel=/^\.model(\s|$)/i.test(line),isDiode=/^d/i.test(line),isMos=/^m/i.test(line);
    if(!isModel&&!isDiode&&!isMos&&/^[rg]__/i.test(line))fail('NETLIST_RESERVED_NAME','Element names beginning with R__ or G__ are reserved for internal diode and MOSFET placeholders',i+1);
    if(!isModel&&!isDiode&&!isMos)continue;
    if(ended)fail('NETLIST_UNSUPPORTED','Cards after .end are unsupported',i+1);
    let card=line;const start=i;out[i]='*';
    while(i+1<lines.length&&clean(i+1).startsWith('+')){i++;card+=' '+clean(i).slice(1);out[i]='*';}
    cards.push({isModel,isMos,card,start});
  }
  const diodeCards=[],mosCards=[];
  cards.forEach((c,k)=>{
    const lineNumber=c.start+1,tokens=c.card.replace(/[()]/g,' ').replace(/\s*=\s*/g,'=').split(/\s+/).filter(Boolean);
    if(c.isModel){
      const m=parseModel(tokens,lineNumber);
      if(models.has(m.name))fail('PARSE_ERROR',`Duplicate .model "${m.name}"`,lineNumber);
      models.set(m.name,m);
    }else if(c.isMos){
      mosCards.push({...parseMosCard(tokens,lineNumber),start:c.start});
    }else{
      if(tokens.length!==4)fail('NETLIST_UNSUPPORTED','Expected Dname anode cathode modelName',lineNumber);
      out[c.start]=`${DIODE_PLACEHOLDER_PREFIX}${tokens[0]} ${tokens[1]} ${tokens[2]} 1`;
      diodeCards.push({name:tokens[0],model:tokens[3].toLowerCase(),lineNumber,placeholder:`${DIODE_PLACEHOLDER_PREFIX}${tokens[0]}`});
    }
  });
  const dnames=new Set();
  for(const d of diodeCards){
    if(dnames.has(d.name.toLowerCase()))fail('PARSE_ERROR','Duplicate device name',d.lineNumber);
    dnames.add(d.name.toLowerCase());
    if(!models.has(d.model))fail('PARSE_ERROR',`Unknown diode model "${d.model}"`,d.lineNumber);
    if(models.get(d.model).type!=='D')fail('PARSE_ERROR',`Model "${d.model}" is not a diode model`,d.lineNumber);
  }
  const extra=[];
  const mnames=new Set();
  for(const m of mosCards){
    if(mnames.has(m.name.toLowerCase()))fail('PARSE_ERROR','Duplicate device name',m.lineNumber);
    mnames.add(m.name.toLowerCase());
    const model=models.get(m.model);
    if(!model)fail('PARSE_ERROR',`Unknown MOSFET model "${m.model}"`,m.lineNumber);
    if(!model.mos)fail('PARSE_ERROR',`Model "${m.model}" is not an NMOS/PMOS model`,m.lineNumber);
    const par={...model.mos,w:m.w??MOSFET_DEFAULTS.w,l:m.l??MOSFET_DEFAULTS.l};
    try{validateMosfetParams(par);}catch(e){fail('PARSE_ERROR',e.message,m.lineNumber);}
    m.par=par;m.placeholders={ds:`R__${m.name}`,gate:`G__${m.name}`,bulk:m.bulk.toLowerCase()!==m.source.toLowerCase()?`R__${m.name}_b`:null};
    out[m.start]=`${m.placeholders.ds} ${m.drain} ${m.source} 1`;
    extra.push(`${m.placeholders.gate} ${m.drain} ${m.source} ${m.gate} ${m.source} 1`);
    if(m.placeholders.bulk)extra.push(`${m.placeholders.bulk} ${m.bulk} ${m.source} 1`);
  }
  if(extra.length){
    let at=out.length;
    for(let i=firstLineIsTitle?1:0;i<out.length;i++){const l=out[i].trim();if(/^\.end$/i.test(l.replace(/[;].*$/,'').trim())){at=i;break;}}
    out.splice(at,0,...extra);
  }
  const linearText=out.join('\n'),lin=parseLinearNetlist(linearText,{firstLineIsTitle});
  const byPlaceholder=new Map(diodeCards.map(d=>[d.placeholder.toLowerCase(),d]));
  const mosPlaceholders=new Map(),mosGeometry=new Map();
  for(const m of mosCards){
    for(const p of Object.values(m.placeholders))if(p)mosPlaceholders.set(p.toLowerCase(),m);
  }
  const components=[],diodes=[];
  for(const c of lin.components){
    const owner=mosPlaceholders.get(c.name.toLowerCase());
    if(owner){mosGeometry.set(c.name.toLowerCase(),c);continue;}
    const d=byPlaceholder.get(c.name.toLowerCase());
    if(!d){components.push(c);continue;}
    const m=models.get(d.model);
    diodes.push({name:d.name,anode:c.from,cathode:c.to,model:m.name,Is:m.Is,n:m.n,lineNumber:d.lineNumber,placeholder:c.name});
  }
  const mosfets=mosCards.map(m=>({name:m.name,drain:m.drain,gate:m.gate,source:m.source,bulk:m.bulk,model:m.model,...m.par,lineNumber:m.lineNumber,placeholders:m.placeholders}));
  return {nodes:lin.nodes,components,diodes,mosfets,models,linearText,firstLineIsTitle};
}
