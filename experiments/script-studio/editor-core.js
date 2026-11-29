// Núcleo do editor do Script Studio (sem DOM e sem CodeMirror): listas de autocompletar, palavra sob o cursor, ajuda da
// palavra e diagnósticos de sintaxe. Usado por editor.js e testado em Node (tests/script-studio-ui.test.mjs).
import { MATLAB_KEYWORDS, UNSUPPORTED_V1, DECL_TYPES, DECL_MODIFIER, isIdentChar } from '../../assets/js/script/lexer.js';
import { parse } from '../../assets/js/script/parser.js';
import { names as functionNames, lookup } from '../../assets/js/script/runtime/registry.js';
import { helpEntry, helpUrl } from './help-core.js';

export { helpEntry, helpUrl };

/** Palavras-chave oferecidas (as do lexer, sem as que o Studio recusa ou reserva). */
export const KEYWORD_COMPLETIONS = [...MATLAB_KEYWORDS].filter((w) => !UNSUPPORTED_V1.has(w) && w !== 'classdef').sort();
/** Tipos de declaração e o modificador, do lexer (os que também são funções, como `real`, aparecem uma vez, como função). */
export const DECL_COMPLETIONS = [...DECL_TYPES, DECL_MODIFIER].sort();

let cache = null;
/**
 * Entradas de autocompletar estáticas, a partir do Function Registry e da ajuda: [{label, kind, name, detail}].
 * `kind`: 'function' (inclui aliases; `name` é a função principal), 'keyword', 'type', 'constant'.
 * `detail` das funções é a primeira forma de uso de help-forms.js.
 */
export function staticCompletions() {
  if (cache) return cache;
  const out = [];
  const seen = new Set();
  const add = (e) => { if (!seen.has(e.label)) { seen.add(e.label); out.push(e); } };
  for (const n of functionNames()) {
    const h = helpEntry(n);
    const detail = h && h.forms.length ? h.forms[0].call : '';
    add({ label: n, kind: 'function', name: n, detail });
    for (const a of lookup(n).aliases || []) add({ label: a, kind: 'function', name: n, detail });
  }
  for (const w of KEYWORD_COMPLETIONS) add({ label: w, kind: 'keyword', name: w, detail: '' });
  for (const w of DECL_COMPLETIONS) add({ label: w, kind: 'type', name: w, detail: '' });
  add({ label: 'π', kind: 'constant', name: 'π', detail: '' });
  cache = out;
  return out;
}

/** Palavra (identificador do Studio, com letras gregas) que contém ou toca `pos` em `text`; null se não há. */
export function wordAt(text, pos) {
  let from = Math.min(pos, text.length);
  let to = from;
  while (from > 0 && isIdentChar(text[from - 1])) from--;
  while (to < text.length && isIdentChar(text[to])) to++;
  if (from === to) return null;
  const word = text.slice(from, to);
  return /^\d/.test(word) ? null : { word, from, to };
}

/**
 * Diagnósticos de sintaxe do parser do Studio: [{from, to, line, col, code, message}], posições em unidades UTF-16 (as
 * mesmas do CodeMirror). `message` é a do console (pt-BR por enquanto, como lá). Intervalos vazios viram 1 caractere.
 */
export function lintDiagnostics(source, limit = 50) {
  if (!source.trim()) return [];
  let errors;
  try { errors = parse(source).errors; } catch { return []; }
  const n = source.length;
  const out = [];
  for (const e of errors.slice(0, limit)) {
    let from = Math.min(e.loc.start, n);
    let to = Math.min(Math.max(e.loc.end, from), n);
    if (to === from) { if (from < n && source[from] !== '\n') to = from + 1; else if (from > 0) { from -= 1; to = from + 1; } }
    out.push({ from, to, line: e.loc.line, col: e.loc.col, code: e.code, message: e.message });
  }
  return out;
}
