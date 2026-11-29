// Gerador de JavaScript do modo rápido ("Fast Run") do Script Studio (fase 4).
// Módulo ESM puro, sem DOM. Referência: docs/SCRIPT-STUDIO.md seções 4, 5 e 6; contrato em codegen-debug.js.
//
// Mesma tradução do modo de depuração, sem instrumentação:
//   //# sourceURL=eevl-script-fast.js
//   export function main(rt, env, io) { ... }              NÃO é gerador, sem `yield`
//   function uf_<nome>(rt, io, nargout, args) { ... }      funções comuns; devolvem um ARRAY de saídas
//
// Diferenças em relação ao modo de depuração (todas em ganchos da classe Gen de codegen-debug.js):
//   - variáveis do script são locais JS `v_<nome>` (não `env["nome"]`); um `finally` em `main` copia cada
//     variável atribuída para `env`, de modo que o workspace final é observável mesmo depois de um erro;
//   - a linha de erro vem de `ln = <linha>;` (sem pausa); o try/catch com rt.atLine é idêntico ao do debug;
//   - sem exibição implícita (instrução sem `;` não imprime; `ans` continua sendo atribuída);
//   - chamadas diretas `uf_x(rt, io, nargout, args)`; valores de função pelos auxiliares síncronos de support.js
//     (userHandleSync, registryHandleSync, makeAnonSync, indexOrCallSync);
//   - `clear(...)` e `who()` olham o workspace (`env`): a instrução que os contém é cercada por uma cópia
//     locais -> env antes e env -> locais depois (só no escopo do script).
// Segurança: as mesmas regras de codegen-debug.js; validate.js (mode 'fast') verifica o texto emitido.

import { mangle } from './resolve.js';
import { Gen, Frame, EMITTED_RT, str } from './codegen-debug.js';


/** Nomes que o gerador rápido pode emitir depois de `rt.` (os do debug, menos os de gerador, mais os síncronos). */
export const EMITTED_RT_FAST = Object.freeze(new Set([
  ...[...EMITTED_RT].filter((n) => !['indexOrCall', 'makeAnon', 'userHandle', 'registryHandle', 'displayLocal'].includes(n)),
  'indexOrCallSync', 'makeAnonSync', 'userHandleSync', 'registryHandleSync',
]));

// Funções do registro que olham ou alteram o workspace (via sessão): precisam de `env` sincronizado.
const ENV_SENSITIVE = new Set(['clear', 'who']);
const SYNC_OUT = '@SYNC_OUT@';
const SYNC_IN = '@SYNC_IN@';

function hasEnvCall(node, info) {
  const stack = [node];
  while (stack.length) {
    const n = stack.pop();
    if (n.type === 'CallOrIndex' && n.callee.type === 'Ident' && info.call.get(n) === 'builtin' && ENV_SENSITIVE.has(n.callee.name)) return true;
    if (n.type === 'Ident' && info.ident.get(n) === 'builtin' && ENV_SENSITIVE.has(n.name)) return true;
    if (n.type === 'AnonFn' || n.type === 'FuncHandle') continue; // executam depois, fora desta instrução
    for (const k in n) {
      if (k === 'loc') continue;
      const v = n[k];
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c === 'object') stack.push(c); }
      else if (v && typeof v === 'object' && typeof v.type === 'string') stack.push(v);
    }
  }
  return false;
}

/**
 * O programa menciona `clear` ou `who` em QUALQUER lugar (instrução, função do usuário, função anônima ou
 * handle `@clear`)? Então as variáveis do script ficam em `env`, como no modo de depuração: uma chamada
 * dentro de uma função ou por um handle precisa ver e alterar o workspace real (revisão da fase 4).
 */
function mentionsEnvFunction(ast) {
  const stack = [ast];
  while (stack.length) {
    const n = stack.pop();
    if ((n.type === 'Ident' || n.type === 'FuncHandle') && ENV_SENSITIVE.has(n.name)) return true;
    for (const k in n) {
      if (k === 'loc') continue;
      const v = n[k];
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c === 'object') stack.push(c); }
      else if (v && typeof v === 'object' && typeof v.type === 'string') stack.push(v);
    }
  }
  return false;
}

class FastGen extends Gen {
  constructor(info, source, known, envMode = false) {
    super(info, source);
    this.implicitDisplay = false;
    this.known = new Set(known);
    this.scriptUsed = new Set();
    this.envMode = envMode; // variáveis do script em env["x"] (programa usa clear/who)
  }

  varRef(name) {
    if (this.envMode) return super.varRef(name);
    if (this.frame.kind === 'script') this.scriptUsed.add(name);
    return `v_${mangle(name)}`;
  }

  lineStmt(line) { return `ln = ${line};`; }
  userCall(name, argsJs, nargoutJs) { return `uf_${mangle(name)}(rt, io, ${nargoutJs}, ${argsJs})`; }
  indexCallJs(baseJs, argsJs, nargoutJs) { return `rt.indexOrCallSync(${baseJs}, [${argsJs}], ${nargoutJs}, io)`; }
  userHandleJs(name) { return `rt.userHandleSync(rt, ${str(name)}, uf_${mangle(name)}, io)`; }
  registryHandleJs(name) { return `rt.registryHandleSync(${str(name)}, io)`; }
  anonJs(textJs, nparams, tempsJs, lets, bodyJs) {
    const fnJs = `function (args, nargout, io) { ${tempsJs}${lets.join(' ')} return ${bodyJs}; }`;
    return `rt.makeAnonSync(${textJs}, ${nparams}, ${fnJs}, io)`;
  }
  get fnKeyword() { return 'function'; }

  stmt(s) {
    const simple = s.type === 'Assign' || s.type === 'ExprStmt' || s.type === 'Decl';
    if (!this.envMode && simple && this.frame.kind === 'script' && hasEnvCall(s, this.info)) {
      this.emit(SYNC_OUT);
      super.stmt(s);
      this.emit(SYNC_IN);
      return;
    }
    super.stmt(s);
  }

  genMain(ast) {
    const frame = new Frame('script');
    this.frame = frame;
    this.lines = [];
    this.ind = 2;
    this.block(ast.body);
    const names = this.envMode ? [] : [...new Set([...this.info.scriptVars, ...this.scriptUsed])];
    const ind = '  '.repeat(2);
    const body = this.lines.flatMap((l) => {
      const t = l.trim();
      if (t === SYNC_OUT) return names.map((n) => `${ind}if (v_${mangle(n)} !== undefined) env[${str(n)}] = v_${mangle(n)};`);
      if (t === SYNC_IN) return names.map((n) => `${ind}v_${mangle(n)} = env[${str(n)}];`);
      return [l];
    });
    const out = ['export function main(rt, env, io) {', '  let ln = 0;'];
    if (names.length) {
      out.push(`  let ${names.map((n) => (this.known.has(n) ? `v_${mangle(n)} = env[${str(n)}]` : `v_${mangle(n)}`)).join(', ')};`);
    }
    if (frame.temps.length) out.push(`  let ${frame.temps.join(', ')};`);
    if (this.envMode) {
      out.push('  try {', ...body, '  } catch (e) {', '    throw rt.atLine(e, ln, null);', '  }', '}');
      return out;
    }
    out.push('  try {', ...body, '  } catch (e) {', '    throw rt.atLine(e, ln, null);', '  } finally {');
    for (const n of names) out.push(`    if (v_${mangle(n)} !== undefined) env[${str(n)}] = v_${mangle(n)};`);
    out.push('  }', '}');
    return out;
  }
}

/** Pares de variáveis do script cujos nomes geram o mesmo identificador `v_*` (o fast mode usa locais). */
export function scriptNameCollision(info) {
  const by = new Map();
  for (const name of info.scriptVars) {
    const m = mangle(name);
    if (by.has(m) && by.get(m) !== name) return [by.get(m), name];
    by.set(m, name);
  }
  return null;
}

/** Gera o texto do módulo (modo rápido). `knownVariables`: nomes lidos do `env` ao começar. */
export function generateFast(ast, info, { source = '', knownVariables = [] } = {}) {
  const g = new FastGen(info, source, knownVariables, mentionsEnvFunction(ast));
  const parts = ['//# sourceURL=eevl-script-fast.js'];
  parts.push(...g.genMain(ast));
  for (const fn of info.funcs.values()) parts.push(...g.genFunction(fn));
  return `${parts.join('\n')}\n`;
}
