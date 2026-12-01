// Validation shared by the presenter transport. All received content is data.
import { validMirror } from './presenter-mirror-core.js?v=1.1.57';
import { COLORS, TOOLS, TEXT_SIZES } from './presenter-annotations-core.js?v=1.1.57';
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const integer = x => Number.isSafeInteger(x) && x >= 0;
const exact = (o, keys) => object(o) && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));
const text = (x, max) => typeof x === 'string' && x.length <= max;
const point = p => exact(p, ['x', 'y']) && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
const colors = new Set(COLORS);
const tools = new Set(TOOLS);
export function validItems(items) {
  return Array.isArray(items) && items.length <= 5000 && items.reduce((n, item) => n + (Array.isArray(item?.points) ? item.points.length : 0), 0) <= 100000 && items.every(item => {
    if (!object(item) || !colors.has(item.color) || !Array.isArray(item.points) || item.points.length > 10000 || !item.points.every(point)) return false;
    if (item.type === 'text') return exact(item, ['type', 'color', 'points', 'text', ...(item.size !== undefined ? ['size'] : [])]) && (item.size === undefined || TEXT_SIZES.includes(item.size)) && item.points.length === 1 && text(item.text, 2000) && !!item.text.trim();
    if (!exact(item, ['type', 'color', 'points'])) return false;
    if (item.type === 'pen' || item.type === 'highlight') return item.points.length > 0;
    return ['line', 'arrow', 'box', 'circle'].includes(item.type) && item.points.length === 2;
  });
}
export function validOptions(o) {
  return exact(o, ['layout', 'showConsole', 'fontSize']) && ['mirror', 'split', 'editor', 'figure'].includes(o.layout) && typeof o.showConsole === 'boolean' && [18, 22, 26].includes(o.fontSize);
}
export function validAction(a) {
  if (!object(a)) return false;
  if (a.type === 'annotations') return exact(a, ['type', 'context', 'items']) && text(a.context, 512) && validItems(a.items);
  if (a.type === 'annotation-undo') return exact(a, ['type', 'context']) && text(a.context, 512);
  if (a.type === 'pointer') return exact(a, ['type', 'context', 'point']) && text(a.context, 512) && (a.point === null || point(a.point));
  if (a.type === 'tool') return exact(a, ['type', 'tool']) && tools.has(a.tool);
  if (a.type === 'color') return exact(a, ['type', 'tool', 'color']) && tools.has(a.tool) && colors.has(a.color);
  if (a.type === 'text-size') return exact(a, ['type', 'size']) && TEXT_SIZES.includes(a.size);
  return a.type === 'options' && exact(a, ['type', 'options']) && validOptions(a.options);
}
// Cloneable plain data only, with a bound on nesting. NaN and infinities can occur in figure data.
function data(value, seen = new Set(), depth = 0) {
  if (value === null || ['string', 'boolean', 'number'].includes(typeof value)) return true;
  if (depth > 160 || !object(value) && !Array.isArray(value) || seen.has(value)) return false;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return false;
  seen.add(value);
  const ok = Object.values(value).every(v => data(v, seen, depth + 1));
  seen.delete(value);
  return ok;
}
export function validState(s) {
  if (!object(s) || !data(s)) return false;
  if (s.options?.layout === 'mirror' && !validMirror(s.mirror)) return false;
  if (s.pointer !== undefined && s.pointer !== null && !point(s.pointer)) return false;
  if (s.toolPrefs !== undefined && (!exact(s.toolPrefs, ['tool', 'ink', 'marker', 'colors', 'textSize']) || !tools.has(s.toolPrefs.tool) || !colors.has(s.toolPrefs.ink) || !colors.has(s.toolPrefs.marker) || !TEXT_SIZES.includes(s.toolPrefs.textSize) || !exact(s.toolPrefs.colors, TOOLS) || !Object.values(s.toolPrefs.colors).every(c => colors.has(c)))) return false;
  const d = s.document, c = s.console, f = s.figure;
  if (!object(d) || !text(d.id, 512) || !text(d.name, 1024) || !text(d.text, 1000000) || !integer(d.revision) || !Array.isArray(d.selections) || d.selections.length > 1000 || !d.selections.every(p => object(p) && integer(p.anchor) && integer(p.head) && p.anchor <= d.text.length && p.head <= d.text.length) || !object(d.scroll) || !integer(d.scroll.anchor) || d.scroll.anchor > d.text.length || !Number.isFinite(d.scroll.offset) || !Number.isFinite(d.scroll.left)) return false;
  if (!object(c) || !text(c.text, 2 * 1024 * 1024) || !integer(c.revision)) return false;
  if (f !== null && (!object(f) || !integer(f.id) || !integer(f.revision) || !object(f.spec) || !Array.isArray(f.spec.axes) || !f.spec.axes.every(a => object(a) && Array.isArray(a.traces)) || ![null, 'on', 'off'].includes(f.gridOverride) || ![null, 'on', 'off'].includes(f.legendOverride))) return false;
  return ['pt-BR', 'en', 'es'].includes(s.lang) && ['light', 'dark'].includes(s.theme) && validOptions(s.options) && object(s.annotations) && Object.keys(s.annotations).length <= 32 && Object.entries(s.annotations).every(([k, v]) => text(k, 512) && validItems(v)) && text(s.annotationContext, 512);
}
