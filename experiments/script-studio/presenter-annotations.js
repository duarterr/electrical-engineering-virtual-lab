import { createSizePicker } from './size-picker.js';
import { COLORS, TOOLS, toolPreferences, TEXT_SIZES, createAnnotationState, normalizeDocument } from './presenter-annotations-core.js?v=1.1.57';

const NS = 'http://www.w3.org/2000/svg';
const LABELS = {
  'pt-BR': {pointer:'Ponteiro', pen:'Caneta', highlight:'Marca-texto', line:'Linha', arrow:'Seta', box:'Caixa', text:'Texto', undo:'Desfazer', clear:'Limpar anotações', ink:'Cor do traço', marker:'Cor do marca-texto', colors:['Amarelo','Verde','Azul-claro','Rosa','Vermelho'], surface:'Área de anotações', input:'Texto da anotação'},
  en: {pointer:'Pointer', pen:'Pen', highlight:'Highlight', line:'Line', arrow:'Arrow', box:'Box', text:'Text', undo:'Undo', clear:'Clear annotations', ink:'Stroke color', marker:'Highlight color', colors:['Yellow','Green','Light blue','Pink','Red'], surface:'Annotation area', input:'Annotation text', limit:'Annotation limit reached or invalid document. The change was not applied.'},
  es: {pointer:'Puntero', pen:'Pluma', highlight:'Resaltador', line:'Línea', arrow:'Flecha', box:'Cuadro', text:'Texto', undo:'Deshacer', clear:'Borrar anotaciones', ink:'Color del trazo', marker:'Color del resaltador', colors:['Amarillo','Verde','Azul claro','Rosa','Rojo'], surface:'Área de anotaciones', input:'Texto de la anotación'}
};
LABELS['pt-BR'].limit = 'Limite de anotações atingido ou documento inválido. A alteração não foi aplicada.';
LABELS.es.limit = 'Límite de anotaciones alcanzado o documento inválido. No se aplicó el cambio.';
LABELS['pt-BR'].eraser = 'Borracha'; LABELS.en.eraser = 'Eraser'; LABELS.es.eraser = 'Borrador';
LABELS['pt-BR'].circle = 'Círculo'; LABELS.en.circle = 'Circle'; LABELS.es.circle = 'Círculo';
LABELS['pt-BR'].size = 'Tamanho do texto'; LABELS.en.size = 'Text size'; LABELS.es.size = 'Tamaño del texto';
LABELS['pt-BR'].sizes = ['Normal','Grande','Muito grande']; LABELS.en.sizes = ['Normal','Large','Extra large']; LABELS.es.sizes = ['Normal','Grande','Muy grande'];
LABELS['pt-BR'].colors.push('Preto','Branco'); LABELS.en.colors.push('Black','White'); LABELS.es.colors.push('Negro','Blanco');
LABELS['pt-BR'].palette = 'Cores'; LABELS.en.palette = 'Colors'; LABELS.es.palette = 'Colores';
export const ANNOTATION_LABELS = LABELS;
const svgElement = name => document.createElementNS(NS, name);
const clamp = n => Math.max(0, Math.min(1, n));
let paletteId = 0;
const ICONS = {
  pointer: 'M6 3l13 10-6 1-3 7-4-18Z',
  pen: 'M4 20l1-5L16 4a2.1 2.1 0 0 1 3 3L8 18l-4 2Zm10-14 4 4',
  highlight: 'M7 3v7l3 6h4l3-6V3M7 10h10M10 16v4l4-2v-2',
  line: 'M4 20 20 4', arrow: 'M4 20 20 4M12 4h8v8',
  box: 'M6 5h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z',
  circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  text: 'M5 4h14M12 4v16',
  eraser: 'M4 12 14 2a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L12 20a5.7 5.7 0 0 1-8-8Zm1-1 8 8M16 3l5 5',
  undo: 'M8 7H4V3M4 7c4-5 14-3 15 3 1 6-6 10-11 7',
  clear: 'M4 7h16M9 3h6M6 7l1 14h10l1-14M10 10v7M14 10v7',
  down: 'm6 9 6 6 6-6',
  size: 'M3 19 8 5l5 14M5 14h6M19 4v16m-3-13 3-3 3 3m-6 10 3 3 3-3',
};
function icon(name) {
  const svg = svgElement('svg'); svg.classList.add('presenter-tool-icon');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  const path = svgElement('path'); path.setAttribute('d', ICONS[name]); svg.append(path); return svg;
}

// The document belongs to the host viewport, not to underlying code or data.
// The caller changes context only for a different overlay session, not content edits.
export function createAnnotations({host, toolbar, lang = 'pt-BR', onChange = () => {}, onAction = () => {}, onUndo, onPointer = () => {}}) {
  if (!host || !toolbar) throw new TypeError('host and toolbar are required');
  const state = createAnnotationState();
  let language = LABELS[lang] ? lang : 'pt-BR';
  let tool = 'pointer', ink = COLORS[4], marker = COLORS[0], gesture = null, input = null, context = null;
  let colorByTool = toolPreferences().colors, textSize = 24;
  let pendingTool = null;
  const previousPosition = host.style.position;
  const positionedHost = getComputedStyle(host).position === 'static';
  if (positionedHost) host.style.position = 'relative';
  const surface = svgElement('svg');
  surface.classList.add('presenter-annotation-surface');
  surface.setAttribute('viewBox', '0 0 1600 900');
  surface.setAttribute('preserveAspectRatio', 'none');
  surface.setAttribute('tabindex', '0');
  surface.setAttribute('role', 'application');
  const drawings = svgElement('g'); surface.append(drawings);
  host.append(surface);
  toolbar.classList.add('presenter-annotation-toolbar');
  const controls = document.createElement('span');
  controls.className = 'presenter-annotation-controls';
  toolbar.append(controls);
  const status = document.createElement('span'); status.setAttribute('role', 'status'); status.className = 'presenter-annotation-status'; toolbar.append(status);
  let pointer = null;
  function paintPointer(p) {
    pointer = p;
    let dot = surface.querySelector('.presenter-pointer');
    if (!p) { dot?.remove(); return; }
    if (!dot) { dot = svgElement('circle'); dot.classList.add('presenter-pointer'); dot.setAttribute('r', '12'); dot.setAttribute('fill', '#ef444466'); dot.setAttribute('stroke', '#ef4444'); dot.setAttribute('stroke-width', '2'); dot.setAttribute('pointer-events', 'none'); surface.append(dot); }
    dot.setAttribute('fill', `${colorByTool.pointer}66`); dot.setAttribute('stroke', colorByTool.pointer);
    dot.setAttribute('cx', p.x * 1600); dot.setAttribute('cy', p.y * 900);
  }
  function announceLimit() { status.textContent = LABELS[language].limit; }
  const buttons = new Map();
  function button(key, action) {
    const el = document.createElement('button'); el.type = 'button'; el.dataset.annotationAction = key;
    el.append(icon(key)); el.addEventListener('click', action); controls.append(el); buttons.set(key, el); return el;
  }
  TOOLS.filter(name => name !== 'eraser').forEach(name => button(name, () => setTool(name)));
  const sizeButton = document.createElement('button'); sizeButton.type='button'; sizeButton.dataset.annotationAction='size'; controls.append(sizeButton);
  const sizePicker = createSizePicker({button:sizeButton,options:TEXT_SIZES.map((value,i)=>({value,label:()=>LABELS[language].sizes[i]})),value:textSize,label:()=>LABELS[language].size,preserveFocus:true,
    onChange(size){textSize=size;updateDraftSize();onAction({type:'text-size',size});}});
  const palettes = {};
  for (const kind of ['active']) {
    const group = document.createElement('span'); group.className = 'presenter-annotation-palette'; group.setAttribute('role', 'group');
    controls.append(group);
    const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'presenter-palette-toggle'; toggle.dataset.paletteToggle = kind;
    toggle.setAttribute('aria-haspopup', 'dialog'); toggle.setAttribute('aria-expanded', 'false'); const ball = document.createElement('span'); ball.className = 'presenter-color-ball'; ball.setAttribute('aria-hidden', 'true'); toggle.append(ball);
    const panel = document.createElement('div'); panel.className = 'presenter-palette-panel'; panel.id = `presenter-colors-${++paletteId}`; panel.hidden = true; panel.setAttribute('role', 'dialog');
    toggle.setAttribute('aria-controls', panel.id);
    const label = document.createElement('strong'); panel.append(label);
    const swatches = document.createElement('div'); swatches.className = 'presenter-palette-swatches'; panel.append(swatches);
    group.append(toggle, panel);
    toggle.addEventListener('click', () => {
      const show = panel.hidden; closePalettes();
      if (show) {
        panel.hidden = false; toggle.setAttribute('aria-expanded', 'true'); panel.style.left = '0px';
        const rect = panel.getBoundingClientRect();
        if (rect.right > innerWidth - 8) panel.style.left = `${innerWidth - 8 - rect.right}px`;
        palettes[kind].buttons.find(el => el.getAttribute('aria-pressed') === 'true')?.focus();
      }
    });
    palettes[kind] = {group, label, panel, toggle, buttons: COLORS.map((color, i) => {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'presenter-annotation-color'; el.style.backgroundColor = color;
      el.addEventListener('click', () => { colorByTool[tool] = color; ink = color; marker = colorByTool.highlight; updateControls(); closePalettes(); toggle.focus(); onAction({type:'color', tool, color}); });
      el.addEventListener('keydown', e => {
        const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']; if (!keys.includes(e.key)) return;
        e.preventDefault(); const n = e.key === 'Home' ? 0 : e.key === 'End' ? COLORS.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : COLORS.length - 1)) % COLORS.length;
        palettes[kind].buttons[n].focus();
      });
      swatches.append(el); return el;
    })};
  }
  const separator = document.createElement('span'); separator.className = 'presenter-tool-separator'; separator.setAttribute('aria-hidden', 'true'); controls.append(separator);
  button('eraser', () => setTool('eraser')); button('undo', undo); button('clear', clear);
  function closePalettes() { for (const p of Object.values(palettes)) { p.panel.hidden = true; p.toggle.setAttribute('aria-expanded', 'false'); } }
  const outside = e => { if (!controls.contains(e.target)) closePalettes(); };
  document.addEventListener('pointerdown', outside);
  function updateControls() {
    const t = LABELS[language]; surface.setAttribute('aria-label', t.surface); surface.dataset.tool = tool;
    const shortcuts = {pointer:'Esc', pen:'P', highlight:'H', line:'L', arrow:'A', box:'B', circle:'C', text:'T', eraser:'E', undo:'Ctrl+Z', clear:'Del'};
    for (const [name, el] of buttons) { el.title = name === 'size' ? `${t.size}: ${t.sizes[TEXT_SIZES.indexOf(textSize)]}` : `${t[name]} (${shortcuts[name]})`; el.setAttribute('aria-label', name === 'size' ? el.title : t[name]); if (TOOLS.includes(name)) el.setAttribute('aria-pressed', String(name === tool)); }
    sizePicker.setValue(textSize);
    const palette = palettes.active, color = tool === 'highlight' ? marker : ink;
    palette.toggle.disabled = tool === 'eraser';
    palette.group.setAttribute('aria-label', t.palette); palette.label.textContent = t.palette;
    palette.panel.setAttribute('aria-label', t.palette); palette.toggle.title = t.palette; palette.toggle.setAttribute('aria-label', t.palette);
    palette.toggle.style.setProperty('--annotation-selected-color', color);
    palette.buttons.forEach((el, i) => { el.setAttribute('aria-label', `${t.palette}: ${t.colors[i]}`); el.setAttribute('aria-pressed', String(COLORS[i] === color)); });
    if (input) input.setAttribute('aria-label', t.input); if (status.textContent) status.textContent = t.limit;
  }
  function renderItem(item) {
    const pts = item.points.map(p => ({x:p.x * 1600, y:p.y * 900}));
    const first = pts[0], last = pts[pts.length - 1];
    let el;
    if (item.type === 'pen' || item.type === 'highlight') {
      el = svgElement('polyline'); el.setAttribute('points', pts.map(p => `${p.x},${p.y}`).join(' '));
      el.setAttribute('stroke-width', item.type === 'highlight' ? '18' : '3');
      if (item.type === 'highlight') el.setAttribute('opacity', '.35');
    } else if (item.type === 'circle') {
      const radius = Math.min(Math.abs(last.x-first.x),Math.abs(last.y-first.y))/2;
      el = svgElement('circle'); el.setAttribute('cx',Math.min(first.x,last.x)+radius); el.setAttribute('cy',Math.min(first.y,last.y)+radius); el.setAttribute('r',radius); el.setAttribute('stroke-width','3');
    } else if (item.type === 'box') {
      el = svgElement('rect'); el.setAttribute('x', Math.min(first.x,last.x)); el.setAttribute('y', Math.min(first.y,last.y)); el.setAttribute('width', Math.abs(last.x-first.x)); el.setAttribute('height', Math.abs(last.y-first.y)); el.setAttribute('rx','12'); el.setAttribute('stroke-width','3');
    } else if (item.type === 'text') {
      return textElement(item).element;
    } else {
      el = svgElement('path');
      let d = `M ${first.x} ${first.y} L ${last.x} ${last.y}`;
      if (item.type === 'arrow') { const a = Math.atan2(last.y-first.y,last.x-first.x), size = 20; d += ` M ${last.x-size*Math.cos(a-.5)} ${last.y-size*Math.sin(a-.5)} L ${last.x} ${last.y} L ${last.x-size*Math.cos(a+.5)} ${last.y-size*Math.sin(a+.5)}`; }
      el.setAttribute('d', d); el.setAttribute('stroke-width','3');
    }
    el.setAttribute('fill','none'); el.setAttribute('stroke',item.color); el.setAttribute('stroke-linecap','round'); el.setAttribute('stroke-linejoin','round'); el.setAttribute('vector-effect','non-scaling-stroke'); return el;
  }
  function render() {
    const elements = state.get().flatMap((item, index) => {
      const element = renderItem(item); element.dataset.annotationIndex = String(index);
      if (tool !== 'eraser' || item.type === 'text') return [element];
      // A transparent stroke gives mouse and touch a generous hit area without
      // changing the drawing. Later objects remain above earlier objects.
      const hit = element.cloneNode(true); hit.classList.add('presenter-erase-hit');
      hit.setAttribute('stroke', 'transparent'); hit.setAttribute('stroke-width', item.type === 'highlight' ? '28' : '18');
      hit.setAttribute('pointer-events', 'stroke'); hit.setAttribute('aria-hidden', 'true');
      return [element, hit];
    });
    drawings.replaceChildren(...elements, ...(gesture ? [renderItem(gesture.item)] : [])); paintPointer(pointer);
  }
  function changed(action) { status.textContent = ''; render(); onChange(state.get()); onAction({type:action, context}); }
  function undo() { if (typeof onUndo === 'function') { onUndo(); return; } if (state.undo()) changed('undo'); }
  function clear() { if (state.clear()) changed('clear'); }
  function cancelGesture() { if (!gesture) return; const id = gesture.pointerId; gesture = null; if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id); render(); }
  function setTool(value) { if (!TOOLS.includes(value)) return; finishText(); closePalettes(); cancelGesture(); paintPointer(null); onPointer(null); tool = value; pendingTool = {tool, time:performance.now()}; ink = colorByTool[tool]; marker = colorByTool.highlight; updateControls(); render(); onAction({type:'tool', tool}); }
  function point(event) { const r = surface.getBoundingClientRect(); return {x:clamp((event.clientX-r.left)/(r.width || 1)), y:clamp((event.clientY-r.top)/(r.height || 1))}; }
  function finishText(returnPointer = false) {
    if (!input) return;
    const current = input; input = null; const value = current.textContent; const position = current.annotationPoint; current.parentNode.remove();
    if (value.trim()) { if (state.add({type:'text', color:current.annotationColor, size:current.annotationSize, points:[position], text:value.slice(0,2000)})) changed('add'); else announceLimit(); }
    if (returnPointer) { setTool('pointer'); surface.focus(); }
  }
  function discardText() { if (!input) return; const current = input; input = null; current.parentNode.remove(); }
  function textElement(item) {
    const p = item.points[0];
    const element = svgElement('foreignObject');
    element.setAttribute('x', p.x * 1600); element.setAttribute('y', p.y * 900);
    element.setAttribute('width', Math.max(1, (1-p.x) * 1600)); element.setAttribute('height', String((item.size || 24)*1.5));
    const label = document.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    label.className = 'presenter-annotation-label'; label.style.color = item.color; label.style.fontSize = `${item.size || 24}px`; label.style.lineHeight = '1.25'; label.textContent = item.text;
    element.append(label); return { element, label };
  }
  function updateDraftSize() { if (input) { input.annotationSize = textSize; input.style.fontSize = `${textSize}px`; input.parentNode.setAttribute('height', String(textSize*1.5)); } }
  function beginText(p) {
    finishText();
    const draft = textElement({ points:[p], color:ink, size:textSize, text:'' });
    input = draft.label; input.classList.add('presenter-annotation-text'); input.contentEditable = 'plaintext-only';
    input.spellcheck = false; input.setAttribute('role', 'textbox'); input.setAttribute('aria-multiline', 'false');
    input.annotationSize = textSize; input.annotationPoint = p; input.annotationColor = ink; input.setAttribute('aria-label', LABELS[language].input);
    input.addEventListener('input', () => { if (input && input.textContent.length > 2000) input.textContent = input.textContent.slice(0,2000); });
    input.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishText(true); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finishText(); surface.focus(); } });
    input.addEventListener('blur', () => finishText());
    surface.append(draft.element); input.focus();
  }
  function down(e) {
    if (e.target.closest('.presenter-annotation-text')) return;
    if (e.button !== 0 || gesture) return;
    e.preventDefault(); surface.focus();
    if (tool === 'pointer') return;
    if (tool === 'eraser') {
      const target = e.target.closest('[data-annotation-index]');
      if (target && drawings.contains(target) && state.remove(Number(target.dataset.annotationIndex))) changed('remove');
      return;
    }
    const p = point(e);
    if (tool === 'text') { beginText(p); return; }
    const item = {type:tool, color:tool === 'highlight' ? marker : ink, points: tool === 'pen' || tool === 'highlight' ? [p] : [p,p]};
    gesture = {pointerId:e.pointerId, item}; surface.setPointerCapture(e.pointerId); render();
  }
  function move(e) { if (!gesture && tool === 'pointer') { const p = point(e); paintPointer(p); onPointer(p); return; } if (!gesture || gesture.pointerId !== e.pointerId) return; const p = point(e), item = gesture.item; if (item.type === 'pen' || item.type === 'highlight') { if (item.points.length < 10000) item.points.push(p); else { cancelGesture(); announceLimit(); return; } } else item.points[1] = p; render(); }
  function up(e) { if (!gesture || gesture.pointerId !== e.pointerId) return; move(e); if (!gesture) return; const item = gesture.item; gesture = null; if (surface.hasPointerCapture(e.pointerId)) surface.releasePointerCapture(e.pointerId); if (state.add(item)) changed('add'); else { render(); announceLimit(); } }
  function keydown(e) {
    if (e.target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
    const key = e.key.toLowerCase();
    const openPalette = Object.values(palettes).find(p => !p.panel.hidden);
    if (key === 'escape' && openPalette) { e.preventDefault(); closePalettes(); openPalette.toggle.focus(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && key === 'z') { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const shortcuts = {p:'pen', h:'highlight', l:'line', a:'arrow', b:'box', c:'circle', t:'text', e:'eraser', escape:'pointer'};
    if (shortcuts[key]) { e.preventDefault(); setTool(shortcuts[key]); }
    else if (key === 'delete') { e.preventDefault(); clear(); }
  }
  surface.addEventListener('pointerdown', down); surface.addEventListener('pointermove', move); surface.addEventListener('pointerup', up); surface.addEventListener('pointercancel', e => { if (gesture?.pointerId === e.pointerId) cancelGesture(); }); surface.addEventListener('lostpointercapture', e => { if (gesture?.pointerId === e.pointerId) cancelGesture(); });
  surface.addEventListener('keydown', keydown); controls.addEventListener('keydown', keydown);
  surface.addEventListener('pointerleave', () => { if (tool === 'pointer') { paintPointer(null); onPointer(null); } });
  updateControls(); render();
  return {
    setContext(key) { if (key === context) return; cancelGesture(); discardText(); context = key; state.replace([]); render(); },
    setDocument(items) { const next = normalizeDocument(items); if (!Array.isArray(items) || next.length !== items.length) { announceLimit(); return; } cancelGesture(); if (JSON.stringify(next) !== JSON.stringify(state.get())) { discardText(); state.replace(next); } render(); },
    getDocument: () => state.get(),
    setPointer: paintPointer,
    setPreferences(prefs) {
      if (!prefs) return;
      const next = toolPreferences(prefs);
      // An older broadcast must not cancel a gesture begun immediately after
      // choosing a tool. Await its acknowledgement, with a bounded fallback.
      if (pendingTool && pendingTool.tool !== next.tool && performance.now()-pendingTool.time < 2000) return;
      pendingTool = null;
      if (tool !== next.tool) { cancelGesture(); tool = next.tool; paintPointer(null); }
      colorByTool = next.colors; ink = next.ink; marker = next.marker; textSize = next.textSize;
      updateDraftSize(); updateControls(); render();
    },
    setLanguage(value) { language = LABELS[value] ? value : 'pt-BR'; updateControls(); },
    setTool, getTool: () => tool, undo, clear,
    destroy() { sizePicker.destroy(); document.removeEventListener('pointerdown', outside); cancelGesture(); discardText(); surface.remove(); controls.remove(); status.remove(); if (positionedHost && host.style.position === 'relative') host.style.position = previousPosition; toolbar.classList.remove('presenter-annotation-toolbar'); }
  };
}
