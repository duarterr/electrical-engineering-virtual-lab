// EEVL Script Studio · fase 3 · API da thread principal para o Worker de execução.
//
//   const s = createSession({ workerUrl?, onMessage, onLongRun?, onNotice? });
//   s.run(source, { format, lang }); s.stop(); s.pause(); s.step(); s.cont(); s.setFormat(f); s.dispose();
//
// - O Worker nasce de um Blob mínimo que só importa runtime-worker.js por URL absoluta: assim ele
//   herda a CSP da página (docs/SCRIPT-STUDIO.md, seção 3; fase 0).
// - Stop = terminate(), novo Worker e `restore` do último snapshot do workspace. A UI recebe
//   `{type:'stopped'}` (no lugar do `done` que o Worker não chegará a enviar).
// - `onLongRun(seconds)` é chamado uma vez quando a execução passa de 10 s (seção 4).
// - Console: no máximo 10 000 linhas; as mais antigas são descartadas. Cada mensagem `out` recebe
//   `dropped` (total de linhas descartadas desde o último clc) e, se > 0, `notice` (texto traduzido).

export const MAX_CONSOLE_LINES = 10000;
export const LONG_RUN_SECONDS = 10;

export const TRUNCATION_NOTICES = Object.freeze({
  'pt-BR': (n) => `... saída anterior truncada (${n} linhas removidas) ...`,
  en: (n) => `... earlier output truncated (${n} lines removed) ...`,
  es: (n) => `... salida anterior truncada (${n} líneas eliminadas) ...`,
});

function noticeLang(lang) {
  if (TRUNCATION_NOTICES[lang]) return lang;
  const base = String(lang || '').slice(0, 2).toLowerCase();
  if (base === 'pt') return 'pt-BR';
  if (base === 'es') return 'es';
  return 'en';
}

export function truncationNotice(lang, dropped) {
  return TRUNCATION_NOTICES[noticeLang(lang)](dropped);
}

// Mensagens internas do protocolo que a UI não precisa receber.
const INTERNAL = new Set(['ready', 'pong', 'restored']);

/**
 * @param {object} o
 * @param {string} [o.workerUrl] URL de runtime-worker.js (padrão: ao lado deste arquivo)
 * @param {(m:object)=>void} o.onMessage mensagens Worker -> UI (e `stopped`)
 * @param {(seconds:number)=>void} [o.onLongRun]
 * @param {(url:string)=>Worker} [o.createWorker] injeção para testes
 * @param {Function} [o.setTimer] injeção de setTimeout (testes)
 * @param {Function} [o.clearTimer] injeção de clearTimeout (testes)
 */
export function createSession({ workerUrl, onMessage, onLongRun, createWorker, setTimer, clearTimer } = {}) {
  const emit = typeof onMessage === 'function' ? onMessage : () => {};
  const setT = setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearT = clearTimer || ((id) => clearTimeout(id));
  const base = typeof location !== 'undefined' ? location.href : undefined;
  const absUrl = workerUrl ? new URL(workerUrl, base).href : new URL('./runtime-worker.js', import.meta.url).href;

  let worker = null;
  let blobUrl = null;
  let ready = false;
  let queue = [];
  let generation = 0;
  let disposed = false;
  let running = false;
  let longTimer = null;
  let snapshot = null; // último {env, decls} recebido
  let format = 'short';
  let lang = 'pt-BR';
  let lines = []; // console (últimas MAX_CONSOLE_LINES linhas)
  let dropped = 0;

  function clearLong() { if (longTimer !== null) { clearT(longTimer); longTimer = null; } }

  function revoke() {
    if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch { /* ignora */ } blobUrl = null; }
  }

  function post(m) {
    if (disposed || !worker) return;
    if (!ready) queue.push(m); else worker.postMessage(m);
  }

  function absorbOut(m) {
    const text = String(m.text ?? '');
    const incoming = text.split('\n');
    if (incoming[incoming.length - 1] === '') incoming.pop();
    let shown = text;
    if (incoming.length > MAX_CONSOLE_LINES) { // um único lote maior que o limite
      dropped += incoming.length - MAX_CONSOLE_LINES;
      incoming.splice(0, incoming.length - MAX_CONSOLE_LINES);
      shown = `${incoming.join('\n')}\n`;
    }
    lines.push(...incoming);
    if (lines.length > MAX_CONSOLE_LINES) {
      const drop = lines.length - MAX_CONSOLE_LINES;
      lines.splice(0, drop);
      dropped += drop;
    }
    const out = { ...m, text: shown, dropped };
    if (dropped > 0) out.notice = truncationNotice(lang, dropped);
    return out;
  }

  function handleWorkerMessage(gen, m) {
    if (gen !== generation || disposed || !m) return;
    if (m.type === 'ready') {
      ready = true;
      const q = queue; queue = [];
      for (const x of q) worker.postMessage(x);
      revoke();
    }
    if (m.type === 'snapshot') snapshot = { env: m.env, decls: m.decls };
    else if (m.type === 'format') format = m.format;
    else if (m.type === 'clc') { lines = []; dropped = 0; }
    if (m.type === 'done') { running = false; clearLong(); }
    if (INTERNAL.has(m.type)) return;
    emit(m.type === 'out' ? absorbOut(m) : m);
  }

  function handleWorkerError(gen, ev) {
    if (gen !== generation || disposed) return;
    const detail = (ev && (ev.message || ev.type)) || 'erro ao carregar o Worker';
    running = false;
    clearLong();
    emit({
      type: 'error',
      error: { code: 'workerFailed', params: { detail: String(detail) }, message: `Falha no Worker de execução: ${detail}`, line: null, func: null },
    });
    emit({ type: 'done', stats: { ms: 0, statements: 0, ok: false } });
  }

  function start() {
    generation += 1;
    const gen = generation;
    ready = false;
    queue = [];
    if (createWorker) {
      worker = createWorker(absUrl);
    } else {
      blobUrl = URL.createObjectURL(new Blob([`import ${JSON.stringify(absUrl)};`], { type: 'text/javascript' }));
      worker = new Worker(blobUrl, { type: 'module' });
    }
    worker.onmessage = (ev) => handleWorkerMessage(gen, ev.data);
    worker.onerror = (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); handleWorkerError(gen, ev); };
    worker.onmessageerror = (ev) => handleWorkerError(gen, ev);
  }

  function kill() {
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      worker = null;
    }
    revoke();
    clearLong();
  }

  start();

  return {
    /** Inicia uma execução. Ignorada (devolve false) se já houver uma em curso. */
    run(source, opts = {}) {
      if (disposed || running) return false;
      if (opts.format) format = opts.format;
      if (opts.lang) lang = opts.lang;
      running = true;
      clearLong();
      if (onLongRun) longTimer = setT(() => { longTimer = null; if (running) onLongRun(LONG_RUN_SECONDS); }, LONG_RUN_SECONDS * 1000);
      // kind: 'script' (Run do editor: as declarações recomeçam) ou 'command' (linha de comando: mantém).
      post({ type: 'run', source: String(source), format, lang, kind: opts.kind === 'command' ? 'command' : 'script' });
      return true;
    },
    /** Stop: encerra o Worker, cria outro e restaura o último snapshot. */
    stop() {
      if (disposed) return;
      const wasRunning = running;
      running = false;
      kill();
      start();
      post({ type: 'restore', snapshot: snapshot ? { ...snapshot, format } : { env: {}, decls: {}, format } });
      if (wasRunning) emit({ type: 'stopped' });
    },
    pause() { post({ type: 'pause' }); },
    step() { post({ type: 'step' }); },
    cont() { post({ type: 'continue' }); },
    setBreakpoints(linesList) { post({ type: 'breakpoints', lines: [...linesList] }); },
    setFormat(f) { format = f; post({ type: 'setFormat', format: f }); },
    /** Console atual (últimas 10 000 linhas) e linhas descartadas. */
    getConsole() { return { lines: lines.slice(), dropped, notice: dropped > 0 ? truncationNotice(lang, dropped) : null }; },
    isRunning() { return running; },
    /** Mensagem arbitrária ao Worker (testes e diagnóstico). */
    postRaw(m) { post(m); },
    dispose() {
      if (disposed) return;
      disposed = true;
      running = false;
      kill();
      queue = [];
    },
  };
}
