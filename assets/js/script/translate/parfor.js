// Deliberately conservative independence analysis. No execution or JavaScript input.
import { walk } from '../ast.js';
import { makeCompileError } from './support.js';
export const PARFOR_PURE = new Set(('abs acos asin atan atan2 ceil cos cosh exp floor log log10 log2 round sign sin sinh sqrt tan tanh fix mod rem min max sum prod mean median std var norm dot cross det inv pinv rank trace eig svd fft ifft real imag conj transpose ctranspose size length numel zeros ones eye diag reshape repmat linspace logspace sort cumsum cumprod').split(' '));

export function analyzeParfors(ast, info, source) {
  const plans = new Map(), errors = [];
  const reject = node => { throw makeCompileError('parforUnsupported', {}, node.loc); };
  walk(ast, node => {
    if (node.type !== 'Parfor') return;
    try {
      if (!ast.body.includes(node) || node.iterable.type !== 'Range' || !node.body.length) reject(node);
      const index = node.variable.name, outputs = [], targets = [], temporary = new Set(), inputs = new Set();
      for (const statement of node.body) {
        if (statement.type !== 'Assign' || statement.targets.length !== 1) reject(statement);
        const target = statement.targets[0];
        if (target.type === 'Ident' && target.name !== index) temporary.add(target.name);
        else if (target.type === 'CallOrIndex' && target.callee.type === 'Ident' && target.args.length === 1 && target.args[0].type === 'Ident' && target.args[0].name === index) {
          if (outputs.includes(target.callee.name) || target.callee.name === index) reject(target);
          outputs.push(target.callee.name); targets.push(target);
        } else reject(target);
      }
      if (!outputs.length || outputs.some(name => temporary.has(name))) reject(node);
      const assigned = new Set([index]);
      for (const statement of node.body) {
        walk(statement.value, value => {
          if (['AnonFn', 'FuncHandle', 'Field', 'String', 'NamedArg'].includes(value.type) || value.type === 'CallOrIndex' && value.callee.name === index) reject(value);
          if (value.type === 'CallOrIndex' && info.call.get(value) !== 'index') {
            if (info.call.get(value) !== 'builtin' || !PARFOR_PURE.has(value.callee.name)) reject(value);
            for (const arg of value.args) read(arg);
            return false;
          }
          if (value.type === 'Ident') inspect(value);
        });
        const target = statement.targets[0];
        if (target.type === 'Ident') assigned.add(target.name);
      }
      function inspect(value) {
        const name = value.name;
        if (outputs.includes(name) || (temporary.has(name) && !assigned.has(name))) reject(value);
        if (assigned.has(name)) return;
        if (info.ident.get(value) === 'builtin' && ['pi', 'π', 'Inf', 'NaN', 'true', 'false', 'eps'].includes(name)) return;
        inputs.add(name);
      }
      function read(value) {
        walk(value, v => {
          if (['AnonFn', 'FuncHandle', 'Field', 'String', 'NamedArg'].includes(v.type) || v.type === 'CallOrIndex' && v.callee.name === index) reject(v);
          if (v.type === 'CallOrIndex' && info.call.get(v) !== 'index') {
            if (info.call.get(v) !== 'builtin' || !PARFOR_PURE.has(v.callee.name)) reject(v);
            v.args.forEach(read); return false;
          }
          if (v.type === 'Ident') inspect(v);
        });
      }
      const plan = { index, outputs, inputs: [...inputs], body: source.slice(node.body[0].loc.start, node.body.at(-1).loc.end), bodyLine: node.body[0].loc.line, line: node.loc.line };
      plans.set(node, { ...plan, targets });
    } catch (error) { errors.push(error); }
    return false;
  });
  return { plans, errors };
}
