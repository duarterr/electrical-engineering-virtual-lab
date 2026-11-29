// EEVL Script Studio · fase 3 · condutor do modo de depuração (lógica pura).
//
// Consome o gerador `main(rt, env, io)` emitido pelo tradutor (docs/SCRIPT-STUDIO.md, seções 4, 5 e 9).
// O gerador dá `yield <linha>` antes de cada instrução. O condutor:
//   - acompanha a linha atual e conta instruções;
//   - implementa pausa, passo e continuar (e um conjunto de pontos de parada, para a UI futura);
//   - agrupa a saída em lotes (a cada ~50 ms ou acima de 200 itens) e a envia por `post(mensagem)`
//     com `seq` crescente;
//   - constrói o objeto `io` do contrato (display, publish, write, format, clc, clearVars...);
//   - converte exceções na mensagem `error` e termina sempre com `snapshot` + `done`.
// Sem APIs de Worker nem de DOM: roda em Node nos testes. O relógio e a devolução de controle ao
// laço de eventos são injetáveis, para testes determinísticos.

import { formatValue } from '../runtime/format.js';

export const FORMATS = Object.freeze(['short', 'long', 'shortEng', 'longEng']);
export const MAX_FULL_ELEMENTS = 1e6; // acima disso o workspace recebe só um resumo (seção 4)
export const MAX_OUT_ITEMS = 200;
/** Texto máximo de console por execução (seção 4): acima disso a saída é descartada com um aviso, para que
 *  um laço com disp de textos longos não congele a página (o Stop continua respondendo). */
export const MAX_RUN_OUTPUT = 4 * 1024 * 1024;
/** Elementos máximos guardados no snapshot (≈ 200 MB de double): variáveis acima ficam de fora (`skipped`). */
export const MAX_SNAPSHOT_ELEMENTS = 2.5e7;
const OUTPUT_TRUNCATED = {
  'pt-BR': '[saída truncada: limite de texto por execução atingido]',
  en: '[output truncated: per-run text limit reached]',
  es: '[salida truncada: se alcanzó el límite de texto por ejecución]',
};
export const FLUSH_MS = 50;
export const SLICE_MS = 10;

// ---- valores ---------------------------------------------------------------------------------

const isMatrix = (v) => v !== null && typeof v === 'object' && v.type === 'matrix';

function elementCount(v) {
  if (isMatrix(v)) return v.rows * v.cols;
  if (typeof v === 'string') return v.length;
  return 1;
}

function classOfValue(v) {
  if (typeof v === 'number' || (isMatrix(v) && !v.logical)) return 'double';
  if (typeof v === 'boolean' || (isMatrix(v) && v.logical)) return 'logical';
  if (typeof v === 'string') return 'char';
  if (v && v.type === 'sys') return 'sys';
  if (v && v.type === 'function') return 'function';
  return 'unknown';
}

/** Cópia estruturalmente clonável de um valor (matrizes copiadas; valores opacos viram `null`). */
export function snapshotValue(v, copy = true) {
  if (isMatrix(v)) {
    return copy ? { ...v, re: v.re.slice(), im: v.im ? v.im.slice() : null } : { ...v };
  }
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? null : v;
  try { return structuredClone(v); } catch { return null; } // p.ex. função com closure
}

/** Resumo de um valor grande: {size, class, complex, min, max, first}. */
export function summarizeValue(v) {
  const size = isMatrix(v) ? [v.rows, v.cols] : typeof v === 'string' ? (v.length ? [1, v.length] : [0, 0]) : [1, 1];
  const out = { size, class: classOfValue(v), complex: isMatrix(v) && v.im !== null, min: null, max: null, first: [] };
  if (isMatrix(v)) {
    const { re, im } = v;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < re.length; i++) {
      const x = im ? Math.hypot(re[i], im[i]) : re[i];
      if (x < min) min = x;
      if (x > max) max = x;
    }
    out.min = min === Infinity ? null : min;
    out.max = max === -Infinity ? null : max;
    out.first = Array.from(re.subarray(0, 10));
  } else if (typeof v === 'string') {
    out.first = [v.slice(0, 50)];
  } else if (out.class === 'function') {
    out.text = typeof v.text === 'string' ? v.text : '@';
  }
  return out;
}

/** Entrada de `ws` para uma variável: valor completo (cópia) ou resumo (acima de 1e6 elementos). */
export function wsEntry(name, value) {
  if (elementCount(value) > MAX_FULL_ELEMENTS) return { name, value: null, summary: summarizeValue(value) };
  const copy = snapshotValue(value);
  // valor opaco (função, com closures): não é clonável; a UI recebe só o resumo (`class`, `text`)
  if (copy === null && value !== null) return { name, value: null, summary: summarizeValue(value) };
  return { name, value: copy, summary: null };
}

// ---- erros -----------------------------------------------------------------------------------

/** Converte qualquer exceção na forma `{code, params, message, line, func}` da mensagem `error`. */
export function errorToMessage(e, fallbackLine = null) {
  const known = e && typeof e === 'object' && typeof e.code === 'string';
  let line = null;
  if (e && typeof e === 'object') {
    if (Number.isFinite(e.line)) line = e.line;
    else if (e.loc && Number.isFinite(e.loc.line)) line = e.loc.line;
  }
  if (line === null) line = fallbackLine;
  if (known) {
    return {
      code: e.code,
      params: e.params && typeof e.params === 'object' ? e.params : {},
      message: String(e.message),
      line,
      func: e.func ?? null,
    };
  }
  const detail = e && e.message !== undefined ? String(e.message) : String(e);
  return {
    code: 'internalError',
    params: { detail },
    message: `Erro interno: ${detail}`,
    line,
    func: null,
  };
}

// ---- remetente com seq -----------------------------------------------------------------------

/** `send(msg)` acrescenta `seq` crescente; `counter` pode ser compartilhado (um por Worker). */
export function makeSender(post, counter = { n: 0 }) {
  return (msg) => { counter.n += 1; post({ ...msg, seq: counter.n }); };
}

/** Prefixo traduzido dos avisos (`warning`) no console. */
export const WARNING_PREFIX = Object.freeze({ 'pt-BR': 'Aviso: ', en: 'Warning: ', es: 'Advertencia: ' });
export const warningPrefix = (lang) => WARNING_PREFIX[lang] ?? WARNING_PREFIX['pt-BR'];

const defaultYield = () => new Promise((resolve) => setTimeout(resolve, 0));

// ---- condutor --------------------------------------------------------------------------------

export class Conductor {
  /**
   * @param {object} o
   * @param {(m:object)=>void} o.post recebe cada mensagem Worker -> página (já com `seq`)
   * @param {{n:number}} [o.counter] contador de `seq` compartilhado
   * @param {object} o.env workspace do script (Object.create(null)), persiste entre execuções
   * @param {object} o.decls tabela de declarações, persiste com `env`
   * @param {string} [o.format] formato numérico da sessão
   * @param {string} [o.lang] idioma da saída
   * @param {()=>number} [o.now] relógio em ms
   * @param {()=>Promise} [o.yieldFn] devolve o controle ao laço de eventos (injetável)
   * @param {number} [o.sliceMs] trabalho contínuo máximo entre devoluções de controle
   * @param {number} [o.checkEvery] a cada quantas instruções consulta o relógio
   * @param {number} [o.flushMs] intervalo máximo entre lotes
   * @param {number} [o.maxItems] itens de saída por lote
   */
  constructor(o) {
    this.send = makeSender(o.post, o.counter);
    this.env = o.env;
    this.decls = o.decls;
    this.format = o.format || 'short';
    this.lang = o.lang || 'pt-BR';
    this.now = o.now || (() => performance.now());
    this.yieldFn = o.yieldFn || defaultYield;
    this.sliceMs = o.sliceMs ?? SLICE_MS;
    this.checkEvery = o.checkEvery ?? 64;
    this.flushMs = o.flushMs ?? FLUSH_MS;
    this.maxItems = o.maxItems ?? MAX_OUT_ITEMS;
    this.breakpoints = new Set(); // linhas; ao receber o yield de uma delas, pausa antes de executá-la
    this.statements = 0;
    this.line = null;
    this.state = 'idle'; // 'idle' | 'running' | 'paused'
    this.pauseReq = false;
    this.stepReq = false;
    this.wake = null;
    this.outItems = [];
    this.outBytes = 0; // texto enviado nesta execução (limite MAX_RUN_OUTPUT)
    this.maxRunOutput = o.maxRunOutput ?? MAX_RUN_OUTPUT;
    this.pending = new Map(); // nome -> entrada de ws (coalescência por lote)
    this.sentLine = null;
    this.lastFlush = 0;
    this.timeFlush = false; // modo rápido: a saída é descarregada por tempo (a cada flushMs), não por instrução
    this.rt = o.rt || null; // runtime (módulo ou objeto congelado); sem ele o condutor não instala canais
    this.io = this.#makeIo();
  }

  /**
   * Instala os canais do runtime no começo de CADA execução: saída, avisos (com prefixo traduzido),
   * estado de avisos zerado e ganchos de sessão (format/lang/clc/clear/who). Tolera runtime sem
   * `setSession` (antes da integração).
   */
  installRuntime(rt = this.rt) {
    if (!rt) return;
    const self = this;
    if (typeof rt.setOutputSink === 'function') rt.setOutputSink((text) => self.io.write(text));
    if (typeof rt.setWarningSink === 'function') {
      rt.setWarningSink((w) => self.io.writeWarning(`${warningPrefix(self.lang)}${w && w.message !== undefined ? w.message : ''}`));
    }
    if (typeof rt.resetWarningState === 'function') rt.resetWarningState();
    if (typeof rt.setActiveIo === 'function') rt.setActiveIo(self.io);
    if (typeof rt.setFigureHook === 'function') rt.setFigureHook(() => { if (self.timeFlush) self.#tickFlush(); });
    if (typeof rt.setSession === 'function') {
      rt.setSession({
        format: () => self.format,
        setFormat: (f) => self.io.setFormat(f),
        lang: () => self.lang,
        clc: () => self.io.clc(),
        clearVars: (names) => self.io.clearVars(names),
        variableNames: () => Object.keys(self.env),
      });
    }
  }

  // -- io do contrato --

  #makeIo() {
    const self = this;
    return {
      env: self.env,
      decls: self.decls,
      get format() { return self.format; },
      get lang() { return self.lang; },
      write(text) {
        if (self.outBytes > self.maxRunOutput) return; // já truncada: descarta
        let s = String(text);
        if (!s.endsWith('\n')) s += '\n';
        self.outBytes += s.length;
        if (self.outBytes > self.maxRunOutput) {
          const room = Math.max(0, s.length - (self.outBytes - self.maxRunOutput));
          s = `${s.slice(0, room)}${room && !s.slice(0, room).endsWith('\n') ? '\n' : ''}${OUTPUT_TRUNCATED[self.lang] || OUTPUT_TRUNCATED.en}\n`;
        }
        self.outItems.push(s);
        if (self.outItems.length > self.maxItems) self.flush();
        else if (self.timeFlush) self.#tickFlush();
      },
      /** Aviso: sai como mensagem `out` própria (`kind: 'warning'`), para a UI dar estilo. */
      writeWarning(text) {
        const s = String(text);
        self.flush();
        self.send({ type: 'out', text: s.endsWith('\n') ? s : `${s}\n`, kind: 'warning' });
      },
      display(name, value) {
        self.io.write(formatValue(value, { name, format: self.format, lang: self.lang }));
        self.io.publish(name, value);
      },
      publish(name, value) {
        self.pending.delete(name); // a última publicação vale e ocupa a última posição
        self.pending.set(name, wsEntry(name, value));
        if (self.timeFlush) self.#tickFlush();
      },
      setFormat(f) {
        if (!FORMATS.includes(f)) return false;
        self.format = f;
        self.send({ type: 'format', format: f });
        return true;
      },
      clc() {
        self.outItems.length = 0; // o que ainda não foi enviado seria apagado de qualquer modo
        self.send({ type: 'clc' });
      },
      clearVars(names) {
        const all = names === null || names === undefined;
        const list = all ? Object.keys(self.env) : [...names];
        for (const n of list) {
          delete self.env[n];
          delete self.decls[n];
          self.pending.delete(n);
        }
        self.send({ type: 'cleared', names: list, all });
      },
    };
  }

  /** Modo rápido: descarrega o lote se já passou `flushMs` desde o último envio. */
  #tickFlush() {
    if (this.now() - this.lastFlush >= this.flushMs) this.flush();
  }

  // -- mensagens da página --

  /** 'pause' | 'step' | 'continue' */
  handle(type) {
    if (type === 'pause') {
      if (this.state === 'running') this.pauseReq = true;
    } else if (type === 'step') {
      if (this.state === 'paused') { this.stepReq = true; this.#wake(); } else if (this.state === 'running') this.pauseReq = true;
    } else if (type === 'continue') {
      this.pauseReq = false;
      if (this.state === 'paused') { this.state = 'running'; this.#wake(); }
    }
  }

  setBreakpoints(lines) { this.breakpoints = new Set(lines || []); }

  #wake() { const w = this.wake; this.wake = null; if (w) w(); }

  // -- envio em lotes --

  /** Envia saída e variáveis pendentes e a linha atual (se mudou). Ordem: out, ws, line. */
  flush() {
    if (this.outItems.length) {
      const text = this.outItems.join('');
      this.outItems.length = 0;
      this.send({ type: 'out', text });
    }
    if (this.pending.size) {
      const vars = [...this.pending.values()];
      this.pending.clear();
      this.send({ type: 'ws', vars });
    }
    const fig = this.rt && typeof this.rt.takeFigureOps === 'function' ? this.rt.takeFigureOps() : null;
    if (fig) this.send({ type: 'fig', ops: fig.ops, current: fig.current });
    if (this.line !== null && this.line !== this.sentLine) {
      this.sentLine = this.line;
      this.send({ type: 'line', line: this.line });
    }
    this.lastFlush = this.now();
  }

  // -- execução --

  #step(gen) {
    const r = gen.next();
    if (r.done) return true;
    if (typeof r.value === 'number') this.line = r.value;
    this.statements += 1;
    return false;
  }

  async #pausedLoop(gen) {
    this.flush();
    this.state = 'paused';
    this.send({ type: 'paused', line: this.line });
    while (this.state === 'paused') {
      if (!this.stepReq) await new Promise((resolve) => { this.wake = resolve; });
      if (this.stepReq) {
        this.stepReq = false;
        if (this.state !== 'paused') break; // 'continue' chegou junto
        if (this.#step(gen)) return true;
        this.flush();
        this.send({ type: 'paused', line: this.line });
      }
    }
    return false;
  }

  /**
   * Executa o gerador até o fim ou erro. Nunca rejeita: erros viram `error`.
   * Ao final: saída pendente, [error], snapshot e done.
   */
  async run(gen) {
    const t0 = this.now();
    this.lastFlush = t0;
    this.statements = 0;
    this.line = null;
    this.sentLine = null;
    this.state = 'running';
    this.pauseReq = false;
    this.stepReq = false;
    this.outBytes = 0;
    let failed = false;
    this.installRuntime();
    try {
      let finished = false;
      while (!finished) {
        const s0 = this.now();
        let n = 0;
        for (;;) {
          if (this.#step(gen)) { finished = true; break; }
          if (this.pauseReq || (this.breakpoints.size && this.breakpoints.has(this.line))) {
            this.pauseReq = false;
            if (await this.#pausedLoop(gen)) { finished = true; break; }
            break; // continuar: nova fatia
          }
          if (this.outItems.length > this.maxItems) this.flush();
          if (++n % this.checkEvery === 0) {
            const t = this.now();
            if (t - this.lastFlush >= this.flushMs) this.flush();
            if (t - s0 >= this.sliceMs) break;
          }
        }
        if (finished) break;
        if (this.now() - this.lastFlush >= this.flushMs) this.flush();
        await this.yieldFn(); // deixa chegar pause/step/continue
      }
    } catch (e) {
      failed = true;
      this.flush();
      this.send({ type: 'error', error: errorToMessage(e, this.line) });
    }
    this.state = 'idle';
    this.flush();
    this.send({ type: 'snapshot', ...this.snapshot() });
    this.send({ type: 'done', stats: { ms: this.now() - t0, statements: this.statements, ok: !failed } });
  }

  /**
   * Modo rápido (docs/SCRIPT-STUDIO.md, seção 4): executa `callMain()` (que chama o `main(rt, env, io)`
   * síncrono do módulo emitido) de uma vez, sem fatias, pausa nem passo. A saída e as variáveis publicadas
   * saem em lotes por tempo (postMessage de um Worker ocupado continua sendo entregue). No fim: out, ws,
   * [error] e done; sem `snapshot` (o workspace do modo rápido não volta à sessão de depuração).
   */
  runFast(callMain) {
    const t0 = this.now();
    this.lastFlush = t0;
    this.statements = 0;
    this.line = null;
    this.sentLine = null;
    this.state = 'running';
    this.outBytes = 0;
    this.timeFlush = true;
    let failed = false;
    let err = null;
    try {
      this.installRuntime();
      callMain();
    } catch (e) {
      failed = true;
      err = e;
    }
    this.timeFlush = false;
    this.state = 'idle';
    this.flush();
    if (failed) this.send({ type: 'error', error: errorToMessage(err, null) });
    this.send({ type: 'done', stats: { ms: this.now() - t0, statements: 0, ok: !failed } });
  }

  /** `{env, decls}` clonáveis; valores opacos (funções) ficam de fora e seus nomes em `skipped`. */
  snapshot() {
    // Sem protótipo: uma variável chamada __proto__ é uma chave comum (com {} ela trocaria o protótipo e sumiria).
    const env = Object.create(null);
    const decls = Object.create(null);
    const skipped = [];
    let total = 0;
    for (const k of Object.keys(this.env)) {
      const v = this.env[k];
      const n = elementCount(v);
      if (total + n > MAX_SNAPSHOT_ELEMENTS) { skipped.push(k); continue; } // grande demais para guardar
      total += n;
      const s = snapshotValue(v, false); // postMessage copia
      if (s === null && v !== null) skipped.push(k);
      else env[k] = s;
    }
    for (const k of Object.keys(this.decls)) if (k in env) decls[k] = { ...this.decls[k], size: this.decls[k].size ? [...this.decls[k].size] : null };
    return { env, decls, skipped };
  }
}
