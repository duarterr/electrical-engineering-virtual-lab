// Tamanhos das divisórias do layout de computador do Script Studio, sem DOM (testado em Node:
// tests/script-studio-layout.test.mjs). layout.js liga isto ao DOM. Todo tamanho é guardado em porcentagem do contêiner (a
// janela pode mudar entre sessões) e limitado por um mínimo em pixels, para que nenhum painel desapareça.

/** Divisórias: `axis` (x = vertical, arrasta na horizontal), `def` (% padrão), `minPx` do painel controlado e `sign`
 *  (+1: arrastar para a direita/baixo aumenta o painel; -1: diminui). `reservedPx` é o que os outros painéis exigem no mínimo. */
export const SPLITS = Object.freeze({
  folder: Object.freeze({ axis: 'x', def: 17, minPx: 160, sign: 1, cssVar: '--s-w-folder' }),
  right: Object.freeze({ axis: 'x', def: 30, minPx: 220, sign: -1, cssVar: '--s-w-right' }),
  console: Object.freeze({ axis: 'y', def: 36, minPx: 96, sign: -1, cssVar: '--s-h-console' }),
  ws: Object.freeze({ axis: 'y', def: 52, minPx: 130, sign: -1, cssVar: '--s-h-figs' }),
});
export const STEP_PX = 16;
export const BIG_STEP_PX = 64;
export const STORAGE_KEY = 'eevl-studio-layout';

/** Limites em px do painel controlado: nunca abaixo de `minPx`, nunca acima do que sobra depois dos outros painéis. */
export function boundsPx(minPx, totalPx, reservedPx = 0) {
  const max = Math.max(minPx, totalPx - reservedPx);
  return { min: minPx, max };
}
export const clampPx = (px, b) => Math.min(b.max, Math.max(b.min, Number.isFinite(px) ? px : b.min));
export const pxToPct = (px, totalPx) => (totalPx > 0 ? Math.round((px / totalPx) * 1000) / 10 : 0);
export const pctToPx = (pct, totalPx) => (pct / 100) * totalPx;

/** Novo tamanho (px) para uma tecla de uma divisória, ou null se a tecla não é dela. Setas movem a divisória (a direção do
 *  painel depende de `sign`); Home e End levam o painel ao tamanho mínimo e máximo. Shift = passo grande. */
export function keyTarget(key, curPx, bounds, { axis, sign }, big = false) {
  const step = big ? BIG_STEP_PX : STEP_PX;
  if (key === 'Home') return bounds.min;
  if (key === 'End') return bounds.max;
  const dir = axis === 'x' ? { ArrowRight: 1, ArrowLeft: -1 }[key] : { ArrowDown: 1, ArrowUp: -1 }[key];
  if (!dir) return null;
  return clampPx(curPx + sign * dir * step, bounds);
}

/** Layout guardado → { sizes: {folder, right, console, ws} (%), collapsed }. Qualquer valor inválido volta ao padrão. */
export function parseLayout(raw) {
  const out = { sizes: {}, collapsed: false };
  for (const k of Object.keys(SPLITS)) out.sizes[k] = SPLITS[k].def;
  let o = null;
  try { o = JSON.parse(raw); } catch { return out; }
  if (!o || typeof o !== 'object') return out;
  for (const k of Object.keys(SPLITS)) {
    const v = o.sizes && o.sizes[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 3 && v <= 90) out.sizes[k] = v;
  }
  out.collapsed = o.collapsed === true;
  return out;
}
export const serializeLayout = (state) => JSON.stringify({ sizes: state.sizes, collapsed: !!state.collapsed });

/** Tamanhos de fonte: nome → px. `medium` é o padrão (o tamanho original da página). */
export const FONT_SIZES = Object.freeze({ small: 12, medium: 13, large: 16, xlarge: 20 });
export const FONT_KEY = 'eevl-studio-font';
export const parseFont = (raw) => (Object.hasOwn(FONT_SIZES, raw) ? raw : 'medium');
