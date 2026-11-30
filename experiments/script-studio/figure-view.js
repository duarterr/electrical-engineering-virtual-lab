// Script Studio · figura individual e barra de ferramentas, compartilhadas pelo painel Figuras (figures.js), pela sobreposição
// "expandir" e pela janela da figura (figure-window.html). Desenha com figures-plot.js; sem estilos nem scripts inline (CSP).
// Regras (docs/SCRIPT-EXECUTION.md, "Figuras"): a grade do botão e o modo datatip são só visualização e não mudam o runtime.
import { buildPlot, gridState } from './figures-plot.js';
import { ensureFigureSprite, figureIcon } from './figure-icons.js';

export const LANGS = ['pt-BR', 'en', 'es'];
export const LOCALES_URL = new URL('figures-locales.json', import.meta.url).href;

export const el = (tag, cls, attrs = {}) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in p ? p[k] : m));

/** Idioma de <html lang> restrito aos três suportados. */
export function currentLang() {
  const l = document.documentElement.lang;
  return LANGS.includes(l) ? l : l && l.startsWith('es') ? 'es' : l && l.startsWith('pt') ? 'pt-BR' : 'en';
}
/** Cores do tema vindas das variáveis CSS do site (valores computados em <html>). */
export function readTheme(defaults) {
  const cs = getComputedStyle(document.documentElement);
  const v = (n, d) => (cs.getPropertyValue(n).trim() || d);
  return { dark: document.documentElement.dataset.theme === 'dark', ink: v('--ink', defaults.ink), paper: v('--paper', defaults.paper), line: v('--line', defaults.line), muted: v('--muted', defaults.muted), blue: v('--blue', defaults.blue) };
}
export const loadLocales = () => fetch(LOCALES_URL).then((r) => r.json());
/** Função de tradução sobre o dicionário carregado (cai em en e depois na chave). */
export function makeTr(getLocales) {
  return (k, p) => { const L = getLocales(); const d = L ? (L[currentLang()] || L.en) : null; return fill((d && d[k]) ?? (L && L.en[k]) ?? k, p); };
}

/** Dicas da barra do Plotly nos três idiomas. */
export function registerPlotlyLocales(P, locales) {
  for (const l of LANGS) {
    const d = locales[l];
    P.register({ moduleType: 'locale', name: l, dictionary: {
      Zoom: d.mbZoom, Pan: d.mbPan, 'Zoom in': d.mbZoomIn, 'Zoom out': d.mbZoomOut, Autoscale: d.mbAutoscale, 'Reset axes': d.mbReset,
      'Download plot as a png': d.mbPng, 'Toggle Spike Lines': d.mbSpike, 'Show closest data on hover': d.mbClosest, 'Compare data on hover': d.mbCompare,
    }, format: l === 'en' ? {} : { decimal: ',', thousands: '.' } });
  }
}

/**
 * Uma figura numa <div>. `ctx`: {tr, theme(), lang(), num(v), announce(t), getPlotly(), tipMode(), defaults, onError(e), onDrawn(view), onExport(info)}.
 * Campos públicos: id, spec, rev, div, pins, dirty, rendered, gridOverride, wanted (função: ainda vale desenhar?).
 */
export function createFigureView(ctx, id, spec, div) {
  const v = { id, spec, rev: 0, div, pins: [], dirty: true, bound: false, rendered: false, gridOverride: null, disposed: false, wanted: () => true };

  v.setSpec = (next) => {
    v.spec = next; v.rev += 1; v.dirty = true;
    v.pins = v.pins.filter((p) => next.axes[p.axes]);
    v.gridOverride = null; // regra: uma nova especificação do script vale de novo (docs/SCRIPT-EXECUTION.md)
  };
  v.grid = () => gridState(v.spec, v.gridOverride);
  v.toggleGrid = () => { v.gridOverride = v.grid() ? 'off' : 'on'; ctx.announce(ctx.tr(v.grid() ? 'gridOnMsg' : 'gridOffMsg')); return v.draw(); };

  v.draw = async () => {
    if (v.disposed || !v.wanted()) return;
    let P;
    try { P = await ctx.getPlotly(); } catch (e) { ctx.onError(e, 'load'); return; }
    if (v.disposed || !v.wanted()) return;
    const { data, layout } = buildPlot(v.spec, { theme: ctx.theme(), tr: { x: ctx.tr('tipX'), y: ctx.tr('tipY') }, pins: v.pins, rev: String(v.rev), fmt: ctx.num, gridOverride: v.gridOverride });
    try {
      await P.react(v.div, data, layout, {
        displaylogo: false, responsive: true, locale: ctx.lang(), scrollZoom: true, modeBarButtonsToRemove: ['select2d', 'lasso2d', 'sendDataToCloud', 'toImage'],
        modeBarButtonsToAdd: [{ name: 'figurePng', title: ctx.tr('mbPng'), icon: P.Icons.camera, click: () => { v.exportPng().catch((e) => ctx.onError(e, 'export')); } }],
      });
      v.dirty = false; v.rendered = true;
      bind();
      ctx.onDrawn && ctx.onDrawn(v);
    } catch (e) { ctx.onError(e, 'render'); }
  };

  function bind() {
    if (v.bound) return;
    v.bound = true;
    v.div.on('plotly_click', (ev) => {
      if (!ctx.tipMode()) return; // modo datatip desligado: clicar num ponto não fixa nada
      const p = ev && ev.points && ev.points[0];
      if (!p || !p.data || !p.data.meta || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      v.togglePin(p.data.meta.axes, p.x, p.y, p.data.meta.side === 'right' ? 'right' : 'left');
    });
    v.div.on('plotly_clickannotation', (ev) => { // clicar num datatip fixo o remove, com o modo ligado ou não
      const m = /^pin:(\d+)$/.exec((ev && ev.annotation && ev.annotation.name) || '');
      if (m) { v.pins.splice(Number(m[1]), 1); ctx.announce(ctx.tr('pinRemoved')); v.draw(); }
    });
  }

  v.togglePin = (axes, x, y, side = 'left') => {
    const i = v.pins.findIndex((q) => q.axes === axes && q.x === x && q.y === y && (q.side || 'left') === side);
    if (i >= 0) { v.pins.splice(i, 1); ctx.announce(ctx.tr('pinRemoved')); } else { v.pins.push({ axes, x, y, side }); ctx.announce(ctx.tr('pinned', { x: ctx.num(x), y: ctx.num(y) })); }
    return v.draw();
  };
  v.clearPins = () => { if (v.pins.length) { v.pins = []; ctx.announce(ctx.tr('pinRemoved')); return v.draw(); } return undefined; };

  /** PNG sem blob: o Plotly gera o SVG (data URL), desenhado num canvas (a CSP só permite img-src 'self' data:). */
  v.exportPng = async () => {
    const P = await ctx.getPlotly();
    if (!v.rendered) await v.draw();
    const w = Math.max(320, v.div.clientWidth); const h = Math.max(240, v.div.clientHeight);
    const svgUrl = await P.toImage(v.div, { format: 'svg', width: w, height: h });
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('SVG')); img.src = svgUrl; });
    const scale = 2;
    const canvas = el('canvas'); canvas.width = w * scale; canvas.height = h * scale;
    const c2 = canvas.getContext('2d');
    c2.fillStyle = ctx.theme().paper; c2.fillRect(0, 0, canvas.width, canvas.height);
    c2.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/png');
    ctx.onExport && ctx.onExport({ id, bytes: url.length, prefix: url.slice(0, 22) });
    const a = el('a', '', { href: url, download: `figure-${id}.png` });
    document.body.appendChild(a); a.click(); a.remove();
    return url;
  };

  /** SVG vetorial da figura (Plotly toImage format svg), baixado como figure-n.svg. Devolve o data URL. */
  v.exportSvg = async () => {
    const P = await ctx.getPlotly();
    if (!v.rendered) await v.draw();
    const w = Math.max(320, v.div.clientWidth); const h = Math.max(240, v.div.clientHeight);
    const raw = await P.toImage(v.div, { format: 'svg', width: w, height: h });
    // O Plotly exporta com fundo transparente; as cores do texto seguem o tema, então o fundo do tema (como no PNG) entra como primeiro filho.
    const comma = raw.indexOf(',');
    const head = raw.slice(0, comma + 1);
    let svg = /;base64/.test(head) ? atob(raw.slice(comma + 1)) : decodeURIComponent(raw.slice(comma + 1));
    svg = svg.replace(/^(<svg\b[^>]*>)/, `$1<rect width="100%" height="100%" fill="${ctx.theme().paper}"/>`);
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    ctx.onExport && ctx.onExport({ id, bytes: url.length, prefix: url.slice(0, 26), format: 'svg' });
    const a = el('a', '', { href: url, download: `figura-${id}.svg` });
    document.body.appendChild(a); a.click(); a.remove();
    return url;
  };

  v.dispose = () => { v.disposed = true; };
  return v;
}

// ---- barra de ferramentas ----------------------------------------------------------------------
const BUTTONS = {
  grid: { icon: 'f-grid', key: 'grid', tip: 'gridTip', id: 'grid', toggle: true },
  tip: { icon: 'f-tip', key: 'tipMode', tip: 'tipModeTip', id: 'tipmode', toggle: true },
  clear: { icon: 'f-tip-clear', key: 'clearTips', tip: 'clearTipsTip', id: 'clear-tips' },
  png: { icon: 'f-png', key: 'exportPng', tip: 'exportPngTip', id: 'export' },
  expand: { icon: 'f-expand', key: 'expand', tip: 'expandTip', id: 'expand' },
  window: { icon: 'f-window', key: 'newWindow', tip: 'newWindowTip', id: 'window' },
  close: { icon: 'f-close', key: 'closeExpanded', tip: 'closeExpandedTip', id: 'close' },
};

/**
 * Barra de botões-ícone. `names` na ordem; `actions[nome]` é o clique; `prefix` forma os ids (`fig-grid`...);
 * `titles` usa o atributo title em vez de data-tip (a janela da figura não tem o tooltip do Studio).
 */
export function createToolbar(ctx, { names, actions, prefix = 'fig-', titles = false, label = 'figsTitle' }) {
  ensureFigureSprite();
  const root = el('div', 's-fig-tools', { role: 'toolbar' });
  const btns = {}; const lbls = {};
  for (const n of names) {
    const d = BUTTONS[n];
    const b = el('button', 's-fig-btn', { type: 'button', id: `${prefix}${d.id}` });
    if (d.toggle) b.setAttribute('aria-pressed', 'false');
    const l = el('span', 'sr-only');
    b.append(figureIcon(d.icon), l);
    b.addEventListener('click', () => actions[n]());
    root.appendChild(b); btns[n] = b; lbls[n] = l;
  }
  const retext = () => {
    root.setAttribute('aria-label', ctx.tr(label));
    for (const n of names) {
      const d = BUTTONS[n]; const t = ctx.tr(d.tip);
      lbls[n].textContent = ctx.tr(d.key);
      if (titles) btns[n].title = t; else btns[n].dataset.tip = t;
    }
  };
  /** `state`: {has: há figura, grid, tip, pins}. */
  const refresh = (state) => {
    for (const n of names) if (n !== 'close') btns[n].disabled = !state.has;
    if (btns.grid) btns.grid.setAttribute('aria-pressed', String(!!state.grid));
    if (btns.tip) btns.tip.setAttribute('aria-pressed', String(!!state.tip));
  };
  return { root, buttons: btns, retext, refresh };
}
