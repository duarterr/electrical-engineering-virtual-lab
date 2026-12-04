// Development only: real-Chrome smoke test of experiments/circuit-editor/ (CDP, real mouse/keyboard input).
// Usage: node scripts/check-circuit-editor-browser.mjs [--screenshot=/path/a.png] [--screenshot-narrow=/path/b.png] [--screenshot2=/path/c.png (before the inspector opens)] [--theme=light|dark]
// Needs Node 22 and Chrome/Chromium (CHROME=/path, default /usr/bin/google-chrome; EEVL_CHROME_NO_SANDBOX=1 when root).
import http from 'node:http';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, join, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml'};
const arg = (n) => process.argv.find((a) => a.startsWith('--' + n + '='))?.slice(n.length + 3);
const server = http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = await realpath(resolve(root, '.' + (p.endsWith('/') ? p + 'index.html' : p)));
    const rel = relative(root, file); if (rel.startsWith('..') || isAbsolute(rel)) throw Error('outside');
    res.writeHead(200, {'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store'}).end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const port = await listen(server), probe = http.createServer(), debugPort = await listen(probe);
await new Promise((r) => probe.close(r));
const profile = await mkdtemp(join(tmpdir(), 'eevl-ce-'));
const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'];
if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
const child = spawn(process.env.CHROME || '/usr/bin/google-chrome', args, {stdio: 'ignore'});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (p) => (await fetch(`http://127.0.0.1:${debugPort}${p}`)).json();
async function wait(fn, label, timeout = 20000) {
  const until = Date.now() + timeout; let last;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (e) { last = e; } await sleep(50); }
  throw Error(`${label}: timeout${last ? ': ' + last.message : ''}`);
}
let socket, seq = 0; const pending = new Map(); const consoleErrors = [];
const cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, {resolve, reject}); socket.send(JSON.stringify({id, method, params})); });
const results = [];
const step = async (name, fn) => { try { await fn(); results.push([true, name]); console.log('PASS  ' + name); } catch (e) { results.push([false, name]); console.log('FAIL  ' + name + ': ' + e.message); } };
let failed = false;
try {
  const targets = await wait(() => json('/json/list'), 'browser');
  socket = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { socket.onopen = res; socket.onerror = rej; });
  socket.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id) { const t = pending.get(m.id); pending.delete(m.id); m.error ? t.reject(Error(m.error.message)) : t.resolve(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') consoleErrors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') consoleErrors.push('log: ' + m.params.entry.text + ' ' + (m.params.entry.url ?? ''));
  };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','"+(arg('theme')==='dark'?'dark':'light')+"')}catch{}"});
  await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/circuit-editor/index.html?test=1`});
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'page ready');
  assert.equal(await ev('document.documentElement.dataset.error||""'), '');

  // ---- input helpers (real browser input via CDP) ----
  const H = 'window.__editorTestHook';
  const client = (x, y) => ev(`${H}.view.worldToClient(${x},${y})`);
  const mouse = (type, p, o = {}) => cdp('Input.dispatchMouseEvent', {type, x: p.x, y: p.y, button: o.button ?? 'left', buttons: o.buttons ?? (type === 'mouseReleased' || type === 'mouseMoved' ? 0 : 1), clickCount: o.clickCount ?? 1, modifiers: o.modifiers ?? 0, pointerType: 'mouse'});
  const click = async (p, o = {}) => { await mouse('mouseMoved', p, {buttons: 0}); await mouse('mousePressed', p, o); await mouse('mouseReleased', p, o); };
  const drag = async (a, b) => { await mouse('mouseMoved', a, {buttons: 0}); await mouse('mousePressed', a); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', {x: a.x + (b.x - a.x) * i / 8, y: a.y + (b.y - a.y) * i / 8}, {buttons: 1}); await mouse('mouseReleased', b); };
  const key = async (k, code, vk, modifiers = 0, text) => { await cdp('Input.dispatchKeyEvent', {type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers, text: modifiers ? undefined : text}); await cdp('Input.dispatchKeyEvent', {type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers}); };
  const CTRL = 2, SHIFT = 8;
  const state = () => ev(`JSON.parse(JSON.stringify(${H}.doc.state))`);
  const portClient = async (comp, portId) => { const p = await ev(`${H}.doc.ports(${JSON.stringify(comp)}).find(p=>p.id===${JSON.stringify(portId)}).position`); return client(p.x, p.y); };
  const insert = async (type, wx, wy) => {
    await click(await ev(`(()=>{const r=document.querySelector('.ce-pal[data-type=${type}]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`));
    assert.equal(await ev(`${H}.view.getTool()`), 'insert');
    await click(await client(wx, wy));
  };

  await step('palette insert R, V, ground by clicking type then canvas; Esc cancels', async () => {
    await insert('resistor', 250, 100); await insert('vsource', 100, 110); await insert('ground', 180, 220);
    const s = await state();
    assert.deepEqual(s.components.map((c) => c.id), ['R1', 'V1', 'GND1']);
    assert.ok(s.components.every((c) => c.position.x % 10 === 0 && c.position.y % 10 === 0));
    await click(await ev(`(()=>{const r=document.querySelector('.ce-pal[data-type=capacitor]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`));
    await ev(`${H}.view.svg.focus();true`);
    await key('Escape', 'Escape', 27);
    assert.equal(await ev(`${H}.view.getTool()`), 'select');
    assert.equal((await state()).components.length, 3);
  });
  await step('wire by dragging port to port; refused duplicate shows a reason', async () => {
    await drag(await portClient('V1', 'plus'), await portClient('R1', 'a'));
    await drag(await portClient('R1', 'b'), await portClient('GND1', 'gnd'));
    await drag(await portClient('V1', 'minus'), await portClient('GND1', 'gnd'));
    let s = await state(); assert.equal(s.wires.length, 3);
    await drag(await portClient('V1', 'minus'), await portClient('GND1', 'gnd'));
    s = await state(); assert.equal(s.wires.length, 3);
    const msg = await ev("document.querySelector('.eev-status').textContent");
    assert.match(msg, /refused/i, msg);
    assert.ok(await ev('document.querySelectorAll(".eev-wire").length') === 3);
  });
  const netlist = () => ev(`${H}.getNetlist()`);
  await step('netlist pane reflects connections', async () => {
    const n = await netlist();
    assert.match(n, /^V1 N001 0 DC 0$/m, n); assert.match(n, /^R1 N001 0 1k$/m, n);
  });
  await step('select, rotate (R), undo (Ctrl+Z), redo (Ctrl+Y)', async () => {
    const r = await ev(`${H}.doc.getComponent('R1').position`);
    await click(await client(r.x + 20, r.y + 10));
    assert.deepEqual(await ev(`${H}.view.getSelection()`), ['c:R1']);
    assert.equal(await ev('document.activeElement.classList.contains("eev-svg")'), true, 'canvas keeps focus');
    await key('r', 'KeyR', 82, 0, 'r');
    assert.equal(await ev(`${H}.doc.getComponent('R1').rotation`), 90);
    await key('z', 'KeyZ', 90, CTRL);
    assert.equal(await ev(`${H}.doc.getComponent('R1').rotation`), 0);
    await key('y', 'KeyY', 89, CTRL);
    assert.equal(await ev(`${H}.doc.getComponent('R1').rotation`), 90);
    await key('z', 'KeyZ', 90, CTRL);
    assert.equal(await ev(`${H}.doc.getComponent('R1').rotation`), 0);
  });
  await step('drag-move is one coalesced undo entry and wires follow', async () => {
    const before = await ev(`({d:${H}.stack.undoDepth,p:${H}.doc.getComponent('R1').position})`);
    await drag(await client(before.p.x + 20, before.p.y + 10), await client(before.p.x + 20 + 40, before.p.y + 10 + 20));
    const after = await ev(`({d:${H}.stack.undoDepth,p:${H}.doc.getComponent('R1').position})`);
    assert.equal(after.d, before.d + 1); assert.deepEqual([after.p.x - before.p.x, after.p.y - before.p.y], [40, 20]);
    await ev(`${H}.view.svg.focus();true`);
    await key('z', 'KeyZ', 90, CTRL);
    assert.deepEqual(await ev(`${H}.doc.getComponent('R1').position`), before.p);
  });
  await step('marquee selects all; Delete removes; undo restores', async () => {
    const a = await client(0, 20), b = await client(380, 260);
    await drag(a, b);
    const sel = await ev(`${H}.view.getSelection()`);
    assert.ok(sel.includes('c:R1') && sel.includes('c:V1') && sel.includes('c:GND1'), sel.join());
    await key('Delete', 'Delete', 46);
    assert.equal((await state()).components.length, 0);
    await key('z', 'KeyZ', 90, CTRL);
    const s = await state(); assert.equal(s.components.length, 3); assert.equal(s.wires.length, 3);
  });
  await step('context menu (right-click) -> Edit parameters, change R to 4.7k in one undo step', async () => {
    const r = await ev(`${H}.doc.getComponent('R1').position`);
    await click(await client(r.x + 20, r.y + 10), {button: 'right', buttons: 2});
    await wait(() => ev("!!document.querySelector('.eev-menu')"), 'menu');
    const items = await ev("[...document.querySelectorAll('.eev-menu-item')].map(b=>b.dataset.action)");
    assert.deepEqual(items, ['rotate', 'mirror', 'delete', 'params']);
    await ev("document.querySelector('.eev-menu-item[data-action=params]').click();true");
    await wait(() => ev("!!document.querySelector('.eev-inspector:not([hidden]) input[data-param=value]')"), 'inspector');
    const depth = await ev(`${H}.stack.undoDepth`);
    await ev("(()=>{const i=document.querySelector('input[data-param=value]');i.value='4.7k';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.eev-inspector button[type=submit]').click();})()");
    assert.equal(await ev(`${H}.doc.getComponent('R1').params.value`), 4700);
    assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1);
    assert.match(await netlist(), /^R1 N001 0 4\.7k$/m);
    await ev("(()=>{const i=document.querySelector('input[data-param=value]');i.value='abc';i.dispatchEvent(new Event('input',{bubbles:true}));})()");
    assert.match(await ev("document.querySelector('.eev-field-error').textContent"), /Invalid number/);
    await ev("document.querySelector('.eev-inspector button[type=submit]').click();true");
    assert.equal(await ev(`${H}.doc.getComponent('R1').params.value`), 4700, 'invalid input not applied');
  });
  await step('Shift+F10 opens the menu by keyboard; Escape closes and returns focus', async () => {
    await ev(`${H}.view.svg.focus();true`);
    await key('F10', 'F10', 121, SHIFT);
    await wait(() => ev("!!document.querySelector('.eev-menu')"), 'menu by keyboard');
    assert.equal(await ev("document.activeElement.classList.contains('eev-menu-item')"), true);
    await key('Escape', 'Escape', 27);
    assert.equal(await ev("!!document.querySelector('.eev-menu')"), false);
    assert.equal(await ev("document.activeElement.classList.contains('eev-svg')"), true);
  });
  await step('zoom (wheel, +/-) and pan (middle drag) change the viewBox', async () => {
    const vb0 = await ev(`${H}.view.getViewBox()`);
    await cdp('Input.dispatchMouseEvent', {type: 'mouseWheel', x: 500, y: 300, deltaX: 0, deltaY: -200});
    const vb1 = await ev(`${H}.view.getViewBox()`); assert.ok(vb1.w < vb0.w);
    await ev(`${H}.view.svg.focus();true`);
    await key('-', 'Minus', 189, 0, '-');
    assert.ok((await ev(`${H}.view.getViewBox()`)).w > vb1.w);
    const vb2 = await ev(`${H}.view.getViewBox()`);
    const a = {x: 600, y: 400};
    await mouse('mouseMoved', a, {buttons: 0}); await mouse('mousePressed', a, {button: 'middle', buttons: 4});
    await mouse('mouseMoved', {x: 640, y: 420}, {button: 'middle', buttons: 4}); await mouse('mouseReleased', {x: 640, y: 420}, {button: 'middle', buttons: 0});
    const vb3 = await ev(`${H}.view.getViewBox()`); assert.ok(vb3.x < vb2.x && vb3.y < vb2.y);
    await ev(`${H}.view.fit();true`);
  });
  await step('operating point button solves the divider on the main thread', async () => {
    await ev(`${H}.stack.setParam('V1','dc',5);true`);
    await ev("document.querySelector('#run-op').click();true");
    const res = JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(res).some((v) => Math.abs(v - 5) < 1e-6), JSON.stringify(res));
    await ev(`${H}.stack.setParam('V1','dc',6);true`);
    assert.equal(await ev("document.querySelector('#op-result').dataset.result===undefined&&document.querySelector('#op-result').childElementCount===0"), true, 'stale operating point must be cleared on edit');
    await ev(`${H}.stack.undo();true`);
  });
  await step('visual-only types render as <image> (never inlined) when enabled', async () => {
    await ev("(()=>{const c=document.querySelector('#show-visual');c.checked=true;c.dispatchEvent(new Event('change'));})()");
    assert.ok(await ev("document.querySelectorAll('.ce-pal').length") > 7);
    await ev(`${H}.stack.addComponent({type:'led',position:{x:300,y:200}});true`);
    assert.equal(await ev("document.querySelectorAll('.eev-comp image').length"), 1);
    assert.match(await netlist(), /visual-only|apenas visual|LED|X1/i);
    await ev(`${H}.view.selectComponents(['X1']);${H}.view.remove();${H}.stack.undo();true`);
  });
  await step('toolbar uses icon buttons: svg icon, aria-label, title with shortcut, aria-pressed, >=40px, menu icons', async () => {
    const info = await ev(`[...document.querySelectorAll('.ce-toolbar button')].map(b=>({id:b.id,svg:!!b.querySelector('svg.ce-icon path[d]'),label:b.getAttribute('aria-label'),title:b.title,text:b.textContent.trim(),w:b.offsetWidth,h:b.offsetHeight}))`);
    assert.equal(info.length, 11);
    for (const b of info) { assert.ok(b.svg && b.label && b.title && b.text === '', JSON.stringify(b)); assert.ok(b.w >= 40 && b.h >= 40, b.id); }
    assert.equal(info.find((b) => b.id === 'act-undo').label, 'Undo');
    assert.equal(info.find((b) => b.id === 'act-undo').title, 'Undo (Ctrl+Z)');
    assert.equal(await ev("document.querySelector('#tool-select').getAttribute('aria-pressed')"), 'true');
    await ev("document.querySelector('#tool-wire').click();true");
    assert.equal(await ev("document.querySelector('#tool-wire').getAttribute('aria-pressed')+document.querySelector('#tool-select').getAttribute('aria-pressed')"), 'truefalse');
    await ev("document.querySelector('#tool-select').click();true");
    assert.equal(await ev("document.querySelector('#run-op svg.ce-icon')!==null&&document.querySelector('#run-op').textContent.trim().length>0"), true);
    await ev(`${H}.view.svg.focus();true`); await key('F10', 'F10', 121, SHIFT);
    await wait(() => ev("!!document.querySelector('.eev-menu')"), 'menu');
    assert.equal(await ev("document.querySelectorAll('.eev-menu-item svg.eev-menu-icon').length===document.querySelectorAll('.eev-menu-item').length"), true);
    await key('Escape', 'Escape', 27);
  });
  // ---- Script Studio style shell: collapsible, resizable panels ----
  const rect = (sel) => ev(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2}})()`);
  const attr = (sel, a) => ev(`document.querySelector(${JSON.stringify(sel)}).getAttribute(${JSON.stringify(a)})`);
  const stored = () => ev("JSON.parse(localStorage.getItem('eevl-circuit-editor-layout')||'null')");
  const focusEl = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).focus();true`);
  const cols = () => ev("getComputedStyle(document.querySelector('#palette')).gridTemplateColumns.split(' ').length");
  await step('shell: regions, separators with ARIA, collapse buttons with icon + aria-expanded + translated name', async () => {
    for (const id of ['panel-components', 'panel-netlist', 'panel-op', 'panel-inspector']) assert.ok(await rect('#' + id), id);
    for (const id of ['split-left', 'split-right', 'split-netlist']) {
      assert.equal(await attr('#' + id, 'role'), 'separator');
      assert.equal(await attr('#' + id, 'tabindex'), '0');
      assert.ok(await attr('#' + id, 'aria-label'));
      assert.ok(Number(await attr('#' + id, 'aria-valuenow')) >= Number(await attr('#' + id, 'aria-valuemin')));
      assert.ok(Number(await attr('#' + id, 'aria-valuemax')) >= Number(await attr('#' + id, 'aria-valuenow')));
    }
    assert.equal(await attr('#split-left', 'aria-orientation'), 'vertical');
    assert.equal(await attr('#split-netlist', 'aria-orientation'), 'horizontal');
    const btns = await ev("[...document.querySelectorAll('.ce-collapse')].map(b=>({e:b.getAttribute('aria-expanded'),svg:!!b.querySelector('svg path[d]'),l:b.getAttribute('aria-label'),c:document.getElementById(b.getAttribute('aria-controls'))!==null}))");
    assert.equal(btns.length, 4);
    for (const b of btns) assert.ok(b.e === 'true' && b.svg && /^Collapse /.test(b.l) && b.c, JSON.stringify(b));
    assert.equal(await attr('#split-left', 'aria-label'), 'Components panel width');
  });
  await step('shell: components splitter resized by pointer drag; ARIA value and persistence follow', async () => {
    const before = (await rect('#panel-components')).w, sp = await rect('#split-left');
    await drag({x: sp.cx, y: sp.cy}, {x: sp.cx + 90, y: sp.cy});
    const after = (await rect('#panel-components')).w;
    assert.ok(Math.abs(after - before - 90) <= 2, `${before} -> ${after}`);
    assert.equal(Number(await attr('#split-left', 'aria-valuenow')), Math.round(after));
    assert.equal(Math.round((await stored()).sizes.left), Math.round(after));
    assert.ok((await rect('#canvas')).w > 300, 'canvas keeps flexing');
  });
  await step('shell: palette grid adapts its columns to the panel width', async () => {
    await focusEl('#split-left'); await key('End', 'End', 35);
    const wide = await cols(); await key('Home', 'Home', 36);
    const narrow = await cols();
    assert.ok(wide > narrow && narrow >= 1, `${narrow} vs ${wide}`);
    assert.equal(Math.round((await rect('#panel-components')).w), 150, 'Home = minimum width');
    assert.ok(await ev("document.querySelector('#palette').scrollWidth<=document.querySelector('#palette').clientWidth+1"), 'no horizontal overflow');
  });
  await step('shell: keyboard on splitters (arrows, Shift, Home/End); right dock sign is inverted; netlist height', async () => {
    await focusEl('#split-left'); await key('End', 'End', 35); await key('Home', 'Home', 36);
    const w0 = (await rect('#panel-components')).w;
    await key('ArrowRight', 'ArrowRight', 39); assert.equal(Math.round((await rect('#panel-components')).w - w0), 16);
    await key('ArrowRight', 'ArrowRight', 39, SHIFT); assert.equal(Math.round((await rect('#panel-components')).w - w0), 16 + 64);
    await key('ArrowLeft', 'ArrowLeft', 37); assert.equal(Math.round((await rect('#panel-components')).w - w0), 64);
    assert.equal(Number(await attr('#split-left', 'aria-valuenow')), Math.round(w0 + 64));
    await focusEl('#split-right'); const r0 = (await rect('#dock-right')).w;
    await key('ArrowLeft', 'ArrowLeft', 37); assert.equal(Math.round((await rect('#dock-right')).w - r0), 16, 'moving the bar left grows the right dock');
    await focusEl('#split-netlist'); const h0 = (await rect('#panel-netlist')).h;
    await key('ArrowDown', 'ArrowDown', 40); assert.equal(Math.round((await rect('#panel-netlist')).h - h0), 16);
    await key('Home', 'Home', 36); assert.equal(Math.round((await rect('#panel-netlist')).h), 70);
    const st = await stored(); assert.ok(st.sizes.left && st.sizes.right && st.sizes.netlist);
    await focusEl('#split-left'); await ev("document.querySelector('#split-left').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));true");
    assert.equal(Math.round((await rect('#panel-components')).w), 248, 'double click restores the default');
  });
  await step('shell: collapse and expand Components (rail) and the right panels', async () => {
    await ev("document.querySelector('#collapse-left').click();true");
    assert.equal(await attr('#collapse-left', 'aria-expanded'), 'false');
    assert.match(await attr('#collapse-left', 'aria-label'), /^Expand /);
    assert.equal(Math.round((await rect('#panel-components')).w), 44);
    assert.equal(await ev("getComputedStyle(document.querySelector('#palette-body')).display"), 'none');
    assert.equal(await ev("getComputedStyle(document.querySelector('#split-left')).display"), 'none');
    assert.equal((await stored()).collapsed.left, true);
    await ev("document.querySelector('#collapse-left').click();true");
    assert.equal(Math.round((await rect('#panel-components')).w), 248);
    for (const n of ['netlist', 'op']) {
      await ev(`document.querySelector('#collapse-${n}').click();true`);
      assert.equal(await attr('#collapse-' + n, 'aria-expanded'), 'false');
      assert.equal(await ev(`getComputedStyle(document.querySelector('#${n}-body')).display`), 'none');
    }
    assert.ok((await rect('#panel-netlist')).h < 60);
    await ev("document.querySelector('#collapse-op').click();document.querySelector('#collapse-netlist').click();true");
    assert.ok((await rect('#panel-netlist')).h > 60);
  });
  await step('shell: palette search filters by name and shows an empty-state message', async () => {
    await ev("(()=>{const i=document.querySelector('#palette-search');i.value='resis';i.dispatchEvent(new Event('input',{bubbles:true}))})()");
    assert.deepEqual(await ev("[...document.querySelectorAll('.ce-pal:not([hidden])')].map(b=>b.dataset.type)"), ['resistor']);
    await ev("(()=>{const i=document.querySelector('#palette-search');i.value='zzzz';i.dispatchEvent(new Event('input',{bubbles:true}))})()");
    assert.equal(await ev("document.querySelector('#palette-none').hidden"), false);
    await ev("(()=>{const i=document.querySelector('#palette-search');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}))})()");
    assert.ok(await ev("document.querySelectorAll('.ce-pal:not([hidden])').length") >= 7);
    assert.equal(await ev("document.querySelector('#palette-none').hidden"), true);
  });
  await step('shell: inspector lives in the right dock; context menu expands and focuses it; closing returns focus to the canvas', async () => {
    assert.equal(await ev("document.querySelector('.eev-inspector').parentElement.id"), 'inspector-body');
    assert.equal(await ev("document.querySelector('#inspector-empty').hidden"), false);
    await ev("document.querySelector('#collapse-inspector').click();true");
    assert.equal(await ev("getComputedStyle(document.querySelector('#inspector-body')).display"), 'none');
    const r = await ev(`${H}.doc.getComponent('R1').position`);
    await click(await client(r.x + 20, r.y + 10), {button: 'right', buttons: 2});
    await wait(() => ev("!!document.querySelector('.eev-menu')"), 'menu');
    await ev("document.querySelector('.eev-menu-item[data-action=params]').click();true");
    await wait(() => ev("!!document.querySelector('.eev-inspector:not([hidden]) input[data-param=value]')"), 'inspector');
    assert.equal(await attr('#collapse-inspector', 'aria-expanded'), 'true');
    assert.equal(await ev("document.activeElement.matches('#inspector-body input')"), true, 'parameter field focused');
    assert.equal(await ev("document.querySelector('#inspector-empty').hidden"), true);
    const ib = await rect('.eev-inspector'), cv = await rect('#canvas'), dk = await rect('#dock-right');
    assert.ok(ib.x >= dk.x && ib.x + ib.w <= dk.x + dk.w + 1, 'inside right dock');
    assert.ok(ib.x >= cv.x + cv.w - 1, 'not floating over the canvas');
    await ev("document.querySelector('.eev-inspector button[type=button]').click();true");
    assert.equal(await ev("document.activeElement.classList.contains('eev-svg')"), true);
    assert.equal(await ev("document.querySelector('#inspector-empty').hidden"), false);
  });
  await step('shell: sizes and collapsed state persist across reload', async () => {
    await focusEl('#split-left'); await key('End', 'End', 35); await key('ArrowLeft', 'ArrowLeft', 37, SHIFT);
    const w = Math.round((await rect('#panel-components')).w);
    await focusEl('#split-right'); await key('Home', 'Home', 36);
    const rw = Math.round((await rect('#dock-right')).w);
    await ev("document.querySelector('#collapse-op').click();true");
    await cdp('Page.reload'); await sleep(200);
    await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'page ready after reload');
    assert.equal(Math.round((await rect('#panel-components')).w), w);
    assert.equal(Math.round((await rect('#dock-right')).w), rw);
    assert.equal(await attr('#collapse-op', 'aria-expanded'), 'false');
    assert.equal(await attr('#collapse-left', 'aria-expanded'), 'true');
    assert.equal(Number(await attr('#split-left', 'aria-valuenow')), w);
    await ev("document.querySelector('#collapse-op').click();true");
    await ev("document.querySelector('#collapse-left').click();true");
    await cdp('Page.reload'); await sleep(200);
    await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'page ready after reload 2');
    assert.equal(Math.round((await rect('#panel-components')).w), 44, 'collapsed Components rail persists');
    await ev("document.querySelector('#collapse-left').click();true");
    // damaged storage falls back to defaults without errors
    await ev("localStorage.setItem('eevl-circuit-editor-layout','{broken');true");
    await cdp('Page.reload'); await sleep(200);
    await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'page ready after bad storage');
    assert.equal(Math.round((await rect('#panel-components')).w), 248);
  });
  await step('shell: narrow width (600px) stacks the panels, hides splitters, no horizontal overflow, panels still collapse', async () => {
    await cdp('Emulation.setDeviceMetricsOverride', {width: 600, height: 900, deviceScaleFactor: 1, mobile: false});
    await sleep(150);
    assert.equal(await ev("getComputedStyle(document.querySelector('#split-left')).display"), 'none');
    assert.ok(await ev("document.documentElement.scrollWidth<=window.innerWidth+1"), 'no horizontal overflow');
    const c = await rect('#canvas'), p = await rect('#panel-components'), d = await rect('#dock-right');
    assert.ok(c.y < p.y && p.y < d.y, 'canvas, components, right panels in this order');
    assert.ok(c.w > 400 && p.w > 400 && d.w > 400);
    await ev("document.querySelector('#collapse-left').click();true");
    assert.ok((await rect('#panel-components')).h < 70 && (await rect('#panel-components')).w > 400, 'collapses to its title bar, not a rail');
    await ev("document.querySelector('#collapse-left').click();true");
    await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
    await sleep(150);
  });
  await step('no console errors, no CSP violations', async () => { assert.deepEqual(consoleErrors, []); });

  // ---- screenshots ----
  const shot = async (path) => { const r = await cdp('Page.captureScreenshot', {format: 'png'}); await writeFile(path, Buffer.from(r.data, 'base64')); };
  if (arg('screenshot')) {
    await ev(`${H}.stack.undo();${H}.stack.undo();true`);
    await ev("(()=>{const c=document.querySelector('#show-visual');c.checked=false;c.dispatchEvent(new Event('change'));})()");
    await ev(`${H}.loadExample();${H}.view.fit();true`);
    await ev(`${H}.view.selectComponents(['R2']);true`);
    if (arg('screenshot2')) await shot(arg('screenshot2'));
    await ev(`${H}.view.editParams('R2');document.querySelector('#run-op').click();true`);
    await sleep(150);
    await shot(arg('screenshot'));
    if (arg('screenshot-narrow')) {
      await cdp('Emulation.setDeviceMetricsOverride', {width: 480, height: 1100, deviceScaleFactor: 1, mobile: false});
      await sleep(200);
      await ev(`${H}.view.fit();true`); await sleep(100);
      await shot(arg('screenshot-narrow'));
    }
  }
  failed = results.some(([ok]) => !ok);
  console.log(`Browser: ${(await json('/json/version')).Browser}; ${results.filter(([ok]) => ok).length}/${results.length} passed`);
} catch (e) { failed = true; console.error(e); }
finally { socket?.close(); child.kill(); server.close(); await sleep(200); await rm(profile, {recursive: true, force: true}).catch(() => {}); }
process.exit(failed ? 1 : 0);
