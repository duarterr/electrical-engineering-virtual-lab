// Link root-level scripts and external functions before normal validated translation.
import { parse } from '../parser.js';
import { executableStem, conflictingFile } from './protected-names.js';
import { makeScriptError } from './support.js';
export function linkExternalFiles(source, files, knownVariables = []) {
  const candidates = new Map(), included = new Map(), active = new Set();
  for (const [filename,text] of Object.entries(files || {})) {
    const stem = executableStem(filename.split('/').pop());
    if (!stem || conflictingFile(filename.split('/').pop()) || typeof text !== 'string') continue;
    if (!candidates.has(stem)) candidates.set(stem, []);
    candidates.get(stem).push(text);
  }
  if (!candidates.size) return source;
  const known = new Set(knownVariables);
  const fail = detail => { throw makeScriptError('internalError',{detail}); };
  const get = name => {
    const list = candidates.get(name);
    if (list.length !== 1) fail('Ambiguous source file: '+name);
    const text = list[0], parsed = parse(text);
    if (!parsed.ok) fail('Invalid source file: '+name);
    return {text,ast:parsed.ast};
  };
  let expandedBytes = 0;
  function expand(text, depth = 0) {
    if (depth > 32) fail('External script recursion limit');
    expandedBytes += text.length;
    if (expandedBytes > 2_000_000) fail('Linked source exceeds size limit');
    const parsed = parse(text,{knownVariables:[...known]});
    if (!parsed.ok) return text;
    const ast = parsed.ast, local = new Set(ast.functions.map(f=>f.name)), replacements = [];
    for (const s of ast.body) {
      if (s.type === 'Assign') for (const t of s.targets) if (t.type === 'Ident') known.add(t.name);
      const e = s.expression;
      if (s.type !== 'ExprStmt' || e?.type !== 'Ident' || known.has(e.name) || local.has(e.name) || !candidates.has(e.name)) continue;
      const f = get(e.name);
      if (!f.ast.body.length && f.ast.functions.length) continue;
      if (f.ast.functions.length) fail('External scripts with local functions are not supported: '+e.name);
      if (active.has(e.name)) fail('Recursive external script: '+e.name);
      active.add(e.name);
      const body = expand(f.text,depth+1);
      active.delete(e.name);
      replacements.push([s.loc.start,s.loc.end,'\n'+body+'\n']);
    }
    const stack = [ast];
    while (stack.length) {
      const n=stack.pop();
      if (!n || typeof n !== 'object') continue;
      const name = n.type === 'Ident' || n.type === 'FuncHandle' ? n.name : null;
      if (name && candidates.has(name) && !local.has(name) && !known.has(name) && !included.has(name)) {
        const f=get(name);
        if (!f.ast.body.length && f.ast.functions.length) {
          if (f.ast.functions[0].name !== name) fail('Function name must match filename: '+name);
          included.set(name,'');
          included.set(name,expand(f.text,depth+1));
        }
      }
      for (const [k,v] of Object.entries(n)) if (k !== 'loc' && v && typeof v === 'object') stack.push(v);
    }
    for (const [a,b,value] of replacements.reverse()) text=text.slice(0,a)+value+text.slice(b);
    return text;
  }
  return [expand(String(source)),...included.values()].join('\n');
}
