// Analog adapter for the generic editor view: symbol renderer (spice-ts symbols for R/C/L/V/I/D/ground, tscircuit
// images for visual-only types), SPICE number parser/formatter and mode-dependent parameter visibility.
// Builds SVG nodes with createElementNS; element names/attributes are checked against the whitelist of
// schematic/render.js. tscircuit SVG files are only referenced as <image href> resources, never inlined.
import {getSymbol, groundSymbol} from '../../../vendor/spice-ts/schematic/symbols.js';
import {SYMBOL_TAGS, SYMBOL_ATTRS} from '../../schematic/render.js';
import {getDescriptor, symbolImagePath, parseSpiceNumber, formatSpiceNumber, TSCIRCUIT_UNIT_PX} from './analog.js';

const NS = 'http://www.w3.org/2000/svg';

/** Append whitelisted symbol elements (from getSymbol) to `g`. */
export function appendSymbolElements(g, elements, doc = document) {
  for (const e of elements) {
    if (!SYMBOL_TAGS.has(e.tag)) throw new TypeError('Unsupported SVG element: ' + e.tag);
    const n = doc.createElementNS(NS, e.tag);
    for (const [k, v] of Object.entries(e.attrs ?? {})) {
      if (!SYMBOL_ATTRS.has(k) || /url\s*\(/i.test(String(v))) throw new TypeError('Unsupported SVG attribute: ' + k);
      n.setAttribute(k, String(v));
    }
    if (e.text) n.textContent = String(e.text);
    g.appendChild(n);
  }
  return g;
}
function symbolFor(d, component) {
  if (d.netlist?.kind === 'ground') return groundSymbol();
  const s = d.symbol;
  return getSymbol(s.type, '', s.horizontal, 0, 0, false);
}
/** Short value text shown under the id (formatted with the SPICE formatter). */
export function valueText(component) {
  const p = component.params;
  const f = (v) => { try { return formatSpiceNumber(v); } catch { return String(v); } };
  switch (component.type) {
    case 'resistor': return f(p.value) + 'Ω';
    case 'capacitor': return f(p.value) + 'F';
    case 'inductor': return f(p.value) + 'H';
    case 'vsource': return p.mode === 'dc' ? f(p.dc) + 'V' : p.mode.toUpperCase();
    case 'isource': return p.mode === 'dc' ? f(p.dc) + 'A' : p.mode.toUpperCase();
    default: return '';
  }
}
/** symbolRenderer(component) -> {node, bbox:{x,y,w,h} (local), valueText}. `node` is fresh and in local coordinates. */
export function analogSymbolRenderer(component, {document: doc = document} = {}) {
  const d = getDescriptor(component.type);
  if (!d) throw new RangeError('Unknown analog type: ' + component.type);
  const g = doc.createElementNS(NS, 'g');
  if (d.symbol.renderer === 'image') {
    // Visual-only: pins come from the tscircuit JSON (verified (x,-y) convention, see docs/SCHEMATIC.md); the image is
    // centred on the component origin and sized to cover its pins (placement of the artwork is approximate).
    const xs = d.ports.map((p) => Math.abs(p.offset.x)), ys = d.ports.map((p) => Math.abs(p.offset.y));
    const w = Math.max(60, 2 * Math.max(...xs) + 20), h = Math.max(40, 2 * Math.max(...ys) + 20);
    const img = doc.createElementNS(NS, 'image');
    const rel = symbolImagePath(d);
    img.setAttribute('href', new URL('../../../../' + rel, import.meta.url).href);
    img.setAttribute('x', String(-w / 2)); img.setAttribute('y', String(-h / 2));
    img.setAttribute('width', String(w)); img.setAttribute('height', String(h));
    img.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    img.setAttribute('class', 'eev-visual-image');
    g.appendChild(img);
    const r = doc.createElementNS(NS, 'rect');
    for (const [k, v] of Object.entries({x: -w / 2, y: -h / 2, width: w, height: h, fill: 'none', 'stroke-dasharray': '3 3', 'stroke-width': 0.8, opacity: 0.5})) r.setAttribute(k, String(v));
    g.appendChild(r);
    return {node: g, bbox: {x: -w / 2, y: -h / 2, w, h}, valueText: ''};
  }
  if (d.netlist?.kind === 'label') {
    // flag: pin at (0,0), 10 px lead, pentagon pointing right with the label text; width follows the name length.
    const name = String(component.params.name ?? ''), w = 10 + Math.max(30, Math.ceil((7 * name.length + 14) / 10) * 10), h = 16;
    appendSymbolElements(g, [
      {tag: 'line', attrs: {x1: 0, y1: 0, x2: 10, y2: 0}},
      {tag: 'polyline', attrs: {points: `10,0 18,${-h / 2} ${w},${-h / 2} ${w},${h / 2} 18,${h / 2} 10,0`, fill: 'none'}},
      {tag: 'text', attrs: {x: 22, y: 0, 'font-size': 10, 'dominant-baseline': 'middle'}, text: name}
    ], doc);
    return {node: g, bbox: {x: 0, y: -h / 2, w, h}, valueText: ''};
  }
  const s = symbolFor(d, component);
  // Terminals longer than the spice-ts natural ones: the body is shifted inside the symbol and the extra lead lines are
  // drawn here (descriptor.symbol.shift / extend), so the pins sit on the editor grid with a visible lead.
  const sh = d.symbol.shift ?? {x: 0, y: 0};
  const body = (sh.x || sh.y) ? doc.createElementNS(NS, 'g') : g;
  if (body !== g) { body.setAttribute('transform', `translate(${sh.x} ${sh.y})`); g.appendChild(body); }
  appendSymbolElements(body, s.elements, doc);
  appendSymbolElements(g, (d.symbol.extend ?? []).map(([x1, y1, x2, y2]) => ({tag: 'line', attrs: {x1, y1, x2, y2}})), doc);
  return {node: g, bbox: {x: 0, y: 0, w: d.symbol.width, h: d.symbol.height}, valueText: valueText(component)};
}
/** Parameters of other source modes are hidden (analog parameterSchema.modes). */
export function analogParamActive(component, name) {
  const spec = getDescriptor(component.type)?.parameterSchema?.[name];
  return !spec?.modes || spec.modes.includes(component.params.mode);
}
export const analogViewAdapter = Object.freeze({
  symbolRenderer: analogSymbolRenderer,
  numbers: Object.freeze({parse: parseSpiceNumber, format: formatSpiceNumber}),
  paramActive: analogParamActive,
  unitPx: TSCIRCUIT_UNIT_PX
});
