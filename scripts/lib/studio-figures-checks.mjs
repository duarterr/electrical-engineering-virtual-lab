// Verificações do painel Figuras do Script Studio em Chrome real (Chrome DevTools Protocol), usadas por
// scripts/check-script-studio-browser.mjs. Abre experiments/script-studio/index.html (CSP por <meta>), roda scripts pelos botões
// Run e Fast Run e confere o SVG do Plotly, a CSP, a exportação PNG, o datatip por hover e por clique e o zoom.
// Ferramenta de desenvolvimento; não faz parte de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SCRIPT = `t = 0:0.05:1;
subplot(2, 1, 1);
plot(t, sin(2*pi*t), '-b', 'LineWidth', 2);
hold('on');
plot(t, cos(2*pi*t), '--r');
title('Seno e cosseno'); xlabel('t'); ylabel('v'); grid('on');
legend('seno', 'cosseno');
subplot(2, 1, 2);
stem(0:4, [1 3 2 5 4]);
`;

export async function runFigureChecks({ cdp, events, base, lang = 'en', theme = 'light' }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, (e && e.message) || e); } };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 15000) => {
    const t0 = Date.now();
    for (;;) {
      let v; try { v = await ev(expr); } catch { v = false; }
      if (v) return v;
      if (Date.now() - t0 > ms) return false;
      await sleep(100);
    }
  };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const setDoc = (text) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js');
    const view = EditorView.findFromDOM(${SH}.querySelector('.cm-editor'));
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(text)} } }); return true; })()`);
  const runWith = async (button) => {
    await ev("document.getElementById('console').textContent = ''; true");
    await ev(`document.getElementById('${button}').click(), true`);
    return waitFor("!document.getElementById('run').disabled && /\\S/.test(document.getElementById('st-state').textContent)", 20000);
  };
  const plotInfo = () => ev(`(() => { const d = document.querySelector('#panel-figures .s-fig-plot:not([hidden])'); if (!d) return null;
    return { svgs: d.querySelectorAll('svg.main-svg').length, traces: d.querySelectorAll('.scatterlayer .trace').length, lines: d.querySelectorAll('.scatterlayer .trace .lines path').length,
      xy: d.querySelectorAll('.cartesianlayer .subplot').length, legend: d.querySelectorAll('.legend .traces').length, modebar: d.querySelectorAll('.modebar-btn').length,
      title: Array.from(d.querySelectorAll('.infolayer .annotation-text')).map((n) => n.textContent) }; })()`);
  const point = (axes, k, j) => ev(`(() => { const d = document.querySelector('#panel-figures .s-fig-plot:not([hidden])'); const t = d.data.filter((q) => q.meta && q.meta.axes === ${axes})[${k}];
    const n = ${axes} === 0 ? '' : String(${axes} + 1); const xa = d._fullLayout['xaxis' + n]; const ya = d._fullLayout['yaxis' + n]; const r = d.getBoundingClientRect();
    return { x: r.left + xa._offset + xa.l2p(t.x[${j}]), y: r.top + ya._offset + ya.l2p(t.y[${j}]), vx: t.x[${j}], vy: t.y[${j}] }; })()`);
  const mouse = async (type, x, y, extra = {}) => { await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra }); await sleep(120); };

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','${theme}');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI+' '+(e.sample||''));});` });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  events.length = 0;
  await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
  const mounted = await waitFor(`!!(${SH} && ${SH}.querySelector('.cm-content')) && !!document.getElementById('panel-figures')`, 20000);
  record('página com editor e painel Figuras montados', !!mounted);
  if (!mounted) return results;
  await setDoc(SCRIPT);

  for (const [mode, button] of [['Run', 'run'], ['Fast Run', 'fast-run']]) {
    await runWith(button);
    const ok = await waitFor("!!document.querySelector('#panel-figures .s-fig-plot:not([hidden]) svg.main-svg')", 20000);
    await test(`${mode}: SVG do Plotly no DOM (dois subplots, legenda, barra de ferramentas)`, async () => {
      if (!ok) return `sem SVG; ${JSON.stringify(await ev('({ e: window.__figs.state.errors, s: window.__figs.snapshot().figures.length, c: document.getElementById("console").textContent.slice(0, 300), st: document.getElementById("st-state").textContent })'))}`;
      await sleep(300);
      const p = await plotInfo();
      if (!(p.svgs >= 1 && p.xy === 2 && p.lines >= 3 && p.legend >= 1 && p.modebar >= 4)) return JSON.stringify(p);
      if (!p.title.includes('Seno e cosseno')) return `título ausente: ${JSON.stringify(p.title)}`;
      return true;
    });
    await test(`${mode}: aba Figura 1 e nenhuma WebGL`, () => ev("document.querySelectorAll('#panel-figures .s-fig-tab').length === 1 && !document.querySelector('#panel-figures canvas.gl-canvas')"));
  }

  await test('zero violações de CSP e zero erros do navegador', async () => {
    const csp = await ev('window.__csp');
    const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
    if (csp.length || errs.length) return `CSP: ${JSON.stringify(csp)}; erros: ${errs.map((e) => e.params.entry?.text || e.params.exceptionDetails?.text).join(' | ')}`;
    return true;
  });

  await test('hover mostra o valor (datatip do Plotly)', async () => {
    const p = await point(0, 0, 10);
    await mouse('mouseMoved', p.x - 40, p.y - 40);
    await mouse('mouseMoved', p.x, p.y);
    const txt = await waitFor("(() => { const h = document.querySelector('#panel-figures .hoverlayer .hovertext'); return h ? h.textContent : ''; })()", 4000);
    return /0[.,]5/.test(txt || '') ? true : `hovertext: ${txt}`;
  });

  await test('clique fixa um datatip (anotação) e clicar nele o remove', async () => {
    const p = await point(0, 0, 10);
    await mouse('mouseMoved', p.x, p.y);
    await mouse('mousePressed', p.x, p.y); await mouse('mouseReleased', p.x, p.y);
    const n1 = await waitFor("document.querySelectorAll('#panel-figures .annotation[data-index]').length >= 1 && document.querySelectorAll('#panel-figures .annotation-text').length", 4000);
    const snap = await ev("window.__figs.snapshot().figures[0].pins.length");
    if (snap !== 1 || !n1) return `pins=${snap}`;
    const a = await ev("(() => { const t = Array.from(document.querySelectorAll('#panel-figures .annotation')).find((n) => /x = /.test(n.textContent)); if (!t) return null; const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
    if (!a) return 'anotação do datatip não encontrada';
    await mouse('mousePressed', a.x, a.y); await mouse('mouseReleased', a.x, a.y);
    return (await waitFor("window.__figs.snapshot().figures[0].pins.length === 0", 4000)) ? true : 'o datatip não saiu ao clicar';
  });

  await test('Esc remove os datatips fixos', async () => {
    const p = await point(0, 1, 5);
    await mouse('mouseMoved', p.x, p.y);
    await mouse('mousePressed', p.x, p.y); await mouse('mouseReleased', p.x, p.y);
    if (!(await waitFor("window.__figs.snapshot().figures[0].pins.length === 1", 3000))) return 'datatip não fixado';
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    return (await waitFor("window.__figs.snapshot().figures[0].pins.length === 0", 3000)) ? true : 'Esc não removeu';
  });

  await test('zoom: caixa arrastada muda o intervalo e "Restaurar escala" volta', async () => {
    const before = await ev("document.querySelector('#panel-figures .s-fig-plot:not([hidden])')._fullLayout.xaxis.range.slice()");
    const a = await point(0, 0, 4); const b = await point(0, 0, 14);
    const ym = (a.y + b.y) / 2; const y0 = ym - 25; const y1 = ym + 25;
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: y0, button: 'none', buttons: 0 });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: a.x, y: y0, button: 'left', buttons: 1, clickCount: 1 });
    for (let k = 1; k <= 6; k++) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + ((b.x - a.x) * k) / 6, y: y0 + ((y1 - y0) * k) / 6, button: 'left', buttons: 1 }); await sleep(30); }
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: y1, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(500);
    const after = await ev("document.querySelector('#panel-figures .s-fig-plot:not([hidden])')._fullLayout.xaxis.range.slice()");
    if (!(after[1] - after[0] < (before[1] - before[0]) * 0.7)) return `zoom não aplicado: ${before} -> ${after}; dragmode=${await ev("document.querySelector(\".s-fig-plot:not([hidden])\")._fullLayout.dragmode")}; a=${JSON.stringify(a)} b=${JSON.stringify(b)} plot=${JSON.stringify(await ev("(() => { const l = document.querySelector(\".s-fig-plot:not([hidden])\")._fullLayout; return [l.xaxis._offset, l.xaxis._length, l.yaxis._offset, l.yaxis._length, document.querySelector(\".s-fig-plot:not([hidden])\").getBoundingClientRect().top]; })()"))}`;
    await ev("document.querySelector('#panel-figures .modebar-btn[data-title=\"Reset axes\"], #panel-figures .modebar-btn[data-title=\"Restore scale\"], #panel-figures .modebar-btn[data-attr=\"zoom\"][data-val=\"reset\"]').click(), true");
    await sleep(500);
    const reset = await ev("document.querySelector('#panel-figures .s-fig-plot:not([hidden])')._fullLayout.xaxis.range.slice()");
    return Math.abs(reset[1] - reset[0] - (before[1] - before[0])) < 1e-6 ? true : `reset: ${before} -> ${reset}`;
  });

  await test('exportar PNG gera data URL PNG', async () => {
    const r = await ev("window.__figs.exportPng().then((u) => ({ prefix: u.slice(0, 22), len: u.length }))");
    return r.prefix === 'data:image/png;base64,' && r.len > 2000 ? true : JSON.stringify(r);
  });

  await test('tema escuro redesenha com as cores do tema', async () => {
    await ev("document.documentElement.dataset.theme = 'dark'; true");
    await sleep(900);
    const c = await ev("getComputedStyle(document.querySelector('#panel-figures .s-fig-plot:not([hidden]) .main-svg')).backgroundColor || ''");
    const stroke = await ev("getComputedStyle(document.querySelector('#panel-figures .s-fig-plot:not([hidden]) .xtick text')).fill");
    await ev("document.documentElement.dataset.theme = 'light'; true");
    return /231, 240, 245|#e7f0f5/i.test(stroke) ? true : `texto claro do tema escuro esperado, obtido ${stroke} (${c})`;
  });

  await test('idioma: rótulos do painel e dicas da barra do Plotly em pt-BR', async () => {
    await ev("document.documentElement.lang = 'pt-BR'; true");
    await sleep(900);
    const r = await ev("({ btn: document.getElementById('fig-export').textContent, tab: document.querySelector('#panel-figures .s-fig-tab').textContent, tip: document.querySelector('#panel-figures .modebar-btn').getAttribute('data-title') })");
    await ev("document.documentElement.lang = '" + lang + "'; true");
    return r.btn === 'Exportar PNG' && r.tab === 'Figura 1' && /\S/.test(r.tip) ? true : JSON.stringify(r);
  });
  return results;
}
