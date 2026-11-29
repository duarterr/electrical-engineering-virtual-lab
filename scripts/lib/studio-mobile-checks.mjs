// Verificações da interface compacta do Script Studio (celular 390x844 com toque e desktop 1366x768) em Chrome real,
// usadas por scripts/check-script-studio-browser.mjs (--only-mobile). Ferramenta de desenvolvimento; fora de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = { Enter: { code: 'Enter', vk: 13, text: '\r' }, Escape: { code: 'Escape', vk: 27 }, ArrowDown: { code: 'ArrowDown', vk: 40 }, Space: { code: 'Space', vk: 32, text: ' ' } };

export async function runMobileChecks({ cdp, events, base }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, (e && e.message) || e); } };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 8000) => {
    const t0 = Date.now();
    for (;;) {
      let v; try { v = await ev(expr); } catch { v = false; }
      if (v) return v;
      if (Date.now() - t0 > ms) return false;
      await sleep(100);
    }
  };
  const key = async (name) => {
    const k = KEYS[name];
    const p = { key: name === 'Space' ? ' ' : name, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...p, ...(k.text ? { text: k.text } : {}) });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
    await sleep(80);
  };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const CODE = Array.from({ length: 60 }, (_, i) => `x${i} = ${i} + 1;`).join('\n');
  let scriptId = null;
  const open = async ({ mobile, lang = 'pt-BR', theme = 'light' }) => {
    await cdp('Emulation.setDeviceMetricsOverride', mobile ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await cdp('Storage.clearDataForOrigin', { origin: base, storageTypes: 'indexeddb,local_storage' });
    if (scriptId) await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
    ({ identifier: scriptId } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','${theme}');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI);});` }));
    events.length = 0;
    await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
    const ok = await waitFor(`document.body.dataset.ready === '1' && !!(${SH} && ${SH}.querySelector('.cm-content'))`, 20000);
    if (!ok) throw new Error('a página não montou');
  };
  const setDoc = (text, anchor = 0) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js'); const v = EditorView.findFromDOM(${SH}.querySelector('.cm-editor'));
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(text)} }, selection: { anchor: ${anchor} } }); return true; })()`);
  // Botões visíveis (com caixa) dentro de um seletor, com retângulo.
  const visibleButtons = (scope) => ev(`[...document.querySelectorAll('${scope} .s-btn, ${scope} button')].filter((b) => { const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden'; }).map((b) => { const r = b.getBoundingClientRect(); return { id: b.id, top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })`);
  const focusId = () => ev('document.activeElement && document.activeElement.id');
  const nearEq = (a, b) => Math.abs(a - b) < 3;

  // ---------------- celular ----------------
  let mobileOk = true;
  try { await open({ mobile: true }); } catch (e) { record('celular: a página monta', false, e.message); mobileOk = false; }
  if (mobileOk) {
    await setDoc(CODE);
    await sleep(300);
    await test('celular: sem violações da CSP, sem erros de página e sem rolagem horizontal', async () => {
      const csp = await ev('window.__csp');
      const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
      const w = await ev('[document.documentElement.scrollWidth, document.documentElement.clientWidth]');
      if (csp.length) return `CSP: ${JSON.stringify(csp)}`;
      if (errs.length) return `erros: ${errs.map((e) => e.params.entry?.text || e.params.exceptionDetails?.text).join('; ')}`;
      return w[0] <= w[1] ? true : `rolagem horizontal ${w}`;
    });
    await test('celular: a barra principal cabe em no máximo 2 linhas (ociosa: 1) e o seletor de idioma não ocupa linha própria', async () => {
      const bs = await visibleButtons('.s-top');
      const rows = new Set(bs.map((b) => b.top)).size;
      const lang = await ev("(() => { const r = document.getElementById('language').getBoundingClientRect(); return r.width * r.height; })()");
      if (rows > 2) return `${rows} linhas`;
      if (rows !== 1) return `ociosa deveria ter 1 linha, tem ${rows}`;
      return lang === 0 ? true : 'o seletor de idioma está visível fora do menu';
    });
    await test('celular: o editor ocupa ≥ 40% da altura e mostra ≥ 14 linhas (antes: 7)', async () => {
      const m = await ev(`(() => { const sc = ${SH}.querySelector('.cm-scroller'); const r = sc.getBoundingClientRect(); const vis = [...${SH}.querySelectorAll('.cm-line')].filter((l) => { const b = l.getBoundingClientRect(); return b.top >= r.top - 1 && b.bottom <= r.bottom + 1; }).length; return { frac: r.height / innerHeight, vis }; })()`);
      return m.frac >= 0.4 && m.vis >= 14 ? true : JSON.stringify(m);
    });
    await test('celular: botões visíveis das barras com alvo de toque ≥ 44 px', async () => {
      const bs = (await visibleButtons('.s-top')).concat(await visibleButtons('.s-editor-head'), await visibleButtons('.s-nav'));
      const small = bs.filter((b) => b.w < 43.5 || b.h < 43.5);
      return small.length ? JSON.stringify(small) : true;
    });
    await test('celular: Pausar/Continuar/Passos ocultos quando ocioso', () => ev("document.getElementById('dbg-bar').hidden && ['pause','continue','step-over','step-into','step-out'].every((i) => document.getElementById(i).getBoundingClientRect().width === 0)"));
    await test('celular: com a depuração pausada os botões de depuração aparecem (≤ 2 linhas) e voltam a sumir ao parar', async () => {
      await setDoc('a = 1;\nb = 2;\nc = a + b;\n', 0);
      await ev("document.getElementById('bp-toggle').click(), document.getElementById('run').click(), true");
      if (!(await waitFor("!document.getElementById('continue').disabled", 10000))) return 'não pausou';
      const bs = await visibleButtons('.s-top');
      const ids = bs.map((b) => b.id);
      const rows = new Set(bs.map((b) => b.top)).size;
      const need = ['pause', 'continue', 'step-over', 'step-into', 'step-out'].filter((i) => !ids.includes(i));
      const w = await ev('[document.documentElement.scrollWidth, document.documentElement.clientWidth]');
      if (need.length) return `ocultos: ${need}`;
      if (rows > 2) return `${rows} linhas`;
      if (w[0] > w[1]) return `rolagem horizontal ${w}`;
      await ev("document.getElementById('stop').click(), true");
      return (await waitFor("document.getElementById('dbg-bar').hidden", 5000)) ? true : 'a barra de depuração não sumiu';
    });
    await test('celular: menu de configurações abre/fecha pelo teclado (aria-haspopup/expanded, foco volta ao botão)', async () => {
      const a = await ev("(() => { const b = document.getElementById('settings-btn'); return [b.getAttribute('aria-haspopup'), b.getAttribute('aria-expanded'), b.getBoundingClientRect().width > 0]; })()");
      if (!a[0] || a[1] !== 'false' || !a[2]) return `estado inicial ${a}`;
      await ev("document.getElementById('settings-btn').focus(), true");
      await key('Enter');
      const open = await ev("document.getElementById('settings-btn').getAttribute('aria-expanded') === 'true' && document.activeElement.id === 'language' && document.getElementById('language').getBoundingClientRect().width > 0");
      if (!open) return 'não abriu / foco não entrou no menu';
      const inView = await ev("(() => { const r = document.getElementById('settings-pop').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()");
      await key('Escape');
      const closed = await ev("document.getElementById('settings-btn').getAttribute('aria-expanded') === 'false' && document.activeElement.id === 'settings-btn' && document.getElementById('language').getBoundingClientRect().width === 0");
      return inView && closed ? true : `dentro da tela=${inView} fechou=${closed}`;
    });
    await test('celular: menu de arquivos (setas, Esc, comando fecha o menu e age)', async () => {
      await ev("document.getElementById('files-menu-btn').focus(), true");
      await key('Space');
      if (!(await ev("document.getElementById('files-menu-btn').getAttribute('aria-expanded') === 'true' && document.activeElement.id === 'file-new' && document.getElementById('files-pop').getAttribute('role') === 'menu'"))) return 'não abriu com o foco no primeiro item';
      await key('ArrowDown');
      if ((await focusId()) !== 'file-open') return `seta para baixo foi para ${await focusId()}`;
      await key('Escape');
      if (!(await ev("document.getElementById('files-menu-btn').getAttribute('aria-expanded') === 'false' && document.activeElement.id === 'files-menu-btn'"))) return 'Esc não devolveu o foco';
      const before = await ev("document.querySelectorAll('#filetabs .s-ftab').length");
      await ev("document.getElementById('files-menu-btn').click(), true");
      await ev("document.getElementById('file-new').click(), true");
      const after = await waitFor(`document.querySelectorAll('#filetabs .s-ftab').length === ${before + 1}`, 3000);
      return after && (await ev("document.getElementById('files-menu-btn').getAttribute('aria-expanded') === 'false'")) ? true : 'Novo não criou a aba ou o menu ficou aberto';
    });
    await test('celular: aviso temporário (aria-live) para "Nada a realinhar" e some sozinho', async () => {
      await setDoc('x = 1;\n');
      await ev("document.getElementById('fmt-indent').click(), true");
      const shown = await waitFor("(() => { const e = document.getElementById('files-status'); return /\\S/.test(e.textContent) && getComputedStyle(e).display !== 'none' && e.getAttribute('role') === 'status' && getComputedStyle(e.parentElement).position === 'fixed'; })()", 3000);
      if (!shown) return 'aviso não apareceu';
      const gone = await waitFor("getComputedStyle(document.getElementById('files-status')).display === 'none'", 7000);
      return gone ? true : 'o aviso não sumiu';
    });
    for (const [lang, theme] of [['en', 'dark'], ['es', 'light'], ['pt-BR', 'dark']]) {
      await test(`celular ${lang}/${theme}: botões com nome acessível e dica, contraste ≥ 4,5:1, sem rolagem horizontal`, async () => {
        await open({ mobile: true, lang, theme });
        const r = await ev(`(() => {
          const lum = (c) => { const m = c.match(/[\\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
          const bad = []; let n = 0;
          for (const b of document.querySelectorAll('.s-top button, .s-editor-head button, .s-menu-pop button')) {
            n++;
            const name = (b.getAttribute('aria-label') || b.textContent || '').trim();
            if (!name) bad.push(b.id + ':sem nome');
            if (b.dataset.mTip && !b.dataset.tip) bad.push(b.id + ':sem dica');
            if (b.disabled || b.getBoundingClientRect().width === 0) continue;
            const cs = getComputedStyle(b); let bg = cs.backgroundColor, p = b;
            while (/rgba\\(.*, 0\\)|transparent/.test(bg) && p.parentElement) { p = p.parentElement; bg = getComputedStyle(p).backgroundColor; }
            const L1 = lum(cs.color), L2 = lum(bg); const cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
            if (cr < 4.5) bad.push(b.id + ':contraste ' + cr.toFixed(2));
          }
          return { n, bad, over: document.documentElement.scrollWidth > document.documentElement.clientWidth, lang: document.documentElement.lang, title: document.title };
        })()`);
        if (/fase|phase/i.test(r.title)) return `título com fase: ${r.title}`;
        return r.bad.length || r.over || r.lang !== lang ? JSON.stringify(r) : true;
      });
    }
  }

  // ---------------- desktop ----------------
  let deskOk = true;
  try { await open({ mobile: false }); } catch (e) { record('desktop: a página monta', false, e.message); deskOk = false; }
  if (deskOk) {
    await test('desktop: barra principal numa linha, idioma visível sem menu, menus de celular ocultos', async () => {
      const bs = await visibleButtons('.s-top');
      const rows = new Set(bs.map((b) => b.top)).size;
      const info = await ev("({ lang: document.getElementById('language').getBoundingClientRect().width > 0, menu: document.getElementById('settings-btn').getBoundingClientRect().width > 0, files: document.getElementById('files-menu-btn').getBoundingClientRect().width > 0, fileNew: document.getElementById('file-new').getBoundingClientRect().width > 0, dbg: document.getElementById('dbg-bar').hidden })");
      return rows === 1 && info.lang && !info.menu && !info.files && info.fileNew && info.dbg ? true : JSON.stringify({ rows, ...info });
    });
    await test('desktop: Run e Fast Run com ícone e texto; ícone nos demais', async () => {
      const r = await ev("(() => { const w = (id) => document.getElementById(id).getBoundingClientRect().width; const svg = (id) => !!document.querySelector('#' + id + ' svg use'); return { run: w('run'), fast: w('fast-run'), sel: w('run-selection'), svgs: ['run','fast-run','run-section','run-selection','stop','bp-toggle','file-save','fmt-indent'].every(svg) }; })()");
      return r.svgs && r.run > 70 && r.fast > 90 && r.sel < 50 ? true : JSON.stringify(r);
    });
  }
  await cdp('Emulation.clearDeviceMetricsOverride');
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  return results;
}
