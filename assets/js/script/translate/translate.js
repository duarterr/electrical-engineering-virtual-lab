// Ponto de entrada do tradutor do Script Studio (fase 3): fonte -> texto de um módulo ES (modo de depuração).
// Módulo ESM puro, sem DOM. Referência: docs/SCRIPT-STUDIO.md seções 3, 5 e 10; contrato em codegen-debug.js.
//
//   translate(source, {mode: 'debug', knownVariables: [], name: 'script', validate})
//     -> {ok, code, errors, sections, functions, name}
//
// Erros de sintaxe e de compilação são DEVOLVIDOS em `errors` ({code, params, loc, message}), nunca lançados.
// `knownVariables`: nomes já existentes no workspace (um `x + 1` digitado na linha de comando pode ler `x`).
// Recomendação ao executor: passar também os nomes de `io.decls`, para que atribuições a variáveis
// declaradas numa execução anterior continuem verificadas.
// `validate` (padrão: ligado quando roda no Node, ou seja, em desenvolvimento e testes; desligado no
// navegador): roda validate.js sobre o JavaScript emitido, como rede de segurança contra bugs do gerador.
// `sections`: marcadores `%%` ({line, title}) para o Run Section; ignorados em tempo de execução.

import { parse } from '../parser.js';
import { resolve } from './resolve.js';
import { generateDebug } from './codegen-debug.js';
import { validateGenerated } from './validate.js';
import { makeCompileError } from './support.js';

const IS_NODE = typeof process !== 'undefined' && !!(process.versions && process.versions.node);

function collectSections(ast) {
  const out = [];
  const visit = (body) => {
    for (const s of body || []) if (s.type === 'Section') out.push({ line: s.loc.line, title: s.title });
  };
  visit(ast.body);
  return out;
}

export function translate(source, options = {}) {
  const { mode = 'debug', knownVariables = [], name = 'script' } = options;
  const doValidate = options.validate === undefined ? IS_NODE : !!options.validate;
  const fail = (errors) => ({ ok: false, code: null, errors, sections: [], functions: [], name });

  if (mode !== 'debug') return fail([makeCompileError('unsupportedMode', { mode }, null)]);

  const parsed = parse(String(source));
  if (!parsed.ok || parsed.errors.length) return fail(parsed.errors);

  const { errors, info } = resolve(parsed.ast, { knownVariables });
  if (errors.length) return fail(errors);

  const code = generateDebug(parsed.ast, info, { source: String(source) });

  if (doValidate) {
    const v = validateGenerated(code, options.validateOptions);
    if (!v.ok) {
      return fail([makeCompileError('generatedCodeRejected', { detail: v.problems[0].message, problems: v.problems }, null)]);
    }
  }
  return {
    ok: true,
    code,
    errors: [],
    sections: collectSections(parsed.ast),
    functions: [...info.funcs.keys()],
    name,
  };
}

export default translate;
