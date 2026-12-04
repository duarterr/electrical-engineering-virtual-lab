// Bounded numeric RLCVI adapter. This is not the complete SPICE parser/engine.
import {tokenizeNetlist,parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {endOfLineCommentStart} from '../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';
import {translateMicroSign} from '../../vendor/spice-ts/solver/dist/parser/micro-sign.js';
import {MNAAssembler} from '../../vendor/spice-ts/solver/dist/mna/assembler.js';
import {Resistor} from '../../vendor/spice-ts/solver/dist/devices/resistor.js';
import {Capacitor} from '../../vendor/spice-ts/solver/dist/devices/capacitor.js';
import {Inductor} from '../../vendor/spice-ts/solver/dist/devices/inductor.js';
import {sparseSolve} from '../core/sparse.js';
import {stampDCCurrent,stampDCVoltage} from './dc-sources.js';

export const LINEAR_NETLIST_LIMITS=Object.freeze({maxCharacters:65536,maxLines:2048,maxLineLength:2048,maxComponents:256,maxNodes:128,maxIdentifierLength:64});
function fail(code,message,lineNumber){throw Object.assign(new Error(message),{code,...(lineNumber===undefined?{}:{lineNumber})});}
// V/I value list: [DC] <value> | DC <value> | AC <mag> [phaseDeg] in SPICE order, e.g.
// `1`, `DC 1`, `DC 1 AC 1 0`, `1 AC 1`, `AC 1 90`. DC defaults to 0. AC is a small-signal
// phasor mag*exp(j*phase), phase in degrees; it never affects the DC solution.
function parseSourceValues(tokens,line){
  const number=token=>{
    let v;try{v=parseNumber(token);}catch{fail('PARSE_ERROR','Invalid numeric device value: '+token,line);}
    if(!Number.isFinite(v))fail('PARSE_ERROR','Device value outside finite range',line);
    return v;
  };
  const keyword=token=>token===undefined?'':token.toUpperCase();
  let value,ac,i=0;
  if(keyword(tokens[0])!=='DC'&&keyword(tokens[0])!=='AC'){value=number(tokens[0]);i=1;}
  while(i<tokens.length){
    const key=keyword(tokens[i]);
    if(key==='DC'){
      if(value!==undefined||i+1>=tokens.length||['DC','AC'].includes(keyword(tokens[i+1])))fail('PARSE_ERROR','Malformed or duplicate DC value on source card',line);
      value=number(tokens[i+1]);i+=2;
    }else if(key==='AC'){
      if(ac)fail('PARSE_ERROR','Duplicate AC specification on source card',line);
      if(i+1>=tokens.length||['DC','AC'].includes(keyword(tokens[i+1])))fail('PARSE_ERROR','AC requires a magnitude',line);
      const mag=number(tokens[i+1]);let phaseDeg=0;i+=2;
      if(mag<0)fail('PARSE_ERROR','AC magnitude must be nonnegative',line);
      if(i<tokens.length&&!['DC','AC'].includes(keyword(tokens[i]))){phaseDeg=number(tokens[i]);i++;}
      ac={mag,phaseDeg};
    }else fail('NETLIST_UNSUPPORTED','Unexpected token on source card: '+tokens[i],line);
  }
  return {value:value??0,ac};
}
const AC_SWEEPS=['dec','oct','lin'];
function parseACCard(t,line){
  if(t.length!==5||!AC_SWEEPS.includes(t[1].toLowerCase()))fail('PARSE_ERROR','Expected .ac dec|oct|lin <points> <fstart> <fstop>',line);
  const n=[];
  for(const token of t.slice(2)){
    try{n.push(parseNumber(token));}catch{fail('PARSE_ERROR','Invalid number in .ac card: '+token,line);}
  }
  const [points,fstart,fstop]=n;
  if(!Number.isSafeInteger(points)||points<1)fail('PARSE_ERROR','.ac point count must be a positive integer',line);
  if(![fstart,fstop].every(Number.isFinite)||fstart<=0||fstop<fstart)fail('PARSE_ERROR','.ac requires 0 < fstart <= fstop (Hz)',line);
  return {sweep:t[1].toLowerCase(),points,fstart,fstop,lineNumber:line};
}

export function parseLinearNetlist(text,{firstLineIsTitle=true}={}){
  const lim=LINEAR_NETLIST_LIMITS;
  if(typeof text!=='string'||typeof firstLineIsTitle!=='boolean')throw new TypeError('Expected netlist text and boolean firstLineIsTitle');
  if(text.length>lim.maxCharacters)fail('NETLIST_LIMIT','Netlist character limit exceeded');
  const physical=text.split('\n');
  if(physical.length>lim.maxLines||physical.some(l=>l.length>lim.maxLineLength))fail('NETLIST_LIMIT','Netlist line limit exceeded');
  let ended=false,continuable=false;
  // Reject unsupported cards BEFORE the upstream tokenizer's POLY translation.
  for(let i=firstLineIsTitle?1:0;i<physical.length;i++){
    let line=physical[i],comment=endOfLineCommentStart(line);if(comment>=0)line=line.slice(0,comment);line=line.trim();
    if(!line||line.startsWith('*')||line.startsWith(';'))continue;
    if(ended)fail('NETLIST_UNSUPPORTED','Cards after .end are unsupported',i+1);
    if(/^\.end$/i.test(line)){ended=true;continuable=false;continue;}
    if(/^\.op$/i.test(line)){continuable=false;continue;}
    if(/^\.ac(\s|$)/i.test(line)){continuable=false;continue;}
    if(line.startsWith('+')){if(!continuable)fail('PARSE_ERROR','Continuation without a device card',i+1);continue;}
    if(!/^[RCLVI]/i.test(line))fail('NETLIST_UNSUPPORTED','Only numeric R C L V I, .op, .ac and .end cards are supported',i+1);
    continuable=true;
  }
  const names=new Set(),nodes=new Map(),components=[];let acCard;
  const identifier=(s,line)=>{
    if(!s||s.length>lim.maxIdentifierLength||! /^[a-z0-9_.$:-]+$/i.test(s))fail('PARSE_ERROR','Invalid identifier',line);
    return s.toLowerCase();
  };
  for(const card of tokenizeNetlist(translateMicroSign(text,firstLineIsTitle),{firstLineIsTitle})){
    const t=card.tokens;if(t[0]?.toUpperCase()==='.OP'&&t.length===1)continue;
    if(t[0]?.toUpperCase()==='.AC'){
      if(acCard)fail('PARSE_ERROR','Duplicate .ac card',card.lineNumber);
      acCard=parseACCard(t,card.lineNumber);continue;
    }
    const type=t[0]?.[0]?.toUpperCase(),source=type==='V'||type==='I';
    if(!['R','C','L','V','I'].includes(type)||!(t.length===4||(source&&t.length>=4)))
      fail('NETLIST_UNSUPPORTED','Expected two terminals and one numeric value (V/I: optional DC value and AC magnitude [phase])',card.lineNumber);
    const key=identifier(t[0],card.lineNumber),from=identifier(t[1],card.lineNumber),to=identifier(t[2],card.lineNumber);
    if(names.has(key)||from===to)fail('PARSE_ERROR','Duplicate device name or identical terminals',card.lineNumber);
    if(t.slice(3).some(x=>x.includes('\u03bc')))fail('PARSE_ERROR','Greek mu is unsupported; use u or the micro sign',card.lineNumber);
    let value,ac;
    if(source)({value,ac}=parseSourceValues(t.slice(3),card.lineNumber));
    else try{value=parseNumber(t[3]);}catch{fail('PARSE_ERROR','Invalid numeric device value',card.lineNumber);}
    if(!Number.isFinite(value)||(!source&&value<=0)||(type==='R'&&!Number.isFinite(1/value)))fail('PARSE_ERROR','Device value outside finite positive passive range',card.lineNumber);
    names.add(key);
    for(const node of [from,to])if(node!=='0'&&!nodes.has(node))nodes.set(node,nodes.size);
    components.push({name:t[0],type,from,to,value,...(ac?{ac}:{}),lineNumber:card.lineNumber});
    if(nodes.size>lim.maxNodes||components.length>lim.maxComponents)fail('NETLIST_LIMIT','Circuit dimension limit exceeded',card.lineNumber);
  }
  if(!components.length||!nodes.size)fail('PARSE_ERROR','Netlist must contain a non-ground node and a device');
  return {nodes:[...nodes.keys()],components,...(acCard?{ac:acCard}:{})};
}

export function assembleLinearNetlist(text,options){return assembleParsedLinearNetlist(parseLinearNetlist(text,options));}
// Assemble an already parsed circuit ({nodes,components}); text size limits apply only in parseLinearNetlist.
export function assembleParsedLinearNetlist(circuit){
  const index=new Map(circuit.nodes.map((name,i)=>[name,i]));
  const branches=circuit.components.filter(c=>c.type==='V'||c.type==='L').map(c=>c.name),branchIndex=new Map(branches.map((name,i)=>[name,i]));
  const assembler=new MNAAssembler(circuit.nodes.length,branches.length,{deviceGmin:0}),ctx=assembler.getStampContext();
  for(const c of circuit.components){
    const p=index.get(c.from)??-1,n=index.get(c.to)??-1,terminals=[p,n];let device;
    if(c.type==='R')device=new Resistor(c.name,terminals,c.value);
    if(c.type==='C')device=new Capacitor(c.name,terminals,c.value);
    if(c.type==='L')device=new Inductor(c.name,terminals,branchIndex.get(c.name),c.value);
    if(device){device.stamp(ctx);device.stampDynamic?.(ctx);}
    else if(c.type==='I')stampDCCurrent(ctx.stampB,p,n,c.value);
    else stampDCVoltage(ctx.stampG,ctx.stampB,p,n,assembler.numNodes+branchIndex.get(c.name),c.value);
  }
  assembler.lockTopology();
  const csc=values=>({format:'csc',rows:assembler.systemSize,cols:assembler.systemSize,
    colPtr:assembler.colPtr.slice(),rowIndex:assembler.rowIdx.slice(),values:values.slice()});
  const G=csc(assembler.gValues),C=csc(assembler.cValues),b=assembler.b.slice();
  if(![...G.values,...C.values,...b].every(Number.isFinite))fail('NONFINITE_SYSTEM','Nonfinite assembled coefficients');
  return {...circuit,branches,G,C,b};
}

function assertDCReference(system){
  const names=['0',...system.nodes],neighbors=new Map(names.map(n=>[n,[]])),parent=new Map(names.map(n=>[n,n]));
  const root=name=>{while(parent.get(name)!==name)name=parent.get(name);return name;};
  for(const c of system.components){
    if(c.type==='V'||c.type==='L'){
      const p=root(c.from),n=root(c.to);
      if(p===n)fail('SINGULAR_MATRIX','Ideal voltage-source/inductor loop has no unique DC branch currents');
      parent.set(p,n);
    }
    if(c.type==='R'||c.type==='V'||c.type==='L'){
      neighbors.get(c.from).push(c.to);neighbors.get(c.to).push(c.from);
    }
  }
  const reached=new Set(['0']),queue=['0'];
  for(let i=0;i<queue.length;i++)for(const n of neighbors.get(queue[i]))if(!reached.has(n)){reached.add(n);queue.push(n);}
  const floating=system.nodes.filter(n=>!reached.has(n));
  if(floating.length)fail('SINGULAR_MATRIX','No DC reference through R/V/L for nodes: '+floating.join(', '));
}
export function solveLinearDC(text,options){
  const system=assembleLinearNetlist(text,options);assertDCReference(system);
  const x=sparseSolve(system.G,system.b),nodeIndex=new Map(system.nodes.map((name,i)=>[name,i]));
  const branchIndex=new Map(system.branches.map((name,i)=>[name,system.nodes.length+i])),kcl=new Float64Array(system.nodes.length);
  const voltage=name=>name==='0'?0:x[nodeIndex.get(name)];let powerBalanceError=0,maxVoltageConstraintResidual=0;
  const components=system.components.map(c=>{
    const voltageDrop=voltage(c.from)-voltage(c.to);
    const current=c.type==='R'?voltageDrop/c.value:c.type==='C'?0:c.type==='I'?c.value:x[branchIndex.get(c.name)];
    if(c.from!=='0')kcl[nodeIndex.get(c.from)]+=current;
    if(c.to!=='0')kcl[nodeIndex.get(c.to)]-=current;
    const power=voltageDrop*current;powerBalanceError+=power;
    if(c.type==='V'||c.type==='L')maxVoltageConstraintResidual=Math.max(maxVoltageConstraintResidual,Math.abs(voltageDrop-(c.type==='V'?c.value:0)));
    if(![voltageDrop,current,power,powerBalanceError].every(Number.isFinite))fail('NONFINITE_RESULT','Nonfinite circuit result');
    return {...c,voltageDrop,current,power};
  });
  return {nodes:[{name:'0',voltage:0},...system.nodes.map(name=>({name,voltage:voltage(name)}))],components,
    maxKclResidual:Math.max(...kcl.map(Math.abs)),maxVoltageConstraintResidual,powerBalanceError,
    system:{G:system.G,C:system.C,b:system.b,solution:x,branchNames:system.branches}};
}
