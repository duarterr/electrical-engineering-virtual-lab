// SVG view + interaction layer of the generic visual editor (experimental). Domain-agnostic: the domain package plugs in
// through `symbolRenderer`, `numbers` and `paramActive`. No frameworks, no eval, no innerHTML: every node is built with
// createElementNS / createElement. Rendering is FULL and synchronous on every stack event (simple and always consistent;
// cost is linear in components+wires, fine for hundreds). Wires whose stored vertices no longer form an orthogonal path
// (because a component moved) are re-routed at render time without touching the document. See docs/API.md.
import {EditorError} from '../document.js';
import {snap, snapPoint, DEFAULT_VIEWBOX, ZOOM_LIMITS, fixAspect, clientToWorld, worldToClient, zoomAt, panBy, fitBox, unionBox,
  rectFromPoints, transformBBox, placementMatrix, hitTest, nearestPort, marqueeSelect, isOrthogonalPath} from './geometry.js';
import {keyToAction, NUDGE} from './keymap.js';
import {buildContextMenu, menuNavigate, placeMenu} from './context-menu-model.js';
import {routeVertices, lShapeVertices} from './wire-route.js';
import {createInspector} from './inspector.js';
import {strokeIcon} from '../../ui/icons.js';

// Context-menu item id -> shared stroke icon name (assets/js/ui/icons.js).
const MENU_ICONS = {rotate: 'rotate', mirror: 'mirror', delete: 'clear', params: 'pen', undo: 'undo', redo: 'redo', fit: 'fit'};

const NS = 'http://www.w3.org/2000/svg';
let uid = 0;
const S = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, String(v));
  for (const c of kids) if (c) e.append(c);
  return e;
};
const H = (tag, attrs = {}) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v === undefined || v === null || v === false) continue; if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : String(v)); }
  return e;
};
// Routing obstacle: the component box inset by 2 so wires may run along its edge/leave from boundary pins.
const obstacle = (b) => (b.w > 4 && b.h > 4 ? {x: b.x + 2, y: b.y + 2, width: b.w - 4, height: b.h - 4} : {x: b.x, y: b.y, width: Math.max(b.w, 1), height: Math.max(b.h, 1)});
const keyC = (id) => 'c:' + id, keyW = (id) => 'w:' + id;
const DRAG_PX = {mouse: 4, pen: 5, touch: 9};
const LONG_PRESS_MS = 550;

/**
 * createEditorView(container, {doc, stack, registry, symbolRenderer, i18n, grid=10, numbers, paramActive, onMessage, onSelection})
 * symbolRenderer(component) -> {node: SVGElement (fresh, local coords), bbox:{x,y,w,h}, valueText?}
 * i18n: {t(key, params?)}. Returns the view API (see docs/API.md).
 */
export function createEditorView(container, {doc, stack, registry = doc.registry, symbolRenderer, i18n, grid = 10, numbers, paramActive, onMessage, onSelection} = {}) {
  if (!container || !doc || !stack || typeof symbolRenderer !== 'function' || !i18n) throw new TypeError('createEditorView: container, doc, stack, symbolRenderer and i18n are required');
  const t = (k, p) => i18n.t(k, p);
  const id = ++uid;
  container.classList.add('eev-host');

  // ---------- DOM ----------
  const gridId = `eev-grid-${id}`;
  const svg = S('svg', {class: 'eev-svg', tabindex: 0, role: 'application', 'aria-label': t('aria.canvas'), 'aria-describedby': `eev-status-${id}`, xmlns: NS, preserveAspectRatio: 'xMidYMid meet'});
  const pattern = S('pattern', {id: gridId, patternUnits: 'userSpaceOnUse', width: grid, height: grid}, S('circle', {cx: 0, cy: 0, r: 0.8, class: 'eev-grid-dot'}));
  const gridRect = S('rect', {class: 'eev-grid', fill: `url(#${gridId})`});
  const gWires = S('g', {class: 'eev-wires'}), gComps = S('g', {class: 'eev-comps'}), gLabels = S('g', {class: 'eev-labels'});
  const gJunctions = S('g', {class: 'eev-junctions'}), gPorts = S('g', {class: 'eev-ports'}), gOverlay = S('g', {class: 'eev-overlay'});
  svg.append(S('title', {}, ), S('defs', {}, pattern), gridRect, gWires, gComps, gLabels, gJunctions, gPorts, gOverlay);
  svg.firstChild.textContent = t('aria.canvas');
  const status = H('div', {class: 'eev-status', id: `eev-status-${id}`, role: 'status', 'aria-live': 'polite'});
  container.append(svg, status);
  const inspector = createInspector(container, {doc, stack, registry, i18n, numbers, paramActive, onMessage: (m, kind) => say(m, kind)});

  // ---------- state ----------
  let vb = {...DEFAULT_VIEWBOX}, tool = 'select', insertType = null, insertKeep = false;
  let selection = new Set();           // 'c:<id>' | 'w:<id>'
  let scene = {ports: [], components: [], wires: []};
  let gesture = null, menu = null, spaceHeld = false, hoverPort = null, lastWorld = null, destroyed = false;
  let lastPointerType = 'mouse';
  const pointers = new Map();
  const rectOf = () => { const r = svg.getBoundingClientRect(); return {left: r.left, top: r.top, width: r.width || 1, height: r.height || 1}; };
  const toWorld = (e) => clientToWorld(vb, rectOf(), e.clientX, e.clientY);
  const pxToWorld = (px) => px * vb.w / rectOf().width;

  function say(text, kind = 'info') {
    status.textContent = text ?? '';
    status.dataset.kind = kind;
    onMessage?.(text, kind);
  }
  function applyViewBox() {
    const r = rectOf();
    vb = fixAspect(vb, r.width, r.height);
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    let sp = grid; while (r.width / (vb.w / sp) < 7) sp *= 5;
    pattern.setAttribute('width', sp); pattern.setAttribute('height', sp);
    gridRect.setAttribute('x', vb.x - sp); gridRect.setAttribute('y', vb.y - sp); gridRect.setAttribute('width', vb.w + 2 * sp); gridRect.setAttribute('height', vb.h + 2 * sp);
    gridRect.setAttribute('transform', '');
    pattern.firstChild.setAttribute('r', Math.max(0.8, vb.w / r.width * 0.9));
  }

  // ---------- scene + rendering ----------
  const endpointPos = (e, portPos) => e.componentId !== undefined ? portPos.get(e.componentId + '.' + e.portId)
    : e.junctionId !== undefined ? doc.state.junctions.find((j) => j.id === e.junctionId)?.position : e.point;

  function render() {
    if (destroyed) return;
    const state = doc.state;
    const comps = [], ports = [], portPos = new Map();
    for (const c of state.components) {
      const out = symbolRenderer(c);
      const bbox = transformBBox(out.bbox, c.rotation, c.mirror, c.position);
      comps.push({c, out, bbox});
      for (const p of doc.ports(c.id)) { ports.push({componentId: c.id, portId: p.id, x: p.position.x, y: p.position.y}); portPos.set(c.id + '.' + p.id, p.position); }
    }
    const rects = comps.map(({bbox}) => obstacle(bbox));
    // wires
    const wires = [], degree = new Map();
    const bump = (e) => { const k = e.componentId !== undefined ? 'p:' + e.componentId + '.' + e.portId : e.junctionId !== undefined ? 'j:' + e.junctionId : null; if (k) degree.set(k, (degree.get(k) ?? 0) + 1); };
    for (const w of state.wires) {
      bump(w.from); bump(w.to);
      const a = endpointPos(w.from, portPos), b = endpointPos(w.to, portPos);
      if (!a || !b) continue;
      let pts = [a, ...w.vertices, b];
      if (!isOrthogonalPath(pts)) {
        const own = new Set([w.from, w.to].filter((e) => e.componentId !== undefined).map((e) => e.componentId + '.' + e.portId));
        const foreign = ports.filter((p) => !own.has(p.componentId + '.' + p.portId)).map((p) => ({x: p.x, y: p.y}));
        pts = [a, ...routeVertices(a, b, rects, foreign).vertices, b];
      }
      wires.push({id: w.id, points: pts, from: w.from, to: w.to});
    }
    scene = {ports, components: comps.map(({c, bbox}) => ({id: c.id, bbox})), wires, portPos};

    gComps.replaceChildren(); gLabels.replaceChildren(); gWires.replaceChildren(); gJunctions.replaceChildren(); gPorts.replaceChildren();
    for (const {c, out, bbox} of comps) {
      const d = registry.getType(c.type), sel = selection.has(keyC(c.id));
      const g = S('g', {class: 'eev-comp' + (sel ? ' eev-selected' : ''), 'data-id': c.id, 'data-type': c.type, role: 'img',
        'aria-label': t('aria.component', {id: c.id, type: d.label, value: out.valueText ?? ''}),
        transform: `matrix(${placementMatrix(c.rotation, c.mirror, c.position).join(' ')})`});
      g.append(out.node);
      gComps.append(g);
      if (sel) gComps.append(S('rect', {class: 'eev-sel-box', x: bbox.x - 4, y: bbox.y - 4, width: bbox.w + 8, height: bbox.h + 8, rx: 3}));
      const lab = S('text', {class: 'eev-label', x: bbox.x + bbox.w / 2, y: bbox.y + bbox.h + 14, 'text-anchor': 'middle'});
      lab.textContent = out.valueText ? `${c.id} ${out.valueText}` : c.id;
      gLabels.append(lab);
    }
    for (const w of wires) {
      gWires.append(S('polyline', {class: 'eev-wire' + (selection.has(keyW(w.id)) ? ' eev-selected' : ''), 'data-id': w.id, points: w.points.map((p) => `${p.x},${p.y}`).join(' '),
        fill: 'none', role: 'img', 'aria-label': t('aria.wire', {id: w.id})}));
    }
    for (const j of state.junctions) gJunctions.append(S('circle', {class: 'eev-junction', cx: j.position.x, cy: j.position.y, r: 3.5}));
    for (const [k, n] of degree) {
      if (n < 3 || !k.startsWith('p:')) continue;
      const pos = portPos.get(k.slice(2));
      if (pos) gJunctions.append(S('circle', {class: 'eev-junction', cx: pos.x, cy: pos.y, r: 3.5}));
    }
    const wired = new Set([...degree.keys()].filter((k) => k.startsWith('p:')).map((k) => k.slice(2)));
    for (const p of ports) {
      const isHover = hoverPort && hoverPort.componentId === p.componentId && hoverPort.portId === p.portId;
      gPorts.append(S('circle', {class: 'eev-port' + (wired.has(p.componentId + '.' + p.portId) ? ' eev-wired' : '') + (isHover ? ' eev-hover' : '') + (tool === 'wire' ? ' eev-armed' : ''),
        cx: p.x, cy: p.y, r: isHover ? 5 : tool === 'wire' ? 4 : 3, 'data-port': p.componentId + '.' + p.portId}));
    }
    renderOverlay();
    svg.dataset.tool = tool;
  }

  // ---------- overlay (marquee, wire preview, insert ghost) ----------
  function renderOverlay() {
    gOverlay.replaceChildren();
    if (gesture?.type === 'marquee' && gesture.started) {
      const r = rectFromPoints(gesture.start, gesture.current);
      gOverlay.append(S('rect', {class: 'eev-marquee', x: r.x, y: r.y, width: r.w, height: r.h}));
    }
    if (gesture?.type === 'wire') {
      const from = scene.portPos.get(gesture.from.componentId + '.' + gesture.from.portId);
      const to = gesture.target ? {x: gesture.target.x, y: gesture.target.y} : snapPoint(gesture.current, grid);
      const pts = [from, ...lShapeVertices(from, to), to];
      gOverlay.append(S('polyline', {class: 'eev-wire-preview' + (gesture.target ? (gesture.ok ? ' eev-ok' : ' eev-bad') : ''), points: pts.map((p) => `${p.x},${p.y}`).join(' '), fill: 'none'}));
    }
    if (tool === 'insert' && insertType && (lastWorld || true)) {
      const w = lastWorld ?? {x: vb.x + vb.w / 2, y: vb.y + vb.h / 2};
      const pos = ghostPosition(w);
      try {
        const out = symbolRenderer(ghostComponent(pos));
        gOverlay.append(S('g', {class: 'eev-ghost', transform: `translate(${pos.x} ${pos.y})`}, out.node));
      } catch { /* renderer refused the ghost: no preview */ }
    }
  }
  function ghostComponent(pos) {
    const d = registry.getType(insertType), params = {};
    for (const [n, s] of Object.entries(d.params)) params[n] = s.default;
    return {id: '__ghost', type: insertType, domainId: d.domainId, position: pos, rotation: 0, mirror: false, params};
  }
  function ghostPosition(w) {
    const out = symbolRenderer(ghostComponent({x: 0, y: 0}));
    return snapPoint({x: w.x - (out.bbox.x + out.bbox.w / 2), y: w.y - (out.bbox.y + out.bbox.h / 2)}, grid);
  }

  // ---------- selection ----------
  function setSelectionKeys(keys, {silent = false} = {}) {
    const valid = new Set(keys.filter((k) => k.startsWith('c:') ? !!doc.getComponent(k.slice(2)) : doc.state.wires.some((w) => w.id === k.slice(2))));
    const same = valid.size === selection.size && [...valid].every((k) => selection.has(k));
    selection = valid;
    syncInspector();
    if (!silent && !same) {
      const nc = selectedComponents().length, nw = selectedWires().length;
      say(valid.size ? t('status.selected', {components: nc, wires: nw}) : t('status.none'));
      onSelection?.([...selection]);
    }
    render();
  }
  const selectedComponents = () => [...selection].filter((k) => k[0] === 'c').map((k) => k.slice(2));
  const selectedWires = () => [...selection].filter((k) => k[0] === 'w').map((k) => k.slice(2));
  function syncInspector() {
    const comps = selectedComponents();
    if (inspector.componentId && !(comps.length === 1 && selection.size === 1 && comps[0] === inspector.componentId)) inspector.hide();
  }

  // ---------- commands ----------
  function attempt(fn) {
    try { return fn(); } catch (e) {
      if (e instanceof EditorError) { say(refusal(e.code, e.message), 'error'); return undefined; }
      throw e;
    }
  }
  function refusal(code, reason) {
    const k = 'reason.' + code, s = t(k);
    return t('status.refused', {reason: s === k ? reason : s});
  }
  function doRotate() { const ids = selectedComponents(); if (ids.length) attempt(() => stack.rotate(ids, 90)); }
  function doMirror() { const ids = selectedComponents(); if (ids.length) attempt(() => stack.mirror(ids)); }
  function doDelete() {
    const cs = selectedComponents(), ws = selectedWires();
    if (!cs.length && !ws.length) return;
    attempt(() => stack.transaction(t('undo.delete'), (s) => {
      for (const w of ws) if (s.state.wires.some((x) => x.id === w)) s.removeWire(w);
      if (cs.length) s.removeComponent(cs);
    }));
    selection = new Set();
    say(t('status.deleted'));
  }
  function doUndo() { stack.undo() ? say(t('status.undone')) : say(t('status.nothingUndo')); }
  function doRedo() { stack.redo() ? say(t('status.redone')) : say(t('status.nothingRedo')); }
  function place(world) {
    if (!insertType) return;
    const pos = ghostPosition(world);
    const cid = attempt(() => stack.addComponent({type: insertType, position: pos}));
    if (cid === undefined) return;
    say(t('status.inserted', {id: cid}));
    if (!insertKeep) { tool = 'select'; insertType = null; svg.dispatchEvent(new CustomEvent('eev-tool', {detail: tool})); }
    setSelectionKeys([keyC(cid)], {silent: true}); render();
  }
  function connect(from, to) {
    const r = doc.checkConnection(from, to);
    if (!r.ok) { say(refusal(r.code, r.reason), 'error'); return false; }
    const a = scene.portPos.get(from.componentId + '.' + from.portId), b = scene.portPos.get(to.componentId + '.' + to.portId);
    const own = new Set([from, to].map((e) => e.componentId + '.' + e.portId));
    const rects = scene.components.map(({bbox}) => obstacle(bbox));
    const foreign = scene.ports.filter((p) => !own.has(p.componentId + '.' + p.portId)).map((p) => ({x: p.x, y: p.y}));
    const {vertices} = routeVertices(a, b, rects, foreign);
    const wid = attempt(() => stack.addWire({from, to, vertices}));
    if (wid !== undefined) { say(t('status.wired', {from: `${from.componentId}.${from.portId}`, to: `${to.componentId}.${to.portId}`})); return true; }
    return false;
  }

  // ---------- context menu ----------
  function closeMenu({restoreFocus = true} = {}) {
    if (!menu) return;
    menu.el.remove(); document.removeEventListener('pointerdown', menu.outside, true); window.removeEventListener('blur', menu.blur);
    menu = null;
    if (restoreFocus && !destroyed) svg.focus({preventScroll: true});
  }
  function runMenu(idv) {
    closeMenu();
    switch (idv) {
      case 'rotate': doRotate(); break;
      case 'mirror': doMirror(); break;
      case 'delete': doDelete(); break;
      case 'params': { const c = selectedComponents()[0]; if (c) editParams(c); break; }
      case 'undo': doUndo(); break;
      case 'redo': doRedo(); break;
      case 'fit': fit(); break;
      default: break;
    }
  }
  function openContextMenu(clientX, clientY) {
    closeMenu({restoreFocus: false});
    const cs = selectedComponents(), ws = selectedWires();
    const kind = cs.length ? 'component' : ws.length ? 'wire' : 'canvas';
    const hasParams = cs.length === 1 && Object.keys(registry.getType(doc.getComponent(cs[0]).type).params).length > 0;
    const items = buildContextMenu({kind, components: cs.length, wires: ws.length, hasParams}, {canUndo: stack.canUndo, canRedo: stack.canRedo});
    const el = H('div', {class: 'eev-menu', role: 'menu', 'aria-label': t('menu.title')});
    const buttons = [];
    items.forEach((it, i) => {
      if (it.separatorBefore) el.append(H('div', {class: 'eev-menu-sep', role: 'separator'}));
      const b = H('button', {type: 'button', role: 'menuitem', class: 'eev-menu-item', tabindex: -1, disabled: !it.enabled, 'data-action': it.id});
      const label = H('span', {class: 'eev-menu-label'});
      if (MENU_ICONS[it.id]) label.append(strokeIcon(MENU_ICONS[it.id], {className: 'eev-menu-icon'}));
      label.append(H('span', {text: t(it.labelKey)}));
      b.append(label);
      if (it.shortcut) b.append(H('kbd', {text: it.shortcut}));
      b.addEventListener('click', () => runMenu(it.id));
      buttons[i] = b; el.append(b);
    });
    el.style.visibility = 'hidden';
    document.body.append(el);
    const p = placeMenu(clientX, clientY, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight);
    el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.visibility = '';
    let index = items.findIndex((it) => it.enabled);
    const focusIdx = (i) => { if (i >= 0) { index = i; buttons[i].focus(); } };
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
      if (e.key === 'Tab') { closeMenu(); return; }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) { e.preventDefault(); focusIdx(menuNavigate(items, index, e.key)); }
    });
    const outside = (e) => { if (!el.contains(e.target)) closeMenu({restoreFocus: false}); };
    const blur = () => closeMenu({restoreFocus: false});
    document.addEventListener('pointerdown', outside, true); window.addEventListener('blur', blur);
    menu = {el, outside, blur};
    focusIdx(index);
  }
  function selectionAnchorClient() {
    const r = rectOf(), cs = selectedComponents();
    const box = cs.length ? unionBox(scene.components.filter((c) => cs.includes(c.id)).map((c) => c.bbox)) : null;
    const w = box ? {x: box.x + box.w / 2, y: box.y + box.h / 2} : {x: vb.x + vb.w / 2, y: vb.y + vb.h / 2};
    return worldToClient(vb, r, w.x, w.y);
  }

  // ---------- params ----------
  function editParams(cid) {
    if (!doc.getComponent(cid)) return;
    if (selectedComponents().length !== 1 || selectedComponents()[0] !== cid || selection.size !== 1) setSelectionKeys([keyC(cid)], {silent: true});
    inspector.show(cid); inspector.focus();
  }

  // ---------- viewport ----------
  function contentBox() {
    return unionBox([...scene.components.map((c) => c.bbox), ...scene.wires.map((w) => unionBox(w.points.map((p) => ({x: p.x, y: p.y, w: 0, h: 0}))))]);
  }
  function fit() { const r = rectOf(); vb = fitBox(contentBox(), r.width, r.height, 40, 360); applyViewBox(); }
  function zoomCentered(f) { zoomView(f, {x: vb.x + vb.w / 2, y: vb.y + vb.h / 2}); }
  function zoomView(f, w) { vb = zoomAt(vb, f, w.x, w.y, ZOOM_LIMITS); applyViewBox(); if (tool === 'insert') renderOverlay(); }

  // ---------- pointer handling ----------
  function setTool(next, {type = null, keep = false} = {}) {
    if (!['select', 'wire', 'insert'].includes(next)) throw new RangeError('Unknown tool: ' + next);
    if (next === 'insert' && (!type || !registry.hasType(type))) throw new RangeError('insert needs a registered type');
    cancelGesture();
    tool = next; insertType = next === 'insert' ? type : null; insertKeep = keep;
    if (next === 'insert') say(t('status.insertHint', {type: registry.getType(type).label}));
    else if (next === 'wire') say(t('status.wireHint'));
    svg.dispatchEvent(new CustomEvent('eev-tool', {detail: tool}));
    render();
  }
  function cancelGesture() {
    clearTimeout(gesture?.timer);
    if (gesture?.type === 'move' && gesture.started && gesture.depth !== undefined) {
      // abort a drag: undo the (single, coalesced) move entry
      if (stack.undoDepth > gesture.depth) stack.undo();
    }
    gesture = null;
  }
  const tolPort = (touch) => pxToWorld(touch ? 16 : 9);

  function onPointerDown(e) {
    lastPointerType = e.pointerType || 'mouse';
    closeMenu({restoreFocus: false});
    svg.focus({preventScroll: true});
    pointers.set(e.pointerId, {x: e.clientX, y: e.clientY, type: e.pointerType});
    try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    if (pointers.size === 2) { startPinch(); e.preventDefault(); return; }
    if (pointers.size > 2) return;
    if (e.button === 2) return;
    const world = toWorld(e); lastWorld = world;
    const touch = e.pointerType === 'touch';
    if (e.button === 1 || spaceHeld) { gesture = {type: 'pan', last: {x: e.clientX, y: e.clientY}, pointerId: e.pointerId}; svg.classList.add('eev-panning'); e.preventDefault(); return; }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (tool === 'insert') { gesture = {type: 'place', pointerId: e.pointerId, startClient: {x: e.clientX, y: e.clientY}}; return; }
    const hit = hitTest(scene, world, {portRadius: tolPort(touch) * (tool === 'wire' ? 1.3 : 1), wireTol: pxToWorld(touch ? 10 : 5)});
    const longPress = () => setTimeout(() => {
      if (!gesture || gesture.moved) return;
      const g = gesture; gesture = null;
      if (hit?.kind === 'component' && !selection.has(keyC(hit.id))) setSelectionKeys([keyC(hit.id)]);
      else if (hit?.kind === 'wire' && !selection.has(keyW(hit.id))) setSelectionKeys([keyW(hit.id)]);
      else if (!hit) setSelectionKeys([]);
      void g; openContextMenu(e.clientX, e.clientY);
    }, LONG_PRESS_MS);
    if (hit?.kind === 'port') {
      gesture = {type: 'wire', pointerId: e.pointerId, from: {componentId: hit.componentId, portId: hit.portId}, current: world, startClient: {x: e.clientX, y: e.clientY}, target: null, ok: false, started: false};
      return;
    }
    if (hit?.kind === 'component' && tool !== 'wire') {
      const k = keyC(hit.id);
      if (e.shiftKey) { const next = new Set(selection); next.has(k) ? next.delete(k) : next.add(k); setSelectionKeys([...next]); gesture = {type: 'idle', pointerId: e.pointerId}; return; }
      const wasSelected = selection.has(k);
      if (!wasSelected) setSelectionKeys([k]);
      gesture = {type: 'move', pointerId: e.pointerId, start: world, applied: {x: 0, y: 0}, startClient: {x: e.clientX, y: e.clientY}, started: false, collapseTo: wasSelected && selection.size > 1 ? k : null, moved: false};
      gesture.timer = touch ? longPress() : 0;
      return;
    }
    if (hit?.kind === 'wire') {
      const k = keyW(hit.id);
      if (e.shiftKey) { const next = new Set(selection); next.has(k) ? next.delete(k) : next.add(k); setSelectionKeys([...next]); }
      else setSelectionKeys([k]);
      gesture = {type: 'idle', pointerId: e.pointerId, moved: false}; gesture.timer = touch ? longPress() : 0;
      return;
    }
    // empty canvas
    if (touch) { gesture = {type: 'pan', last: {x: e.clientX, y: e.clientY}, pointerId: e.pointerId, moved: false, clearOnTap: !e.shiftKey, startClient: {x: e.clientX, y: e.clientY}}; gesture.timer = longPress(); return; }
    gesture = {type: 'marquee', pointerId: e.pointerId, start: world, current: world, startClient: {x: e.clientX, y: e.clientY}, started: false, additive: e.shiftKey};
  }

  function onPointerMove(e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, {x: e.clientX, y: e.clientY, type: e.pointerType});
    const world = toWorld(e); lastWorld = world;
    if (gesture?.type === 'pinch') { updatePinch(); return; }
    if (!gesture) {
      if (tool === 'insert') renderOverlay();
      const touch = e.pointerType === 'touch';
      const hp = e.pointerType === 'touch' ? null : nearestPort(scene, world, tolPort(touch));
      const changed = (hp?.componentId + '.' + hp?.portId) !== (hoverPort?.componentId + '.' + hoverPort?.portId);
      if (changed) { hoverPort = hp ? {componentId: hp.componentId, portId: hp.portId} : null; render(); svg.classList.toggle('eev-over-port', !!hoverPort); }
      return;
    }
    if (e.pointerId !== gesture.pointerId) return;
    const dxPx = gesture.startClient ? e.clientX - gesture.startClient.x : 0, dyPx = gesture.startClient ? e.clientY - gesture.startClient.y : 0;
    const farEnough = Math.hypot(dxPx, dyPx) >= (DRAG_PX[e.pointerType] ?? 4);
    if (farEnough && gesture.timer !== undefined) { gesture.moved = true; clearTimeout(gesture.timer); }
    switch (gesture.type) {
      case 'pan': {
        if (farEnough) gesture.moved = true;
        const r = rectOf();
        vb = panBy(vb, (e.clientX - gesture.last.x) * vb.w / r.width, (e.clientY - gesture.last.y) * vb.h / r.height);
        gesture.last = {x: e.clientX, y: e.clientY}; applyViewBox(); break;
      }
      case 'move': {
        if (!gesture.started) {
          if (!farEnough || tool === 'wire') break;
          gesture.started = true; gesture.moved = true; stack.breakCoalescing(); gesture.depth = stack.undoDepth;
        }
        const d = snapPoint({x: world.x - gesture.start.x, y: world.y - gesture.start.y}, grid);
        const ids = selectedComponents();
        const inc = {x: d.x - gesture.applied.x, y: d.y - gesture.applied.y};
        if ((inc.x || inc.y) && ids.length) { attempt(() => stack.moveComponents(ids, inc.x, inc.y)); gesture.applied = d; }
        break;
      }
      case 'marquee':
        if (!gesture.started && farEnough) gesture.started = true;
        gesture.current = world; renderOverlay(); break;
      case 'wire': {
        if (!gesture.started && farEnough) gesture.started = true;
        gesture.current = world;
        const tp = nearestPort(scene, world, tolPort(e.pointerType === 'touch') * 1.2, gesture.from);
        gesture.target = tp; gesture.ok = false;
        if (tp) { const r = doc.checkConnection(gesture.from, {componentId: tp.componentId, portId: tp.portId}); gesture.ok = r.ok; }
        renderOverlay(); break;
      }
      default: break;
    }
  }

  function onPointerUp(e) {
    pointers.delete(e.pointerId);
    try { svg.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    const g = gesture;
    if (g?.type === 'pinch') { if (pointers.size < 2) { gesture = null; } return; }
    if (!g || e.pointerId !== g.pointerId) return;
    clearTimeout(g.timer); gesture = null; svg.classList.remove('eev-panning');
    const world = toWorld(e);
    switch (g.type) {
      case 'place': if (Math.hypot(e.clientX - g.startClient.x, e.clientY - g.startClient.y) < 12) place(world); break;
      case 'move':
        if (g.started) { stack.breakCoalescing(); say(t('status.moved')); }
        else if (g.collapseTo && !e.shiftKey) setSelectionKeys([g.collapseTo]);
        break;
      case 'marquee': {
        if (g.started) {
          const keys = marqueeSelect(scene, rectFromPoints(g.start, g.current));
          setSelectionKeys(g.additive ? [...selection, ...keys] : keys);
        } else if (!g.additive) setSelectionKeys([]);
        else render();
        break;
      }
      case 'pan': if (!g.moved && g.clearOnTap) setSelectionKeys([]); break;
      case 'wire': {
        const tp = nearestPort(scene, world, tolPort(e.pointerType === 'touch') * 1.2, g.from);
        if (g.started && tp) connect(g.from, {componentId: tp.componentId, portId: tp.portId});
        else if (g.started) say(t('status.wireCancelled'));
        render(); break;
      }
      default: break;
    }
    if (!gesture) renderOverlay();
  }
  function onPointerCancel(e) {
    pointers.delete(e.pointerId);
    if (gesture && (gesture.pointerId === e.pointerId || gesture.type === 'pinch')) { cancelGesture(); svg.classList.remove('eev-panning'); render(); }
  }

  // pinch (two pointers): zoom about the midpoint and pan with it
  function pinchState() { const [a, b] = [...pointers.values()]; return {mid: {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1}; }
  function startPinch() { cancelGesture(); gesture = {type: 'pinch', ...pinchState()}; gesture.pointerId = -1; render(); }
  function updatePinch() {
    const s = pinchState(), r = rectOf();
    const w = clientToWorld(vb, r, gesture.mid.x, gesture.mid.y);
    vb = zoomAt(vb, s.dist / gesture.dist, w.x, w.y, ZOOM_LIMITS);
    vb = panBy(vb, (s.mid.x - gesture.mid.x) * vb.w / r.width, (s.mid.y - gesture.mid.y) * vb.h / r.height);
    gesture.mid = s.mid; gesture.dist = s.dist; applyViewBox();
  }
  function onWheel(e) {
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 1 : 0.0016;
    const f = Math.exp(-Math.max(-300, Math.min(300, e.deltaY)) * scale);
    zoomView(f, toWorld(e));
  }
  function onContextMenu(e) {
    e.preventDefault();
    const world = toWorld(e);
    const hit = hitTest(scene, world, {portRadius: 0, wireTol: pxToWorld(6)});
    if (hit?.kind === 'component' && !selection.has(keyC(hit.id))) setSelectionKeys([keyC(hit.id)]);
    else if (hit?.kind === 'wire' && !selection.has(keyW(hit.id))) setSelectionKeys([keyW(hit.id)]);
    else if (!hit) setSelectionKeys([]);
    openContextMenu(e.clientX, e.clientY);
  }
  function onDblClick(e) {
    const hit = hitTest(scene, toWorld(e), {portRadius: 0});
    if (hit?.kind === 'component') editParams(hit.id);
  }

  // ---------- keyboard ----------
  function cycle(dir) {
    const ids = doc.state.components.map((c) => c.id);
    if (!ids.length) return;
    const cur = selectedComponents()[0], i = cur ? ids.indexOf(cur) : -1;
    setSelectionKeys([keyC(ids[(i + dir + ids.length) % ids.length])]);
  }
  function onKeyDown(e) {
    if (e.key === ' ' && !e.ctrlKey && !e.metaKey) { spaceHeld = true; svg.classList.add('eev-space'); e.preventDefault(); return; }
    const action = keyToAction(e, {tool});
    if (!action) return;
    e.preventDefault();
    switch (action) {
      case 'undo': doUndo(); break;
      case 'redo': doRedo(); break;
      case 'select-all': setSelectionKeys([...doc.state.components.map((c) => keyC(c.id)), ...doc.state.wires.map((w) => keyW(w.id))]); break;
      case 'delete': doDelete(); break;
      case 'rotate': doRotate(); break;
      case 'mirror': doMirror(); break;
      case 'fit': fit(); break;
      case 'zoom-in': zoomCentered(1.25); break;
      case 'zoom-out': zoomCentered(1 / 1.25); break;
      case 'context-menu': { const p = selectionAnchorClient(); openContextMenu(p.x, p.y); break; }
      case 'tool-wire': setTool('wire'); break;
      case 'tool-select': setTool('select'); break;
      case 'select-next': cycle(1); break;
      case 'select-prev': cycle(-1); break;
      case 'place': place(lastWorld ?? {x: vb.x + vb.w / 2, y: vb.y + vb.h / 2}); break;
      case 'cancel':
        if (gesture) { cancelGesture(); render(); say(t('status.cancelled')); }
        else if (tool !== 'select') { setTool('select'); say(t('status.cancelled')); }
        else if (inspector.componentId) inspector.hide();
        else setSelectionKeys([]);
        break;
      default:
        if (action.startsWith('nudge-')) {
          const [dx, dy] = NUDGE[action.slice(6)], ids = selectedComponents();
          if (ids.length) attempt(() => stack.moveComponents(ids, dx * grid, dy * grid));
        } else if (action.startsWith('pan-')) {
          const [dx, dy] = NUDGE[action.slice(4)]; vb = panBy(vb, -dx * vb.w / 10, -dy * vb.h / 10); applyViewBox();
        }
    }
  }
  function onKeyUp(e) {
    if (e.key === ' ') { spaceHeld = false; svg.classList.remove('eev-space'); }
    if (e.key.startsWith('Arrow')) stack.breakCoalescing();
  }

  // ---------- wiring ----------
  const on = (el, ev, fn, opts) => { el.addEventListener(ev, fn, opts); disposers.push(() => el.removeEventListener(ev, fn, opts)); };
  const disposers = [];
  on(svg, 'pointerdown', onPointerDown); on(svg, 'pointermove', onPointerMove); on(svg, 'pointerup', onPointerUp);
  on(svg, 'pointercancel', onPointerCancel); on(svg, 'wheel', onWheel, {passive: false}); on(svg, 'contextmenu', onContextMenu);
  on(svg, 'dblclick', onDblClick); on(svg, 'keydown', onKeyDown); on(svg, 'keyup', onKeyUp);
  on(svg, 'pointerleave', () => { if (!gesture && hoverPort) { hoverPort = null; render(); } });
  on(svg, 'blur', () => { spaceHeld = false; svg.classList.remove('eev-space'); });
  on(container, 'eev-inspector-close', () => svg.focus({preventScroll: true}));
  // Every event (including those inside a transaction: commit() emits none) re-renders; selection is pruned first.
  const unsub = stack.subscribe(() => {
    setSelectionKeys([...selection], {silent: true});
    inspector.refresh();
  });
  let ro = null;
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => applyViewBox()); ro.observe(container); }

  applyViewBox(); render(); say(t('status.ready'));

  return {
    svg, inspector,
    get tool() { return tool; },
    setTool, getTool: () => tool,
    getSelection: () => [...selection],
    setSelection: (keys) => setSelectionKeys(keys),
    selectComponents: (ids) => setSelectionKeys(ids.map(keyC)),
    getViewBox: () => ({...vb}), setViewBox(v) { vb = {...v}; applyViewBox(); },
    fit, zoomBy: (f) => zoomCentered(f), zoomAt: (f, x, y) => zoomView(f, {x, y}),
    editParams, openContextMenu, closeMenu,
    rotate: doRotate, mirror: doMirror, remove: doDelete, undo: doUndo, redo: doRedo,
    /** Wire two ports like the wire tool does (route + validate + addWire). Returns true on success. */
    connect, refresh: render,
    /** Test/diagnostic helpers (no mutation). */
    worldToClient: (x, y) => { const p = worldToClient(vb, rectOf(), x, y); return p; },
    getScene: () => ({ports: scene.ports.map((p) => ({...p})), components: scene.components.map((c) => ({...c, bbox: {...c.bbox}})), wires: scene.wires.map((w) => ({id: w.id, points: w.points.map((p) => ({...p}))}))}),
    destroy() {
      if (destroyed) return;
      cancelGesture(); closeMenu({restoreFocus: false});
      destroyed = true; unsub(); ro?.disconnect(); for (const d of disposers) d();
      inspector.destroy(); svg.remove(); status.remove(); container.classList.remove('eev-host');
    }
  };
}
