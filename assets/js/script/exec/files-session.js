// Sessão de arquivos de uma execução do Script Studio (lado do host/Worker; docs/SCRIPT-EXECUTION.md, "Arquivos da pasta").
// Módulo ESM puro, sem DOM. O condutor cria uma sessão por execução a partir da configuração que a página manda em `run`
// ({files, folder, problems}) e a entrega ao runtime pelos ganchos `readTextFile(nome)` / `writeTextFile(nome, texto)` de
// `setSession`; as funções de dados (readmatrix, writematrix...) só chamam esses ganchos (runtime/io.js):
//   - `files`: {nome: texto} que a página leu da pasta aberta (só a raiz); `folder`: nome da pasta ou null (sem pasta);
//   - `problems`: {nome: {code, params}} para arquivos que a página não entregou (grande demais, ilegível, não enviado): o erro
//     só aparece quando o script pede esse arquivo;
//   - `writeTextFile` acumula em memória (o último vence) e atualiza `files`: uma leitura posterior no mesmo script vê o escrito;
//   - `take()` devolve (e esquece) o que foi escrito desde a última chamada; o condutor o envia à página em `files-out`.
// Também exporta o que a página reutiliza: validação de nome e limites.
import { fail } from '../runtime/errors.js';

export const FILE_LIMITS = Object.freeze({
  maxFileBytes: 20 * 1024 * 1024, // por arquivo, lido ou escrito
  maxTotalBytes: 20 * 1024 * 1024, // total enviado pela página quando o nome do arquivo não é literal
  maxWrittenFiles: 100, // arquivos diferentes gravados por uma execução
});

/** Nome aceito: texto não vazio, sem '/', '\\', '..', ':' nem caracteres de controle; '.' também não. */
export function isValidFileName(name) {
  if (typeof name !== 'string' || name === '' || name === '.') return false;
  if (name.includes('/') || name.includes('\\') || name.includes('..') || name.includes(':')) return false;
  for (let i = 0; i < name.length; i++) if (name.charCodeAt(i) < 32) return false;
  return true;
}

/** Tamanho em bytes UTF-8 de um texto. */
export function utf8Length(text) {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(text).length;
  return unescape(encodeURIComponent(text)).length; // reserva (sem TextEncoder)
}

const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

/**
 * @param {{files?: object, folder?: string|null, problems?: object|null}} cfg configuração enviada pela página
 * @param {{onWrite?: (nome: string) => void}} [opts]
 */
export function createFileSession(cfg = {}, { onWrite = null } = {}) {
  const files = Object.create(null);
  if (cfg.files) for (const k of Object.keys(cfg.files)) files[k] = cfg.files[k];
  const problems = cfg.problems || null;
  const noFolder = typeof cfg.folder !== 'string';
  const written = new Map(); // nome -> texto (tudo o que foi escrito)
  let dirty = new Set(); // nomes escritos desde o último take()
  return {
    /** Gancho `readTextFile` do runtime: texto, ou erro badFileName / fileTooLarge / fileReadError / fileNotSent / fileNotFound. */
    readTextFile(name) {
      if (!isValidFileName(name)) fail('badFileName', { name: String(name) });
      if (has(files, name)) return String(files[name]);
      if (has(problems, name)) fail(problems[name].code, { name, ...(problems[name].params || {}) });
      return fail('fileNotFound', { name, noFolder });
    },
    /** Gancho `writeTextFile` do runtime: em memória, o último vence; a leitura seguinte vê o escrito. */
    writeTextFile(name, text) {
      if (!isValidFileName(name)) fail('badFileName', { name: String(name) });
      const t = String(text);
      const bytes = utf8Length(t);
      if (bytes > FILE_LIMITS.maxFileBytes) fail('fileTooLarge', { name, mb: Math.ceil(bytes / 1048576), limit: FILE_LIMITS.maxFileBytes / 1048576 });
      if (!written.has(name) && written.size >= FILE_LIMITS.maxWrittenFiles) fail('tooManyFiles', { limit: FILE_LIMITS.maxWrittenFiles });
      written.set(name, t);
      dirty.add(name);
      files[name] = t;
      if (problems) delete problems[name];
      if (onWrite) onWrite(name);
    },
    /** {nome: texto} do que foi escrito desde a última chamada (e esquece), ou null se nada. */
    take() {
      if (!dirty.size) return null;
      const out = Object.create(null);
      for (const n of dirty) out[n] = written.get(n);
      dirty = new Set();
      return out;
    },
    writtenNames() { return [...written.keys()]; },
  };
}
