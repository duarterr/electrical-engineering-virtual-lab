// Link project scripts in the caller scope and external functions before validated translation.
import { sourcePiece, sliceSourcePiece, joinSourcePieces } from '../../source-map.js';
import { parse } from '../parser.js';
import { executableStem, conflictingFile } from './protected-names.js';
import { makeScriptError } from './support.js';

function children(node) {
  return Object.entries(node || {}).filter(([k,v])=>k!=='loc' && v && typeof v==='object').flatMap(([,v])=>Array.isArray(v)?v:[v]);
}
function* walk(node) {
  if(!node || typeof node!=='object')return;
  yield node;
  for(const child of children(node))yield* walk(child);
}
export function linkExternalFiles(source, files, knownVariables = [], externalFunctionNames = new Set(), provenance = null) {
  const candidates=new Map(),included=new Map(),active=new Set(),parsedFiles=new Map();
  for(const [filename,text] of Object.entries(files || {})){
    const leaf=filename.split('/').pop(),stem=executableStem(leaf);
    if(!stem||conflictingFile(leaf)||typeof text!=='string')continue;
    if(!candidates.has(stem))candidates.set(stem,[]);
    candidates.get(stem).push({filename,text});
  }
  if(!candidates.size)return source;
  const fail=detail=>{throw makeScriptError('internalError',{detail});};
  function get(name){
    const group=candidates.get(name);
    if(group.length!==1)fail('Ambiguous source file: '+name);
    if(!parsedFiles.has(name)){
      const {filename,text}=group[0],parsed=parse(text);
      parsedFiles.set(name,{filename,text,ast:parsed.ok?parsed.ast:null});
    }
    const result=parsedFiles.get(name);
    if(!result.ast)fail('Invalid source file: '+result.filename);
    return result;
  }
  // Reserve accessible function names even if the entry script never invokes them.
  for(const [name,group] of candidates){
    if(group.length!==1)continue;
    const {filename,text}=group[0],parsed=parse(text);
    if(!parsed.ok)continue;
    parsedFiles.set(name,{filename,text,ast:parsed.ast});
    if(!parsed.ast.body.length && parsed.ast.functions.length)externalFunctionNames.add(name);
  }
  let expandedBytes=0;
  function expand(text,known,depth=0,inheritedLocal=new Set(),isScript=false,file=''){
    if(depth>32)fail('External script recursion limit');
    expandedBytes+=text.length;
    if(expandedBytes>2_000_000)fail('Linked source exceeds size limit');
    const parsed=parse(text,{knownVariables:[...known]});
    if(!parsed.ok)return [sourcePiece(text,file)];
    const ast=parsed.ast,local=new Set([...inheritedLocal,...ast.functions.map(f=>f.name)]),replacements=[];
    if(isScript && [...walk(ast)].some(n=>n.type==='Return'))fail('return in an external script is not supported');
    function include(name,scope){
      if(!candidates.has(name)||local.has(name)||scope.has(name)||included.has(name))return;
      const f=get(name);
      if(f.ast.body.length||!f.ast.functions.length)return;
      if(f.ast.functions[0].name!==name)fail('Function name must match filename: '+name);
      if(f.ast.functions.length>1)fail('Private helper functions in external files are not supported: '+name);
      included.set(name,[]);
      included.set(name,expand(f.text,new Set(),depth+1,new Set(),false,f.filename));
    }
    function expression(n,scope){
      if(!n||typeof n!=='object')return;
      if(n.type==='AnonFn'){
        const inner=new Set([...scope,...n.params.filter(p=>!p.ignored).map(p=>p.name)]);
        expression(n.body,inner);return;
      }
      if(n.type==='Ident'||n.type==='FuncHandle')include(n.name,scope);
      for(const child of children(n))expression(child,scope);
    }
    function bind(n,scope){
      if(n?.type==='Ident')scope.add(n.name);
      else if(n?.type==='CallOrIndex'&&n.callee?.type==='Ident'){
        for(const arg of n.args)expression(arg,scope);
        scope.add(n.callee.name);
      }
    }
    function block(body,scope){
      for(const s of body||[]){
        const e=s.expression;
        if(s.type==='ExprStmt'&&e?.type==='Ident'&&!scope.has(e.name)&&!local.has(e.name)&&candidates.has(e.name)){
          const f=get(e.name);
          if(f.ast.body.length||!f.ast.functions.length){
            if(f.ast.functions.length)fail('External scripts with local functions are not supported: '+e.name);
            if(active.has(e.name))fail('Recursive external script: '+e.name);
            active.add(e.name);
            const body=expand(f.text,scope,depth+1,local,true,f.filename);
            active.delete(e.name);
            replacements.push([s.loc.start,s.loc.end,[sourcePiece('\n',null),...body,sourcePiece('\n',null)]]);
            continue;
          }
        }
        switch(s.type){
          case 'Assign':expression(s.value,scope);for(const t of s.targets)bind(t,scope);break;
          case 'Decl':for(const d of s.declarators){expression(d.init,scope);scope.add(d.name);}break;
          case 'If':
            expression(s.condition,scope);block(s.body,scope);
            for(const ei of s.elseifs){expression(ei.condition,scope);block(ei.body,scope);}
            block(s.elseBody,scope);break;
          case 'While':expression(s.condition,scope);block(s.body,scope);break;
          case 'For':case 'Parfor':
            expression(s.iterable,scope);expression(s.workers,scope);bind(s.variable,scope);block(s.body,scope);break;
          case 'Switch':
            expression(s.subject,scope);for(const c of s.cases){for(const v of c.values)expression(v,scope);block(c.body,scope);}
            block(s.otherwise?.body,scope);break;
          default:expression(s,scope);
        }
      }
    }
    block(ast.body,known);
    for(const fn of ast.functions){
      const scope=new Set([...fn.params,...fn.outputs].filter(p=>!p.ignored).map(p=>p.name));
      for(const b of fn.argumentBlocks||[])expression(b,scope);
      block(fn.body,scope);
    }
    const piece=sourcePiece(text,file),pieces=[];let cursor=0;
    for(const [a,b,value] of replacements.sort((x,y)=>x[0]-y[0])){pieces.push(sliceSourcePiece(piece,cursor,a),...value);cursor=b;}
    pieces.push(sliceSourcePiece(piece,cursor,text.length));return pieces;
  }
  const main=expand(String(source),new Set(knownVariables));
  const linked=joinSourcePieces([...main,...[...included.values()].flatMap(p=>[sourcePiece('\n',null),...p])]);
  if(provenance)provenance.lines=linked.lines;
  return linked.source;
}
