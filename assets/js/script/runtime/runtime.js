// Ponto de entrada do runtime do Script Studio (fase 2): reúne valores, operadores, indexação,
// formatação, declarações e o registro de funções num único objeto `rt`, que o JavaScript gerado
// pelo tradutor (fase 3) recebe. Módulo ESM puro, sem DOM. Ver docs/SCRIPT-RUNTIME.md.

export * from './value.js';
export * from './ops.js';
export * from './indexing.js';
export * from './format.js';
export * from './decl.js';
export { lookup, callFunction, names as functionNames, registry } from './registry.js';
export { ScriptError } from './errors.js';
export * from './io.js';
