// Canais de saída do runtime do Script Studio: texto do script (fprintf, toc sem saída) e avisos (warning).
// Módulo ESM puro. O executor (fase 3) instala os destinos com setOutputSink/setWarningSink e encaminha ao
// console; sem destino instalado, o texto fica num buffer interno (útil nos testes: takeOutput/takeWarnings).

import { fail } from './errors.js';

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

// ---- arquivos da pasta aberta (readmatrix, writematrix, ...) -------------------------------------------------------
// Contrato com o host/Worker: antes de cada execução o Worker chama setFileSession({ files, folder }) com os textos lidos
// da pasta (nome relativo -> texto UTF-8) e `folder: null` se não há pasta aberta; ao terminar chama takeWrittenFiles()
// e envia { type: 'files-out', files } à página. Se a sessão instalada com setSession tiver as funções
// `readTextFile(nome)` / `writeTextFile(nome, texto)`, elas têm prioridade (o runtime só valida o nome antes).
// Sem setFileSession o estado é "pasta aberta, sem arquivos": ler um arquivo ausente dá fileNotFound, e o que o script
// escreve pode ser lido de volta no mesmo script.

let fileState = { files: Object.create(null), folder: true, written: Object.create(null) };

/** Instala os arquivos da execução: files = { nome: texto }, folder = null se não há pasta aberta. Zera o que foi escrito. */
export function setFileSession(opts = {}) {
  const files = Object.create(null);
  if (opts.files) for (const k of Object.keys(opts.files)) files[k] = opts.files[k];
  fileState = { files, folder: opts.folder === undefined ? true : opts.folder, written: Object.create(null) };
}

/** Volta ao estado inicial (pasta aberta, sem arquivos, nada escrito). */
export function resetFileSession() { setFileSession({}); }

/** Nome de arquivo aceito: não vazio, sem '/', '\\', '..' nem ':'. Senão `badFileName`. */
export function checkFileName(name) {
  if (typeof name !== 'string' || name.trim() === '' || /[/\\:]/.test(name) || name.includes('..') || name.includes('\0')) {
    fail('badFileName', { name: typeof name === 'string' ? name : '' });
  }
  return name;
}

/** Texto do arquivo (sem BOM), ou erro `fileNotFound` (params { name, noFolder }). */
export function readTextFile(name) {
  checkFileName(name);
  let text;
  if (session && typeof session.readTextFile === 'function') text = session.readTextFile(name);
  else if (name in fileState.files) text = fileState.files[name];
  if (typeof text !== 'string') fail('fileNotFound', { name, noFolder: fileState.folder === null });
  return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
}

/** Grava em memória (o último vence) e atualiza os arquivos da sessão: uma leitura posterior vê o que foi escrito. */
export function writeTextFile(name, text) {
  checkFileName(name);
  if (session && typeof session.writeTextFile === 'function') session.writeTextFile(name, text);
  fileState.files[name] = text;
  fileState.written[name] = text;
}

/** Arquivos escritos desde setFileSession ({ nome: texto }); limpa a lista (os `files` da sessão ficam). */
export function takeWrittenFiles() {
  const w = fileState.written;
  fileState.written = Object.create(null);
  return { ...w };
}

/** true se há arquivos escritos pendentes (para o Worker decidir se envia `files-out`). */
export function hasWrittenFiles() { return Object.keys(fileState.written).length > 0; }
