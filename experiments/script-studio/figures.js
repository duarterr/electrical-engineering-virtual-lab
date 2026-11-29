// Script Studio · painel Figuras (fase 7). Recebe as mensagens `fig` do Worker e desenha com Plotly (assets/vendor, só traços SVG).
// Isolado de app.js: monta o próprio painel e a aba de navegação, traduz-se por figures-locales.json e segue lang/tema do <html>.
// Contrato da mensagem e limites: docs/SCRIPT-EXECUTION.md ("Figuras"). Sem estilos nem scripts inline (CSP do Studio).
//
// CSP: o Plotly cria <style> em tempo de execução, o que `style-src 'self'` bloqueia (o <style> vazio já viola a CSP e a folha fica nula;
// o Plotly então lança em `insertRule`). Em vez de afrouxar a CSP, `installStyleShim` entrega ao Plotly folhas de estilo construídas
// (CSSStyleSheet + adoptedStyleSheets), que não são estilo inline. Detalhes em docs/SCRIPT-EXECUTION.md.
import { buildPlot, DEFAULT_THEME } from './figures-plot.js';

const PLOTLY_URL = new URL('../../assets/vendor/plotly-2.35.2.min.js', import.meta.url).href;
const LOCALES_URL = new URL('figures-locales.json', import.meta.url).href;
const LANGS = ['pt-BR', 'en', 'es'];

// ---- Plotly sob a CSP ----------------------------------------------------------------------------
let shimmed = false;
/** Faz `document.getElementById('plotly.js-style-*')` devolver folhas construídas em vez de elementos <style> (bloqueados pela CSP). */
export function installStyleShim() {
  if (shimmed) return;
  shimmed = true;
  const orig = document.getElementById.bind(document);
  const sheets = new Map();
  document.getElementById = function getElementById(id) {
    if (typeof id === 'string' && id.startsWith('plotly.js-style-')) {
      let e = sheets.get(id);
      if (!e) {
        const sheet = new CSSStyleSheet();
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        e = { sheet, parentNode: { removeChild() { sheet.replaceSync(''); } } };
        sheets.set(id, e);
      }
      return e;
    }
    return orig(id);
  };
}

let plotlyPromise = null;
/** Carrega o Plotly sob demanda (um <script src> do mesmo servidor). */
export function loadPlotly() {
  if (window.Plotly) return Promise.resolve(window.Plotly);
  if (!plotlyPromise) {
    plotlyPromise = new Promise((resolve, reject) => {
      installStyleShim();
      // O Plotly empacota o CSS dos mapas (style-loader), injetado como <style> ao carregar: a CSP o bloqueia e os mapas não são usados.
      // Durante a avaliação do bundle, <style> vira <template> inerte. Restaurado logo depois.
      const create = document.createElement;
      const restore = () => { document.createElement = create; };
      const s = document.createElement('script');
      document.createElement = function createElement(tag, ...rest) { return String(tag).toLowerCase() === 'style' ? create.call(document, 'template') : create.call(document, tag, ...rest); };
      s.src = PLOTLY_URL;
      s.onload = () => { restore(); if (window.Plotly) resolve(window.Plotly); else reject(new Error('Plotly ausente')); };
      s.onerror = () => { restore(); plotlyPromise = null; reject(new Error('falha ao carregar o Plotly')); };
      document.head.appendChild(s);
    });
  }
  return plotlyPromise;
}

const el = (tag, cls, attrs = {}) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in p ? p[k] : m));

/** Cria o painel Figuras e a aba de navegação no Studio. Devolve a API (apply, exportPng, ...). */
export function createFigurePanel({ layout = document.getElementById('layout'), nav = document.querySelector('.s-nav') } = {}) {
  if (!document.querySelector('link[data-figures-css]')) {
    const l = el('link', '', { rel: 'stylesheet', href: new URL('figures.css', import.meta.url).href, 'data-figures-css': '' });
    document.head.appendChild(l);
  }
  let locales = null;
  const figs = new Map(); // id -> {id, spec, rev, div, pins, dirty, bound, rendered}
  let active = 0;
  let plotly = null;
  const state = { renders: 0, exports: [], errors: [] };

  // ---- DOM
  const panel = el('section', 's-panel s-figs-panel', { id: 'panel-figures', role: 'tabpanel', 'aria-labelledby': 'tab-figures' });
  const head = el('div', 's-panel-head');
  const h2 = el('h2'); head.appendChild(h2);
  const bar = el('div', 's-bar', { role: 'toolbar' }); head.appendChild(bar);
  const exportBtn = el('button', 's-btn', { type: 'button', id: 'fig-export' });
  const clearBtn = el('button', 's-btn', { type: 'button', id: 'fig-clear-tips' });
  bar.append(exportBtn, clearBtn);
  const tabs = el('div', 's-fig-tabs', { role: 'tablist' });
  const body = el('div', 's-fig-body');
  const empty = el('p', 's-empty');
  const note = el('p', 's-fig-note');
  const live = el('div', 'sr-only', { role: 'status', 'aria-live': 'polite' });
  body.appendChild(empty);
  panel.append(head, tabs, body, note, live);
  layout.appendChild(panel);
  layout.classList.add('has-figures');
  let navTab = null; let navLabel = null;
  if (nav) {
    navTab = el('button', 's-tab', { type: 'button', role: 'tab', id: 'tab-figures', 'data-target': 'figures', 'aria-selected': 'false', 'aria-controls': 'panel-figures', tabindex: '-1' });
    navLabel = el('span'); navTab.append(navLabel, el('i', 's-dot', { hidden: '' }));
    nav.appendChild(navTab);
  }

  const lang = () => { const l = document.documentElement.lang; return LANGS.includes(l) ? l : l && l.startsWith('es') ? 'es' : l && l.startsWith('pt') ? 'pt-BR' : 'en'; };
  const tr = (k, p) => { const d = locales ? (locales[lang()] || locales.en) : null; return fill((d && d[k]) ?? (locales && locales.en[k]) ?? k, p); };
  const theme = () => {
    const cs = getComputedStyle(document.documentElement);
    const v = (n, d) => (cs.getPropertyValue(n).trim() || d);
    return { dark: document.documentElement.dataset.theme === 'dark', ink: v('--ink', DEFAULT_THEME.ink), paper: v('--paper', DEFAULT_THEME.paper), line: v('--line', DEFAULT_THEME.line), muted: v('--muted', DEFAULT_THEME.muted), blue: v('--blue', DEFAULT_THEME.blue) };
  };
  const num = (v) => new Intl.NumberFormat(lang(), { maximumSignificantDigits: 6 }).format(v);
  const announce = (t) => { live.textContent = ''; live.textContent = t; };

  function renderText() {
    if (!locales) return;
    h2.textContent = tr('figsTitle'); navLabel && (navLabel.textContent = tr('figsNav'));
    bar.setAttribute('aria-label', tr('figsTitle'));
    tabs.setAttribute('aria-label', tr('figsTabs'));
    exportBtn.textContent = tr('exportPng'); exportBtn.dataset.tip = tr('exportPngTip');
    clearBtn.textContent = tr('clearTips'); clearBtn.dataset.tip = tr('clearTipsTip');
    empty.textContent = tr('figsEmpty');
    renderTabs();
    renderNote();
  }

  function renderTabs() {
    tabs.textContent = '';
    for (const f of [...figs.values()].sort((a, b) => a.id - b.id)) {
      const b = el('button', 's-fig-tab', { type: 'button', role: 'tab', 'aria-selected': String(f.id === active), tabindex: f.id === active ? '0' : '-1', 'data-fig': String(f.id) });
      b.textContent = tr('figTab', { n: f.id });
      b.addEventListener('click', () => select(f.id));
      b.addEventListener('keydown', (e) => {
        const ids = [...figs.keys()].sort((x, y) => x - y); const i = ids.indexOf(f.id);
        const j = e.key === 'ArrowRight' ? (i + 1) % ids.length : e.key === 'ArrowLeft' ? (i + ids.length - 1) % ids.length : -1;
        if (j >= 0) { e.preventDefault(); select(ids[j]); tabs.querySelector(`[data-fig="${ids[j]}"]`)?.focus(); }
      });
      tabs.appendChild(b);
    }
    empty.hidden = figs.size > 0;
    exportBtn.disabled = clearBtn.disabled = figs.size === 0;
    tabs.hidden = figs.size === 0;
  }

  function renderNote() {
    const f = figs.get(active);
    const dec = f ? Math.max(0, ...f.spec.axes.flatMap((a) => a.traces.map((t) => t.decimated || 0))) : 0;
    note.textContent = f ? `${tr('hint')}${dec ? ` ${tr('decimated', { n: dec })}` : ''}` : '';
  }

  function select(id) {
    if (!figs.has(id)) return;
    active = id;
    for (const f of figs.values()) f.div.hidden = f.id !== id;
    renderTabs(); renderNote();
    draw(figs.get(id));
  }

  // ---- desenho
  async function draw(f) {
    if (!f || f.id !== active) return;
    try {
      if (!plotly) { note.textContent = tr('loading'); plotly = await loadPlotly(); registerLocales(plotly); renderNote(); }
    } catch (e) { state.errors.push(String(e)); note.textContent = tr('loadFailed'); return; }
    if (!figs.has(f.id) || f.id !== active) return;
    const { data, layout: lay } = buildPlot(f.spec, { theme: theme(), tr: { x: tr('tipX'), y: tr('tipY') }, pins: f.pins, rev: String(f.rev), fmt: num });
    try {
      await plotly.react(f.div, data, lay, { displaylogo: false, responsive: true, locale: lang(), scrollZoom: true, modeBarButtonsToRemove: ['select2d', 'lasso2d', 'sendDataToCloud', 'toImage'], modeBarButtonsToAdd: [{ name: 'figurePng', title: tr('mbPng'), icon: plotly.Icons.camera, click: () => { exportPng(f.id).catch((e) => state.errors.push(String(e))); } }] });
      f.dirty = false; f.rendered = true; state.renders += 1;
      bind(f);
    } catch (e) { state.errors.push(String(e)); note.textContent = tr('renderFailed', { message: e.message || e }); }
  }

  function registerLocales(P) {
    for (const l of LANGS) {
      const d = locales[l];
      P.register({ moduleType: 'locale', name: l, dictionary: {
        Zoom: d.mbZoom, Pan: d.mbPan, 'Zoom in': d.mbZoomIn, 'Zoom out': d.mbZoomOut, Autoscale: d.mbAutoscale, 'Reset axes': d.mbReset,
        'Download plot as a png': d.mbPng, 'Toggle Spike Lines': d.mbSpike, 'Show closest data on hover': d.mbClosest, 'Compare data on hover': d.mbCompare,
      }, format: l === 'en' ? {} : { decimal: ',', thousands: '.' } });
    }
  }

  function bind(f) {
    if (f.bound) return;
    f.bound = true;
    f.div.on('plotly_click', (ev) => {
      const p = ev && ev.points && ev.points[0];
      if (!p || !p.data || !p.data.meta || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      togglePin(f, p.data.meta.axes, p.x, p.y);
    });
    f.div.on('plotly_clickannotation', (ev) => {
      const m = /^pin:(\d+)$/.exec((ev && ev.annotation && ev.annotation.name) || '');
      if (m) { f.pins.splice(Number(m[1]), 1); announce(tr('pinRemoved')); draw(f); }
    });
  }

  function togglePin(f, axes, x, y) {
    const i = f.pins.findIndex((q) => q.axes === axes && q.x === x && q.y === y);
    if (i >= 0) { f.pins.splice(i, 1); announce(tr('pinRemoved')); } else { f.pins.push({ axes, x, y }); announce(tr('pinned', { x: num(x), y: num(y) })); }
    draw(f);
  }
  function clearPins(f = figs.get(active)) { if (f && f.pins.length) { f.pins = []; announce(tr('pinRemoved')); draw(f); } }

  /** PNG sem blob: o Plotly gera o SVG (data URL), que desenhamos num canvas (a CSP só permite img-src 'self' data:). */
  async function exportPng(id = active) {
    const f = figs.get(id);
    if (!f) return null;
    if (!plotly || !f.rendered) await draw(f);
    const w = Math.max(320, f.div.clientWidth); const h = Math.max(240, f.div.clientHeight);
    const svgUrl = await plotly.toImage(f.div, { format: 'svg', width: w, height: h });
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('SVG')); img.src = svgUrl; });
    const scale = 2;
    const canvas = el('canvas'); canvas.width = w * scale; canvas.height = h * scale;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = theme().paper; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/png');
    state.exports.push({ id, bytes: url.length, prefix: url.slice(0, 22) });
    const a = el('a', '', { href: url, download: `figure-${id}.png` });
    document.body.appendChild(a); a.click(); a.remove();
    return url;
  }

  // ---- mensagens do Worker
  function drop(id) {
    const f = figs.get(id);
    if (!f) return;
    try { plotly && plotly.purge(f.div); } catch { /* ignora */ }
    f.div.remove(); figs.delete(id);
  }
  function apply(msg) {
    if (!msg || msg.type !== 'fig') return;
    let touched = null;
    for (const op of msg.ops || []) {
      if (op.op === 'reset') { for (const id of [...figs.keys()]) drop(id); active = 0; } else if (op.op === 'close') { drop(op.id); announce(tr('closed', { n: op.id })); if (active === op.id) active = 0; } else if (op.op === 'set') {
        let f = figs.get(op.id);
        if (!f) {
          const div = el('div', 's-fig-plot', { role: 'img', 'aria-label': tr('figCanvas', { n: op.id }), 'data-fig': String(op.id) });
          div.hidden = true; body.appendChild(div);
          f = { id: op.id, spec: op.spec, rev: 0, div, pins: [], dirty: true, bound: false, rendered: false };
          figs.set(op.id, f);
        }
        f.spec = op.spec; f.rev += 1; f.dirty = true; f.pins = f.pins.filter((p) => op.spec.axes[p.axes]);
        touched = op.id;
        announce(tr('updated', { n: op.id }));
      }
    }
    if (touched !== null && figs.has(msg.current)) active = msg.current;
    else if (!figs.has(active)) active = figs.size ? Math.max(...figs.keys()) : 0;
    for (const f of figs.values()) f.div.hidden = f.id !== active;
    renderTabs(); renderNote();
    if (figs.has(active)) draw(figs.get(active));
  }

  // ---- eventos
  exportBtn.addEventListener('click', () => { exportPng().catch((e) => state.errors.push(String(e))); });
  clearBtn.addEventListener('click', () => clearPins());
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const f = figs.get(active);
    if (f && f.pins.length && (panel.matches(':hover') || panel.contains(document.activeElement))) { e.preventDefault(); clearPins(f); }
  });
  let raf = 0;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; const f = figs.get(active); if (f && f.rendered && plotly) plotly.Plots.resize(f.div); });
  }) : null;
  ro && ro.observe(body);
  const mo = new MutationObserver(() => { renderText(); for (const f of figs.values()) { f.dirty = true; f.rendered = false; } draw(figs.get(active)); });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'data-theme'] });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => draw(figs.get(active)));

  const ready = fetch(LOCALES_URL).then((r) => r.json()).then((j) => { locales = j; renderText(); }).catch((e) => state.errors.push(String(e)));
  renderTabs();

  const api = {
    apply, exportPng, select, clearPins, ready, state, panel, navTab,
    /** Estado para testes e depuração: figuras, aba ativa, datatips. */
    snapshot: () => ({ active, figures: [...figs.values()].map((f) => ({ id: f.id, pins: f.pins.map((p) => ({ ...p })), rendered: f.rendered, spec: f.spec })) }),
    plotDiv: (id = active) => (figs.get(id) || {}).div || null,
    pin: (id, axes, x, y) => { const f = figs.get(id); if (f) togglePin(f, axes, x, y); },
    redraw: () => draw(figs.get(active)),
    dispose() { mo.disconnect(); ro && ro.disconnect(); panel.remove(); navTab && navTab.remove(); layout.classList.remove('has-figures'); },
  };
  window.__figs = api; // gancho de diagnóstico (scripts/lib/studio-figures-checks.mjs)
  return api;
}
