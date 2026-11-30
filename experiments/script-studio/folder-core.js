// Lógica pura da lista de arquivos da pasta do computador (sem DOM, testada em Node: tests/script-studio-folder.test.mjs).
// Usada por app.js. Decisões e limites: docs/SCRIPT-EXECUTION.md ("Arquivos e abas" → pasta do computador).
import { validateName, extensionOf } from './files-core.js';

/** Intervalo mínimo entre duas atualizações automáticas da lista (ao voltar o foco à janela). */
export const REFRESH_MIN_MS = 2000;

/**
 * Valida o nome de destino de um Renomear no disco. Regras do files-core (sem espaços nas pontas, sem / \ : * ? " < > |,
 * sem ponto inicial, até 80 caracteres). Sem extensão conhecida, mantém a do arquivo atual (o Studio só lista o que abre).
 * `taken` são os nomes existentes na pasta; o próprio arquivo não conta (trocar só maiúsculas/minúsculas é permitido).
 * Erros: 'empty' | 'tooLong' | 'chars' | 'dots' | 'exists' | 'same' (mesmo nome, nada a fazer).
 */
export function validateTarget(raw, current, taken) {
  const v = validateName(raw);
  if (!v.ok) return v;
  const name = extensionOf(v.name) ? v.name : `${v.name}${extensionOf(current) || '.evls'}`;
  if (name.length > 80) return { ok: false, error: 'tooLong' };
  if (name === current) return { ok: false, error: 'same', name };
  const lower = name.toLowerCase();
  if ([...taken].some((n) => n !== current && n.toLowerCase() === lower)) return { ok: false, error: 'exists', name };
  return { ok: true, name };
}

/**
 * Como renomear no disco: 'move' quando o handle tem `move(nome)` (Chrome/Edge recentes); senão 'copy' (criar o novo, gravar e
 * apagar o original). Sem `move`, trocar só a caixa das letras não é seguro (em sistemas que ignoram a caixa o "novo" é o próprio
 * arquivo e apagar o original o perderia): 'unsupported'.
 */
export function renameStrategy(handle, from = '', to = '') {
  if (handle && typeof handle.move === 'function') return 'move';
  return from && to && from.toLowerCase() === to.toLowerCase() ? 'unsupported' : 'copy';
}

/**
 * Resultado de `dirHandle.resolve(handle)` → nome do arquivo na pasta, se ele está diretamente nela; senão null.
 * Arquivo em subpasta (caminho com mais de um nome) ou fora da pasta (null) não entra na lista nem liga a aba.
 */
export function folderNameOf(path) {
  return Array.isArray(path) && path.length === 1 && typeof path[0] === 'string' ? path[0] : null;
}

/** Se a pasta deve ser relida agora: há pasta, nenhum seletor/leitura em andamento e já passou o intervalo mínimo. */
export function shouldRefresh({ hasDir, busy, now, last, minMs = REFRESH_MIN_MS }) {
  return !!hasDir && !busy && (!last || now - last >= minMs);
}
