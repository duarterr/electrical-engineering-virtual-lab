// Script Studio · painel Figuras: especificação de figura (runtime, figures.js) -> dados e layout do Plotly. Sem DOM (testável em Node).
// Só traços SVG (scatter e bar): nada de WebGL. Contrato da especificação: docs/SCRIPT-EXECUTION.md ("Figuras").

/** Ordem padrão de cores (documentada em docs/SCRIPT-EXECUTION.md): azul, laranja, verde, vermelho do site, mais roxo, ocre e ciano. */
export const PALETTES = Object.freeze({
  light: Object.freeze(['#1264a2', '#e8710a', '#25765c', '#b3261e', '#7b4fa3', '#8a5a00', '#2a8a9b']),
  dark: Object.freeze(['#78beee', '#f0a050', '#82d5b1', '#ff9a92', '#c4a2e8', '#f0c060', '#7fd0dc']),
});

const DASH = { '-': 'solid', '--': 'dash', ':': 'dot', '-.': 'dashdot' };
const SYMBOL = { o: 'circle', '+': 'cross-thin', '*': 'asterisk', '.': 'circle', x: 'x-thin', s: 'square', d: 'diamond', '^': 'triangle-up', v: 'triangle-down', '>': 'triangle-right', '<': 'triangle-left', p: 'star', h: 'hexagram' };
const OPEN_ONLY = new Set(['+', '*', 'x']); // símbolos sem versão preenchida visível
const LEGEND_POS = {
  best: { x: 1, y: 1, xanchor: 'right', yanchor: 'top' }, north: { x: 0.5, y: 1, xanchor: 'center', yanchor: 'top' },
  south: { x: 0.5, y: 0, xanchor: 'center', yanchor: 'bottom' }, east: { x: 1, y: 0.5, xanchor: 'right', yanchor: 'middle' },
  west: { x: 0, y: 0.5, xanchor: 'left', yanchor: 'middle' }, northeast: { x: 1, y: 1, xanchor: 'right', yanchor: 'top' },
  northwest: { x: 0, y: 1, xanchor: 'left', yanchor: 'top' }, southeast: { x: 1, y: 0, xanchor: 'right', yanchor: 'bottom' },
  southwest: { x: 0, y: 0, xanchor: 'left', yanchor: 'bottom' },
};

/** Cores do tema (valores computados das variáveis do site). */
export const DEFAULT_THEME = Object.freeze({ dark: false, ink: '#172f43', paper: '#ffffff', line: '#dce4e7', muted: '#5b6d79', blue: '#1264a2' });

const finite = (v) => (Number.isFinite(v) ? v : null);
const clean = (a) => a.map(finite);
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

/** Cor de uma série: explícita (preto/branco acompanham o tema escuro) ou a da ordem padrão. */
export function traceColor(t, theme = DEFAULT_THEME) {
  if (typeof t.color === 'string') {
    if (theme.dark && t.color === '#000000') return theme.ink;
    if (theme.dark && t.color === '#ffffff') return theme.paper;
    return t.color;
  }
  const pal = PALETTES[theme.dark ? 'dark' : 'light'];
  return pal[(t.colorIndex ?? 0) % pal.length];
}

const hoverFmt = (ax) => `${ax.xscale === 'log' ? '%{x:.4g}' : '%{x:.6g}'}`;

function toTraces(ax, i, theme, legendOn, tr) {
  const out = [];
  const xa = i === 0 ? 'x' : `x${i + 1}`; const ya = i === 0 ? 'y' : `y${i + 1}`;
  ax.traces.forEach((t, k) => {
    const color = traceColor(t, theme);
    const name = t.name || `data${k + 1}`;
    const base = { xaxis: xa, yaxis: ya, name, showlegend: legendOn, legendgroup: `${i}-${k}`, meta: { axes: i, trace: k }, hovertemplate: `${tr.x}: ${hoverFmt(ax)}<br>${tr.y}: %{y:.6g}<extra>${name}</extra>` };
    const x = clean(t.x); const y = clean(t.y);
    const face = t.markerFace && t.markerFace !== 'none' ? (t.markerFace === 'auto' ? color : t.markerFace) : null;
    const edge = t.markerEdge && t.markerEdge !== 'none' ? (t.markerEdge === 'auto' ? color : t.markerEdge) : color;
    const hasMarker = t.marker !== 'none';
    const filled = face !== null || (t.kind === 'stem' && t.filled) || (t.kind === 'scatter' && t.filled);
    const marker = hasMarker ? {
      symbol: (SYMBOL[t.marker] || 'circle') + (filled || OPEN_ONLY.has(t.marker) ? '' : '-open'),
      size: t.marker === '.' ? Math.max(3, t.markerSize * 0.6) : t.sizes || t.markerSize,
      color: filled ? (face || color) : edge,
      line: { color: edge, width: 1.2 },
    } : undefined;
    const line = { color, width: t.lineWidth * 1.5, dash: DASH[t.lineStyle] || 'solid' };
    if (t.kind === 'bar') {
      out.push({ ...base, type: 'bar', x, y, marker: { color }, width: t.barWidth ?? undefined });
    } else if (t.kind === 'stem') {
      const sx = []; const sy = [];
      x.forEach((v, j) => { sx.push(v, v, null); sy.push(t.baseline, y[j], null); });
      out.push({ ...base, type: 'scatter', mode: 'lines', x: sx, y: sy, line, hoverinfo: 'skip', hovertemplate: undefined, showlegend: false, meta: base.meta });
      out.push({ ...base, type: 'scatter', mode: 'markers', x, y, marker, legendgroup: base.legendgroup });
    } else if (t.kind === 'scatter') {
      out.push({ ...base, type: 'scatter', mode: 'markers', x, y, marker: marker || { color, size: 6 } });
    } else {
      const lines = t.lineStyle !== 'none';
      out.push({
        ...base, type: 'scatter', mode: lines && hasMarker ? 'lines+markers' : hasMarker ? 'markers' : 'lines', x, y, line: lines ? line : undefined, marker,
        connectgaps: false, ...(t.kind === 'stairs' ? { line: { ...line, shape: 'hv' } } : {}),
        ...(t.kind === 'area' ? { fill: 'tozeroy', fillcolor: rgba(color, 0.3) } : {}),
      });
    }
  });
  return out;
}

/** Limites dos dados finitos de um eixo (para axis('tight')). */
function dataRange(ax, key) {
  let lo = Infinity; let hi = -Infinity;
  for (const t of ax.traces) for (const v of t[key]) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return lo <= hi ? [lo, hi] : null;
}
const rangeFor = (r, scale) => (r && Number.isFinite(r[0]) && Number.isFinite(r[1]) ? (scale === 'log' ? [Math.log10(r[0]), Math.log10(r[1])] : r) : undefined);

/**
 * Estado efetivo da grade de uma figura (para o botão Grade): `override` 'on'/'off' vence; sem ele vale a especificação do script
 * (verdadeiro se algum eixo tem grade em x ou y). Só visualização: não altera o runtime.
 */
export function gridState(spec, override = null) {
  if (override === 'on') return true;
  if (override === 'off') return false;
  return spec.axes.some((a) => a.grid.x || a.grid.y);
}

/**
 * Dados e layout do Plotly para a especificação `spec`. `pins` são datatips fixos [{axes, x, y}] (valores dos dados); `gridOverride` ('on'|'off'|null) liga/desliga a grade de todos os eixos só na visualização;
 * `tr` traz os textos {x, y}; `rev` mantém o zoom do usuário entre redesenhos (uirevision).
 */
export function buildPlot(spec, { theme = DEFAULT_THEME, tr = { x: 'x', y: 'y' }, pins = [], rev = '', fmt = (v) => String(Number(v.toPrecision(6))), gridOverride = null } = {}) {
  const data = []; const layout = {
    paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: theme.paper, font: { color: theme.ink, size: 12 },
    margin: { l: 56, r: 18, t: spec.sgtitle ? 56 : 30, b: 44 }, hovermode: 'closest', dragmode: 'zoom', uirevision: `${spec.id}:${rev}`,
    showlegend: false, annotations: [], barmode: 'group',
  };
  const axes = spec.axes;
  const anyLegend = axes.find((a) => a.legend.show && a.traces.length);
  axes.forEach((ax, i) => {
    const c = ax.cell; const n = i === 0 ? '' : String(i + 1);
    const padX = c.n > 1 ? 0.08 : 0; const padY = c.m > 1 ? 0.12 : 0;
    const x0 = c.c0 / c.n + (c.c0 > 0 ? padX / 2 : 0); const x1 = (c.c1 + 1) / c.n - (c.c1 < c.n - 1 ? padX / 2 : 0);
    const y1 = 1 - c.r0 / c.m - (c.r0 > 0 ? padY / 2 : 0); const y0 = 1 - (c.r1 + 1) / c.m + (c.r1 < c.m - 1 ? padY / 2 : 0);
    const common = (label, scale, grid, range, minor) => ({
      title: { text: label, standoff: 6 }, type: scale, showgrid: grid, gridcolor: theme.line, zeroline: false, linecolor: theme.muted, mirror: true, ticks: 'outside', tickcolor: theme.muted, automargin: true,
      ...(range ? { range, autorange: false } : { autorange: true }), ...(grid && minor ? { minor: { showgrid: true, gridcolor: theme.line, griddash: 'dot' } } : {}),
    });
    const tight = ax.tight;
    const gx = gridOverride ? gridOverride === 'on' : ax.grid.x; const gy = gridOverride ? gridOverride === 'on' : ax.grid.y;
    layout[`xaxis${n}`] = { ...common(ax.xlabel, ax.xscale, gx, rangeFor(ax.xlim || (tight ? dataRange(ax, 'x') : null), ax.xscale), ax.grid.minor), domain: [x0, x1], anchor: `y${n}` };
    layout[`yaxis${n}`] = { ...common(ax.ylabel, ax.yscale, gy, rangeFor(ax.ylim || (tight ? dataRange(ax, 'y') : null), ax.yscale), ax.grid.minor), domain: [y0, y1], anchor: `x${n}` };
    if (ax.equal) { layout[`yaxis${n}`].scaleanchor = `x${n}`; layout[`yaxis${n}`].scaleratio = 1; }
    if (ax.traces.some((t) => t.kind === 'bar')) layout.barmode = ax.barmode;
    if (ax.title) layout.annotations.push({ text: ax.title, xref: 'paper', yref: 'paper', x: (x0 + x1) / 2, y: y1, xanchor: 'center', yanchor: 'bottom', showarrow: false, font: { size: 14 }, name: 'title' });
    for (const t of ax.texts) layout.annotations.push({ text: t.text, x: ax.xscale === 'log' ? Math.log10(t.x) : t.x, y: ax.yscale === 'log' ? Math.log10(t.y) : t.y, xref: `x${n}`, yref: `y${n}`, showarrow: false, name: 'text' });
    data.push(...toTraces(ax, i, theme, !!(ax.legend.show && ax.traces.length), tr));
  });
  if (spec.sgtitle) layout.annotations.push({ text: spec.sgtitle, xref: 'paper', yref: 'paper', x: 0.5, y: 1, yshift: 38, xanchor: 'center', yanchor: 'bottom', showarrow: false, font: { size: 16 }, name: 'sgtitle' });
  if (anyLegend) {
    layout.showlegend = true;
    layout.legend = { ...(LEGEND_POS[anyLegend.legend.location] || LEGEND_POS.best), bgcolor: rgba(theme.dark ? '#162733' : '#ffffff', 0.8), bordercolor: theme.line, borderwidth: 1 };
  }
  pins.forEach((p, k) => {
    const ax = axes[p.axes]; if (!ax) return;
    const n = p.axes === 0 ? '' : String(p.axes + 1);
    layout.annotations.push({
      name: `pin:${k}`, x: ax.xscale === 'log' ? Math.log10(p.x) : p.x, y: ax.yscale === 'log' ? Math.log10(p.y) : p.y, xref: `x${n}`, yref: `y${n}`,
      text: `${tr.x} = ${fmt(p.x)}<br>${tr.y} = ${fmt(p.y)}`, showarrow: true, arrowhead: 2, arrowcolor: theme.blue, ax: 36, ay: -36,
      bgcolor: theme.paper, bordercolor: theme.blue, borderwidth: 1, borderpad: 3, font: { color: theme.ink, size: 11 }, captureevents: true, align: 'left',
    });
  });
  return JSON.parse(JSON.stringify({ data, layout })); // sem chaves undefined (o Plotly não as aceita em alguns atributos)
}
