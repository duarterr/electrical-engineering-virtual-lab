// Netlist adapter adding Shockley diodes (D cards, .model D(IS,N)) on top of the linear RLCVI parser.
// Strategy: each D card is rewritten to a placeholder 1-ohm resistor R__<name> (same line number) so
// the linear parser/assembler supply node indices, sparsity pattern and structural DC checks.
// The existing linear API (parseLinearNetlist/solveLinearDC) is unchanged.
import {parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {endOfLineCommentStart} from '../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';
import {parseLinearNetlist,LINEAR_NETLIST_LIMITS} from './linear-netlist.js';
import {DIODE_DEFAULTS,validateDiodeParams} from './diode-model.js';

export const DIODE_PLACEHOLDER_PREFIX='R__';
export const SUPPORTED_DIODE_MODEL_PARAMS=Object.freeze(['IS','N']);
function fail(code,message,lineNumber){throw Object.assign(new Error(message),{code,...(lineNumber===undefined?{}:{lineNumber})});}

function parseModel(tokens,lineNumber){
  if(tokens.length<3)fail('PARSE_ERROR','Expected .model <name> D(IS=.. N=..)',lineNumber);
  const name=tokens[1].toLowerCase(),type=tokens[2];
  if(type.toUpperCase()!=='D')fail('NETLIST_UNSUPPORTED',`Unsupported .model type "${type}" (only D)`,lineNumber);
  const par={Is:DIODE_DEFAULTS.Is,n:DIODE_DEFAULTS.n},seen=new Set();
  for(const tok of tokens.slice(3)){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected PARAM=value in .model, received "${tok}"`,lineNumber);
    const key=m[1].toUpperCase();
    if(!SUPPORTED_DIODE_MODEL_PARAMS.includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported diode model parameter "${m[1]}" (supported: IS, N)`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate diode model parameter ${key}`,lineNumber);
    seen.add(key);
    let value;try{value=parseNumber(m[2]);}catch{fail('PARSE_ERROR',`Invalid numeric value for ${key}`,lineNumber);}
    par[key==='IS'?'Is':'n']=value;
  }
  try{validateDiodeParams({...par,Vt:DIODE_DEFAULTS.Vt});}catch(e){fail('PARSE_ERROR',e.message,lineNumber);}
  return {name,Is:par.Is,n:par.n,lineNumber};
}

/**
 * Parse a netlist with R C L V I and Dname anode cathode model cards plus `.model name D(IS=.. N=..)`.
 * @returns {{nodes:string[],components:object[],diodes:{name:string,anode:string,cathode:string,model:string,Is:number,n:number,lineNumber:number}[],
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
    const isModel=/^\.model(\s|$)/i.test(line),isDiode=/^d/i.test(line);
    if(!isModel&&!isDiode&&/^r__/i.test(line))fail('NETLIST_RESERVED_NAME','Element names beginning with R__ are reserved for internal diode placeholders',i+1);
    if(!isModel&&!isDiode)continue;
    if(ended)fail('NETLIST_UNSUPPORTED','Cards after .end are unsupported',i+1);
    let card=line;const start=i;out[i]='*';
    while(i+1<lines.length&&clean(i+1).startsWith('+')){i++;card+=' '+clean(i).slice(1);out[i]='*';}
    cards.push({isModel,card,start});
  }
  const diodeCards=[];
  cards.forEach((c,k)=>{
    const lineNumber=c.start+1,tokens=c.card.replace(/[()]/g,' ').replace(/\s*=\s*/g,'=').split(/\s+/).filter(Boolean);
    if(c.isModel){
      const m=parseModel(tokens,lineNumber);
      if(models.has(m.name))fail('PARSE_ERROR',`Duplicate .model "${m.name}"`,lineNumber);
      models.set(m.name,m);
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
  }
  const linearText=out.join('\n'),lin=parseLinearNetlist(linearText,{firstLineIsTitle});
  const byPlaceholder=new Map(diodeCards.map(d=>[d.placeholder.toLowerCase(),d]));
  const components=[],diodes=[];
  for(const c of lin.components){
    const d=byPlaceholder.get(c.name.toLowerCase());
    if(!d){components.push(c);continue;}
    const m=models.get(d.model);
    diodes.push({name:d.name,anode:c.from,cathode:c.to,model:m.name,Is:m.Is,n:m.n,lineNumber:d.lineNumber,placeholder:c.name});
  }
  return {nodes:lin.nodes,components,diodes,models,linearText,firstLineIsTitle};
}
