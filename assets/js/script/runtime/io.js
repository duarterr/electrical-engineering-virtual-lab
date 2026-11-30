// Canais de saída do runtime do Script Studio: texto do script (fprintf, toc sem saída) e avisos (warning).
// Módulo ESM puro. O executor (fase 3) instala os destinos com setOutputSink/setWarningSink e encaminha ao
// console; sem destino instalado, o texto fica num buffer interno (útil nos testes: takeOutput/takeWarnings).

let outputSink = null;
let warningSink = null;
let session = null;
let outBuffer = '';
let warnBuffer = [];

/** Instala o destino do texto do script: fn(text). null volta ao buffer interno. */
export function setOutputSink(fn) { outputSink = typeof fn === 'function' ? fn : null; }

/** Instala o destino dos avisos: fn({identifier, message}). null volta ao buffer interno. */
export function setWarningSink(fn) { warningSink = typeof fn === 'function' ? fn : null; }

/** Escreve texto (sem acrescentar quebra de linha). */
export function writeOutput(text) {
  if (outputSink) outputSink(text); else outBuffer += text;
}

/** Emite um aviso. */
export function emitWarning(message, identifier = '', params = null) {
  const w = params ? { identifier, message, params } : { identifier, message };
  if (warningSink) warningSink(w); else warnBuffer.push(w);
}

/** Devolve e limpa o texto acumulado no buffer interno. */
export function takeOutput() { const t = outBuffer; outBuffer = ''; return t; }

/** Devolve e limpa os avisos acumulados no buffer interno. */
export function takeWarnings() { const w = warnBuffer; warnBuffer = []; return w; }

/**
 * Instala os ganchos da sessão (ambiente do script): { format(), setFormat(f), lang(), clc(),
 * clearVars(nomesOuNull), variableNames() }. null remove (as funções de sessão dão `noEnvironment`).
 */
export function setSession(hooks) { session = hooks && typeof hooks === 'object' ? hooks : null; }

/** Ganchos da sessão instalados, ou null. */
export function getSession() { return session; }
