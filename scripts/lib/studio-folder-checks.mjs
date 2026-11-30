// Verificações da lista de arquivos da pasta do computador do Script Studio (menu de contexto, renomear/excluir no disco, efeitos
// nas abas, atualização automática) em Chrome real. O File System Access é SIMULADO na página (pasta em memória com
// entries, getFileHandle, removeEntry, resolve, createWritable e, opcionalmente, move). Chamado por check-script-studio-browser.mjs
// (--only-files). Ferramenta de desenvolvimento; não faz parte de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FAKE_FSA = `(() => {
  class H { constructor(dir, name, data) { this.kind = 'file'; this.name = name; this.dir = dir; this.data = data; }
    async getFile() { return new File([this.data], this.name, { type: 'text/plain' }); }
    async createWritable() { const h = this; let buf = ''; return { async write(x) { buf += typeof x === 'string' ? x : await x.text(); }, async close() { h.data = buf; }, async abort() {} }; }
    async isSameEntry(o) { return o === this; } }
  class D { constructor(name) { this.kind = 'directory'; this.name = name; this.map = new Map(); }
    async *entries() { for (const [n, h] of [...this.map]) yield [n, h]; }
    async getFileHandle(n, o) { if (!this.map.has(n)) { if (!(o && o.create)) throw new DOMException('x', 'NotFoundError'); this.map.set(n, new H(this, n, '')); } return this.map.get(n); }
    async removeEntry(n) { if (!this.map.delete(n)) throw new DOMException('x', 'NotFoundError'); }
    async resolve(h) { return h.dir === this && this.map.get(h.name) === h ? [h.name] : null; }
    put(n, data) { const h = new H(this, n, data); this.map.set(n, h); return h; } }
  const dir = new D('proj'), other = new D('fora');
  dir.put('a.evls', 'a = 1;\\n'); dir.put('b.m', 'b = 2;\\n'); dir.put('notas.pdf', '%PDF');
  window.__dir = dir; window.__other = other; window.__saveTo = 'dir'; window.__saveName = 'novo.evls'; window.__log = [];
  window.__useMove = (on) => { if (on) H.prototype.move = async function (n) { if (this.dir.map.has(n)) throw new DOMException('x', 'InvalidModificationError'); this.dir.map.delete(this.name); this.name = n; this.dir.map.set(n, this); window.__log.push('move'); }; else delete H.prototype.move; };
  window.__useMove(true);
  window.__files = (d) => [...(d || dir).map.keys()];
  Object.defineProperty(window, 'showDirectoryPicker', { value: async () => dir, configurable: true, writable: true });
  Object.defineProperty(window, 'showSaveFilePicker', { value: async () => { const d = window.__saveTo === 'dir' ? dir : other; return d.put(window.__saveName, ''); }, configurable: true, writable: true });
  Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true, writable: true });
})();`;

export async function runFolderChecks({ cdp, events, base, shot }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, (e && e.message) || e); } };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 6000) => {
    const t0 = Date.now();
    for (;;) { let v; try { v = await ev(expr); } catch { v = false; } if (v) return v; if (Date.now() - t0 > ms) return false; await sleep(80); }
  };
  const diskNames = () => ev("[...document.querySelectorAll('#folder-disk li')].map((l) => l.textContent.replace('●', '').trim())");
  const tabs = () => ev("[...document.querySelectorAll('#filetabs .s-ftab')].map((t) => ({ name: t.querySelector('.s-ftab-name').textContent, sel: t.getAttribute('aria-selected') === 'true', mod: !!t.querySelector('.s-ftab-mod') }))");
  const status = () => ev("document.getElementById('files-status').textContent");
  const ctx = (sel) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'sem elemento'; const r = el.getBoundingClientRect(); const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 5, button: 2 }); el.dispatchEvent(e); return e.defaultPrevented; })()`);
  const menu = () => ev("(() => { const m = document.querySelector('.s-ctx'); return m ? { title: m.querySelector('.s-ctx-title')?.textContent, items: [...m.querySelectorAll('[role=menuitem]')].map((i) => ({ id: i.dataset.id, label: i.querySelector('.s-ctx-label')?.textContent, dis: i.getAttribute('aria-disabled') === 'true' })) } : null; })()");
  const pick = (id) => ev(`document.querySelector('.s-ctx [data-id=${JSON.stringify(id).slice(1, -1)}]').click(), true`);
  const rowSel = (name) => `#folder-disk button[data-name="${name}"]`;

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','light');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI);});
    window.__confirm=true;window.__prompt=null;window.__asked=[];window.confirm=function(m){window.__asked.push(m);return window.__confirm;};window.prompt=function(m,d){return window.__prompt===null?d:window.__prompt;};${FAKE_FSA}` });
  events.length = 0;
  const url = `${base}/experiments/script-studio/index.html`;
  await cdp('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'indexeddb,local_storage' });
  await cdp('Page.navigate', { url });
  if (!(await waitFor("document.body.dataset.ready === '1'", 20000))) { record('pasta: a página monta', false, 'não montou'); return results; }

  await test('Abrir pasta lista os arquivos; o que o Studio não abre aparece sem menu', async () => {
    await ev("document.getElementById('folder-pick').click(), true");
    if (!(await waitFor("document.querySelectorAll('#folder-disk li').length === 3"))) return JSON.stringify(await diskNames());
    const pdf = await ev("(() => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector('#folder-disk .s-fitem-other').dispatchEvent(e); return [e.defaultPrevented, !!document.querySelector('.s-ctx')]; })()");
    return pdf[0] === false && pdf[1] === false ? true : JSON.stringify(pdf);
  });

  await test('botão direito num arquivo: título = nome; Abrir, Renomear…, Duplicar, separador, Excluir do disco…', async () => {
    const prevented = await ctx(rowSel('a.evls'));
    const m = await menu();
    const sep = await ev("!!document.querySelector('.s-ctx [role=separator]')");
    if (shot) await shot('menu-pasta-disco');
    const ok = prevented === true && m && m.title === 'a.evls' && m.items.map((i) => i.label).join('|') === 'Abrir|Renomear…|Duplicar|Excluir do disco…' && sep;
    return ok ? true : JSON.stringify({ prevented, m, sep });
  });

  await test('Abrir (menu) abre o arquivo numa aba ligada à pasta; Esc volta o foco ao item', async () => {
    await pick('open');
    if (!(await waitFor("[...document.querySelectorAll('#filetabs .s-ftab-name')].some((n) => n.textContent === 'a.evls')"))) return 'aba não abriu';
    await ctx(rowSel('b.m')); for (const type of ['rawKeyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(150);
    const f = await ev("document.activeElement && document.activeElement.dataset.name");
    const cur = await ev(`document.querySelector(${JSON.stringify(rowSel('a.evls'))}).getAttribute('aria-current')`);
    return f === 'b.m' && cur === 'true' ? true : JSON.stringify({ f: String(f), cur });
  });

  await test('Renomear no disco com move(): arquivo e aba aberta passam ao novo nome, sem virar modificada', async () => {
    await ev("window.__prompt = 'zeta', window.__log = [], true");
    await ctx(rowSel('a.evls')); await pick('rename');
    if (!(await waitFor("window.__files().includes('zeta.evls')"))) return JSON.stringify(await ev('window.__files()'));
    await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('zeta.evls'))");
    const t = await tabs();
    const files = await ev('window.__files()');
    const log = await ev('window.__log');
    const cur = await ev(`document.querySelector(${JSON.stringify(rowSel('zeta.evls'))}).getAttribute('aria-current')`);
    const ok = !files.includes('a.evls') && log.join() === 'move' && t.some((x) => x.name === 'zeta.evls' && x.sel && !x.mod) && cur === 'true' && /zeta/.test(await status());
    return ok ? true : JSON.stringify({ files, log, t, cur });
  });

  await test('Renomear sem move() (cópia + removeEntry) preserva o conteúdo e atualiza a aba', async () => {
    await ev("window.__useMove(false), window.__prompt = 'copia', window.__log = [], true");
    await ctx(rowSel('zeta.evls')); await pick('rename');
    if (!(await waitFor("window.__files().includes('copia.evls')"))) return JSON.stringify(await ev('window.__files()'));
    const files = await ev('window.__files()');
    const data = await ev("window.__dir.map.get('copia.evls').data");
    await waitFor("[...document.querySelectorAll('#filetabs .s-ftab-name')].some((n) => n.textContent === 'copia.evls')");
    const t = await tabs();
    return !files.includes('zeta.evls') && data === 'a = 1;\n' && t.some((x) => x.name === 'copia.evls' && !x.mod) ? true : JSON.stringify({ files, data, t });
  });

  await test('Renomear para nome já existente, inválido, ou só mudando a caixa sem move() é recusado; o disco não muda', async () => {
    const before = JSON.stringify(await ev('window.__files()'));
    const out = [];
    for (const n of ['b.m', 'x/y']) { await ev(`window.__prompt = ${JSON.stringify(n)}, true`); await ctx(rowSel('copia.evls')); await pick('rename'); await sleep(250); out.push(await status()); }
    await ev("window.__prompt = 'COPIA.evls', true"); await ctx(rowSel('copia.evls')); await pick('rename'); await sleep(300); out.push(await status());
    const after = JSON.stringify(await ev('window.__files()'));
    await ev('window.__prompt = null, true');
    return before === after && /b\.m/.test(out[0]) && /\//.test(out[1]) && /disco/.test(out[2]) ? true : JSON.stringify({ before, after, out });
  });

  await test('Excluir do disco pede confirmação (cancelar não apaga); confirmar apaga, desliga a aba e a marca modificada', async () => {
    await ev("window.__useMove(true), window.__confirm = false, window.__asked = [], true");
    await ctx(rowSel('copia.evls')); await pick('delete');
    await sleep(250);
    const kept = (await ev('window.__files()')).includes('copia.evls');
    await ev('window.__confirm = true, true');
    await ctx(rowSel('copia.evls')); await pick('delete');
    if (!(await waitFor("!window.__files().includes('copia.evls')"))) return 'não apagou';
    await waitFor("![...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('copia.evls'))");
    const asked = await ev('window.__asked');
    const t = await tabs();
    const detached = await ev("(async () => { await new Promise((r) => setTimeout(r, 100)); return !document.querySelector('#folder-disk [aria-current=true]'); })()");
    const st = await status();
    const ok = kept && /Excluir permanentemente copia\.evls do disco\? Esta ação não pode ser desfeita\./.test(asked.join('')) && t.some((x) => x.name === 'copia.evls' && x.mod) && detached && /excluído/.test(st);
    return ok ? true : JSON.stringify({ kept, asked, t, detached, st });
  });

  await test('Salvar como dentro da pasta lista o arquivo novo e liga a aba; fora da pasta não lista', async () => {
    await ev("window.__saveTo = 'dir', window.__saveName = 'gravado.evls', true");
    await ev("document.getElementById('file-saveas').click(), true");
    if (!(await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('gravado.evls'))"))) return 'lista não atualizou: ' + JSON.stringify(await diskNames());
    const cur = await ev(`document.querySelector(${JSON.stringify(rowSel('gravado.evls'))}).getAttribute('aria-current')`);
    await ev("window.__saveTo = 'other', window.__saveName = 'longe.evls', true");
    await ev("document.getElementById('file-saveas').click(), true");
    await waitFor("window.__files(window.__other).includes('longe.evls')");
    await sleep(300);
    const names = await diskNames();
    const cur2 = await ev("!!document.querySelector('#folder-disk [aria-current=true]')");
    return cur === 'true' && !names.some((n) => n.includes('longe')) && cur2 === false ? true : JSON.stringify({ cur, names, cur2 });
  });

  await test('voltar o foco relê a pasta, no máximo uma vez a cada 2 s', async () => {
    await sleep(2200);
    await ev("window.__dir.put('externo1.evls', 'e'), true");
    await ev("window.dispatchEvent(new Event('focus')), true");
    const first = await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('externo1.evls'))", 3000);
    await ev("window.__dir.put('externo2.evls', 'e'), true");
    await ev("window.dispatchEvent(new Event('focus')), true");
    await sleep(500);
    const early = (await diskNames()).some((n) => n.includes('externo2'));
    await sleep(1800);
    await ev("window.dispatchEvent(new Event('focus')), true");
    const later = await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('externo2.evls'))", 3000);
    return first && !early && later ? true : JSON.stringify({ first, early, later });
  });

  const mouseTo = async (sel) => { const r = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; })()`); await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0], y: r[1] }); await sleep(120); };
  const actVisible = (sel) => ev(`(() => { const g = document.querySelector(${JSON.stringify(sel)}).closest('li').querySelector('.s-fact'); return !!g && getComputedStyle(g).display !== 'none'; })()`);

  await test('botões de ação por item: irmãos do botão do item (não dentro dele), só nos arquivos que o Studio abre, aria-label com o nome', async () => {
    const info = await ev(`(() => [...document.querySelectorAll('#folder-disk li')].map((li) => ({ n: li.querySelector('.s-fitem').textContent.replace('●', '').trim(), inside: li.querySelectorAll('.s-fitem button').length, labels: [...li.querySelectorAll('.s-fact-btn')].map((b) => b.getAttribute('aria-label')), tabs: [...li.querySelectorAll('.s-fact-btn')].map((b) => b.tabIndex), tips: [...li.querySelectorAll('.s-fact-btn')].map((b) => b.dataset.tip) })))()`);
    const b = info.find((x) => x.n === 'b.m');
    const pdf = info.find((x) => x.n === 'notas.pdf');
    const ok = b && b.inside === 0 && b.labels.join('|') === 'Renomear b.m|Duplicar b.m|Excluir b.m do disco' && b.tabs.every((t) => t === -1) && b.tips.join('|') === 'Renomear|Duplicar|Excluir do disco' && pdf && pdf.labels.length === 0;
    return ok ? true : JSON.stringify(info);
  });

  await test('botões aparecem ao passar o mouse, no item atual e com foco no item; somem nos demais', async () => {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 400 }); await sleep(120);
    await ev('document.activeElement && document.activeElement.blur(), true');
    const hidden = !(await actVisible(rowSel('b.m')));
    await mouseTo(rowSel('b.m'));
    const hover = await actVisible(rowSel('b.m'));
    if (shot) await shot('pasta-botoes-hover');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 400 }); await sleep(120);
    const current = await actVisible('#folder-session [aria-current=true]');
    await ev(`document.querySelector(${JSON.stringify(rowSel('b.m'))}).focus(), true`); await sleep(100);
    const focus = await actVisible(rowSel('b.m'));
    await ev('document.activeElement.blur(), true');
    return hidden && hover && current && focus ? true : JSON.stringify({ hidden, hover, current, focus });
  });

  await test('Duplicar (botão): grava "b - cópia.m" com o conteúdo do disco, nunca sobrescreve ("b - cópia 2.m"), abre a cópia e atualiza a lista', async () => {
    const click = (n) => ev(`document.querySelector('#folder-disk [aria-label="Duplicar ${n}"]').click(), true`);
    await click('b.m');
    if (!(await waitFor("window.__files().includes('b - cópia.m')"))) return JSON.stringify(await ev('window.__files()'));
    await waitFor("[...document.querySelectorAll('#filetabs .s-ftab-name')].some((n) => n.textContent === 'b - cópia.m')");
    await click('b.m');
    if (!(await waitFor("window.__files().includes('b - cópia 2.m')"))) return JSON.stringify(await ev('window.__files()'));
    const data = await ev("window.__dir.map.get('b - cópia.m').data + '|' + window.__dir.map.get('b - cópia 2.m').data + '|' + window.__dir.map.get('b.m').data");
    const listed = await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('b - cópia 2.m'))");
    const t = await tabs();
    return data === 'b = 2;\n|b = 2;\n|b = 2;\n' && listed && t.some((x) => x.name === 'b - cópia 2.m' && x.sel && !x.mod) ? true : JSON.stringify({ data, listed, t });
  });

  await test('Duplicar pelo menu de contexto do arquivo faz o mesmo (terceira cópia)', async () => {
    await ctx(rowSel('b.m')); await pick('duplicate');
    return (await waitFor("window.__files().includes('b - cópia 3.m')")) ? true : JSON.stringify(await ev('window.__files()'));
  });

  await test('lixeira (botão) usa a mesma confirmação do menu; cancelar não apaga, confirmar apaga', async () => {
    await ev("window.__confirm = false, window.__asked = [], true");
    await ev(`document.querySelector('#folder-disk [aria-label="Excluir b - cópia 3.m do disco"]').click(), true`);
    await sleep(250);
    const kept = (await ev('window.__files()')).includes('b - cópia 3.m');
    await ev('window.__confirm = true, true');
    await ev(`document.querySelector('#folder-disk [aria-label="Excluir b - cópia 3.m do disco"]').click(), true`);
    const gone = await waitFor("!window.__files().includes('b - cópia 3.m')");
    const asked = await ev('window.__asked.join("|")');
    return kept && gone && /Excluir permanentemente b - cópia 3\.m do disco\?/.test(asked) ? true : JSON.stringify({ kept, gone, asked });
  });

  await test('lápis (botão) renomeia no disco', async () => {
    await ev("window.__prompt = 'bb', true");
    await ev(`document.querySelector('#folder-disk [aria-label="Renomear b - cópia 2.m"]').click(), true`);
    const ok = await waitFor("window.__files().includes('bb.m')");
    await ev('window.__prompt = null, true');
    return ok ? true : JSON.stringify(await ev('window.__files()'));
  });

  await test('lista da sessão: lápis, copiar e × (sem botão dentro de botão); copiar cria aba "<nome> - cópia.<ext>" modificada e sem vínculo', async () => {
    const info = await ev(`(() => [...document.querySelectorAll('#folder-session li')].map((li) => ({ inside: li.querySelectorAll('.s-fitem button').length, labels: [...li.querySelectorAll('.s-fact-btn')].map((b) => b.getAttribute('aria-label').split(' ')[0]) })))()`);
    if (!info.length || !info.every((x) => x.inside === 0 && x.labels.join('|') === 'Renomear|Duplicar|Fechar')) return JSON.stringify(info);
    const before = (await tabs()).length;
    const name = await ev("document.querySelector('#folder-session .s-fitem').dataset.name");
    await ev(`document.querySelector('#folder-session [aria-label="Duplicar ${name}"]').click(), true`);
    await waitFor(`document.querySelectorAll('#filetabs .s-ftab').length === ${before + 1}`);
    const t = await tabs();
    const ext = name.slice(name.lastIndexOf('.'));
    const expected = name.slice(0, -ext.length) + ' - cópia' + ext;
    const last = t[t.length - 1];
    const linked = await ev(`document.querySelector('#folder-session [data-name="${expected}"]') ? 1 : 0`);
    return t.length === before + 1 && last.name === expected && last.sel && last.mod && linked ? true : JSON.stringify({ t, expected });
  });

  await test('× da lista da sessão pergunta sempre ("Fechar “x”?"; com alterações repete o aviso de perda), Cancelar mantém, OK fecha com Desfazer', async () => {
    const before = (await tabs()).length;
    const name = (await tabs()).slice(-1)[0].name; // a cópia criada acima: modificada
    await ev("window.__confirm = false, window.__asked = [], true");
    await ev(`document.querySelector('#folder-session [aria-label="Fechar ${name}"]').click(), true`);
    await sleep(200);
    const kept = (await tabs()).length === before;
    await ev('window.__confirm = true, true');
    await ev(`document.querySelector('#folder-session [aria-label="Fechar ${name}"]').click(), true`);
    const closed = await waitFor(`document.querySelectorAll('#filetabs .s-ftab').length === ${before - 1}`);
    const asked = await ev('window.__asked');
    const undo = await waitFor("!!document.querySelector('.s-undo, [data-undo]') || /fechad/.test(document.getElementById('files-status').textContent + document.body.innerText)");
    return kept && closed && asked.length === 2 && asked[0].startsWith(`Fechar “${name}”?`) && /alterações não salvas/.test(asked[0]) && undo ? true : JSON.stringify({ kept, closed, asked, undo });
  });

  await test('lista da sessão: mesmo menu da aba (setas de mover, Salvar, Salvar como…, Renomear…, Duplicar, Fechar, Fechar outras; título = nome completo)', async () => {
    const prevented = await ctx('#folder-session button.s-fitem');
    const m = await menu();
    if (shot) await shot('menu-pasta-sessao');
    const ok = prevented === true && m && m.title === 'exemplo.evls' && m.items.map((i) => i.label || i.id).join('|') === 'tab-move-left|tab-move-right|Salvar|Salvar como…|Renomear…|Duplicar|Fechar|Fechar outras';
    if (!ok) return JSON.stringify({ prevented, m });
    await pick('tab-close-others');
    await waitFor("document.querySelectorAll('#filetabs .s-ftab').length === 1");
    return (await tabs()).length === 1 ? true : 'Fechar outras não fechou';
  });

  // ---- Arquivos de dados do script (readmatrix/writematrix...): pasta simulada -> Worker -> pasta ----
  // Válidas depois da mesclagem com a parte RT (as funções de dados): puladas se `readmatrix` não está no registro.
  const haveDataFns = await ev("import('/assets/js/script/runtime/registry.js').then((m) => !!(m.lookup('readmatrix') && m.lookup('writematrix')), () => false)");
  const dataTest = async (name, fn) => { if (!haveDataFns) { results.push({ name, status: 'SKIP', detail: 'readmatrix ainda não está no registro' }); return; } await test(name, fn); };
  const cmdRun = async (line, wait = 'Concluído|Done|Listo|concluído') => {
    await ev(`(() => { const c = document.getElementById('cmd'); c.value = ${JSON.stringify(line)}; document.getElementById('cmd-run').click(); return true; })()`);
    await sleep(150);
    await waitFor("!document.getElementById('cmd').disabled", 15000);
    await sleep(150);
  };
  const consoleText = () => ev("document.getElementById('console').textContent");
  await dataTest('Script lê dados.csv da pasta aberta e grava saida.csv na pasta: aviso "gravado na pasta" e lista atualizada', async () => {
    await ev("window.__dir.put('dados.csv', '1,2,3\\n4,5,6\\n'), document.getElementById('folder-refresh').click(), true");
    await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('dados.csv'))");
    await cmdRun("A = readmatrix('dados.csv'); writematrix(A * 2, 'saida.csv'); disp(sum(A(:)))");
    const ok = await waitFor("window.__files().includes('saida.csv')");
    const data = await ev("window.__dir.map.get('saida.csv') && window.__dir.map.get('saida.csv').data");
    await waitFor("/saida\\.csv gravado na pasta/.test(document.getElementById('files-status').textContent)");
    const msg = await status();
    const listed = await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('saida.csv'))");
    const con = await consoleText();
    return ok && /^2,4,6\r?\n8,10,12\r?\n?$/.test(data) && /saida\.csv gravado na pasta/.test(msg) && listed && /21/.test(con) ? true : JSON.stringify({ ok, data, msg, listed, con: con.slice(-200) });
  });
  await dataTest('Arquivo inexistente: erro "não encontrado na pasta aberta"; nome com "/" ou ".." é recusado', async () => {
    await cmdRun("B = readmatrix('nao_existe.csv');");
    const c1 = await consoleText();
    await cmdRun("B = readmatrix('sub/dados.csv');");
    const c2 = await consoleText();
    return /Arquivo 'nao_existe\.csv' não encontrado na pasta aberta/.test(c1) && /Nome de arquivo inválido/.test(c2) ? true : JSON.stringify({ c1: c1.slice(-300), c2: c2.slice(-300) });
  });
  await dataTest('Nome não literal: envia os arquivos da pasta e avisa; o script lê normalmente', async () => {
    await cmdRun("n = 'dados'; B = readmatrix([n '.csv']); disp(size(B))");
    const con = await consoleText();
    const msg = await status();
    return /2\s+3/.test(con.slice(-120)) && /não literal/.test(msg) ? true : JSON.stringify({ con: con.slice(-200), msg });
  });
  await dataTest('Sem pasta aberta: erro "Nenhuma pasta aberta" ao ler; gravar baixa o arquivo (download) com aviso', async () => {
    await ev("window.__dl = [], HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.download); }, true");
    await cdp('Page.navigate', { url });
    if (!(await waitFor("document.body.dataset.ready === '1'", 20000))) return 'página não montou';
    await ev("window.__dl = [], HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.download); }, true");
    await cmdRun("C = readmatrix('dados.csv');");
    const c1 = await consoleText();
    await cmdRun("writematrix([1 2; 3 4], 'baixado.csv');");
    const dl = await waitFor("window.__dl.length > 0");
    const names = await ev('window.__dl');
    const msg = await waitFor("/baixado/.test(document.getElementById('files-status').textContent)");
    return /Nenhuma pasta aberta/.test(c1) && dl && names.join() === 'baixado.csv' && msg ? true : JSON.stringify({ c1: c1.slice(-200), names, msg });
  });

  const csp = await ev('window.__csp');
  record('pasta: 0 violações da CSP', !csp.length, JSON.stringify(csp));
  return results;
}
