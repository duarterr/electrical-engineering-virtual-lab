// Development only: real browser regression, static subdirectory/offline and optional measurements.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, relative, isAbsolute, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };
let offline = false;
const server = http.createServer(async (request, response) => {
  if (offline) { request.socket.destroy(); return; }
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/^\/subdir\//, '/');
    const file = await realpath(resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname)));
    const path = relative(root, file);
    if (path.startsWith('..') || isAbsolute(path)) throw Error('outside root');
    response.writeHead(200, { 'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store' }).end(await readFile(file));
  } catch { response.writeHead(404).end(); }
});
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const port = await listen(server), probe = http.createServer(), debugPort = await listen(probe);
await new Promise(resolve => probe.close(resolve));
const profile = await mkdtemp(join(tmpdir(), 'eevl-worker-check-'));
const browser = process.env.CHROME || join(process.env['PROGRAMFILES(X86)'] || '', 'Microsoft/Edge/Application/msedge.exe');
const child = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
let launchError; child.on('error', error => { launchError = error; });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const json = async (path, options) => (await fetch(`http://127.0.0.1:${debugPort}${path}`, options)).json();
async function wait(callback, label, timeout = 30000) {
  const until = Date.now() + timeout; let last;
  while (Date.now() < until) {
    if (launchError) throw launchError;
    try { const value = await callback(); if (value) return value; } catch (error) { last = error; }
    await sleep(100);
  }
  throw Error(`${label}: timeout${last ? ': ' + last.message : ''}`);
}
let socket, sequence = 0; const pending = new Map(), events = [];
let cdp;
try {
  const targets = await wait(async () => json('/json/list'), 'browser');
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = event => { const message = JSON.parse(event.data); if (message.id) { const task = pending.get(message.id); pending.delete(message.id); message.error ? task.reject(Error(message.error.message)) : task.resolve(message.result); } else events.push(message); };
  cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  const ev = async expression => {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.__controlledAtStart=!!navigator.serviceWorker.controller;localStorage.setItem('eevl-language','en');window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.effectiveDirective));" });
  const base = `http://127.0.0.1:${port}/subdir`;
  const parforFixture=process.argv.includes('--parfor');
  await cdp('Page.navigate', { url: `${base}/tests/browser/${parforFixture?'script-parfor':'worker-tasks'}.html` });
  const checks = await wait(() => ev('window.__workerChecks'), 'Worker fixture');
  for (const check of checks) console.log(`${check.passed ? 'PASS' : 'FAIL'}  ${check.name}${check.error ? ': ' + check.error : ''}`);
  if (checks.some(check => !check.passed)) throw Error('Worker fixture failed');
  console.log(`Browser: ${(await json('/json/version')).Browser}`);
  if (!parforFixture) {
  if (process.argv.includes('--benchmark')) {
    const result = await ev('window.__workerBenchmark()');
    const path = resolve(root, 'artifacts/worker-benchmark.json');
    const { mkdir } = await import('node:fs/promises'); await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(result, null, 2) + '\n');
    console.log('Measurements: ' + JSON.stringify(result));
  }
  const ready = () => ev("window.__controlledAtStart && document.querySelectorAll('#samples tr').length===11 && !document.querySelector('#csv').disabled");
  const navigate = async url => { await ev('window.__controlledAtStart=false;true'); await cdp('Page.navigate', { url }); };
  await ev(`navigator.serviceWorker.register(${JSON.stringify(base + '/service-worker.js')},{scope:${JSON.stringify(base + '/')}}).then(()=>navigator.serviceWorker.ready).then(()=>true)`);
  await wait(() => ev('!!navigator.serviceWorker.controller'), 'PWA control before UI');
  for (const lab of ['rl-rc', 'rlc-series-parallel']) {
    await navigate(`${base}/simulators/electrical-circuits/${lab}/`);
    await wait(ready, `${lab} UI after PWA activation`);
    await cdp('Page.bringToFront');
    if (lab === 'rl-rc') {
      await ev("(()=>{const f=document.querySelector('#parameters');f.elements.source.value=9;f.requestSubmit();f.elements.source.value=3;f.requestSubmit()})()");
      await wait(() => ev("(async()=>{const {simulate,presets}=await import('../../../simulators/electrical-circuits/shared/model.js');const expected=simulate({...presets.rc,source:3}).samples.at(-1).vc;return !document.querySelector('#csv').disabled&&document.querySelector('#samples tr:last-child td:nth-child(2)').textContent===new Intl.NumberFormat('en',{maximumSignificantDigits:7}).format(expected)})()"), 'latest source parameters win');
    }
    for (const topology of lab === 'rl-rc' ? ['rl', 'rc'] : ['parallel', 'series']) {
      await ev(`document.querySelector('[data-topology=${topology}]').click();true`);
      await wait(ready, `${topology} result`);
      if (!await ev('window.__csp.length===0')) throw Error('CSP violation');
    }
    console.log(`PASS  ${lab}: UI, replacement runs and topology changes`);
  }
  // Prepare the RC/RL application's actual dependency graph before disconnecting.
  const url = `${base}/simulators/electrical-circuits/rl-rc/`;
  await navigate(url); await wait(ready, 'RC before offline');
  await wait(() => ev("!!document.querySelector('.offline-button')&&!document.querySelector('.offline-button').disabled"), 'offline control');
  await ev("document.querySelector('.offline-button').click();true");
  await wait(() => ev("document.querySelector('.offline-button').dataset.state==='offlineReady'"), 'prepare offline', 60000);
  offline = true;
  await navigate(url); await wait(ready, 'RC without HTTP server');
  await ev("document.querySelector('[data-topology=rl]').click();true"); await wait(ready, 'RL without HTTP server');
  console.log('PASS  shared manager and circuit Worker run offline under a subdirectory');
  const exceptions = events.filter(event => event.method === 'Runtime.exceptionThrown');
  if (exceptions.length) throw Error(JSON.stringify(exceptions.map(event => event.params.exceptionDetails.text)));
  }
  if (parforFixture) {
    await ev(`navigator.serviceWorker.register(${JSON.stringify(base + '/service-worker.js')},{scope:${JSON.stringify(base + '/')}}).then(()=>navigator.serviceWorker.ready).then(()=>true)`);
    await wait(() => ev('!!navigator.serviceWorker.controller'), 'PWA before Studio parfor');
    await cdp('Page.navigate', {url:`${base}/experiments/script-studio/`});
    await wait(() => ev("window.__controlledAtStart && document.body.dataset.ready==='1' && !!document.querySelector('#cm-host')?.shadowRoot?.querySelector('.cm-editor')"), 'Studio parfor UI');
    for (const button of ['run','fast-run']) {
      await ev(`(async()=>{const {EditorView}=await import('../../assets/vendor/codemirror/index.js');const view=EditorView.findFromDOM(document.querySelector('#cm-host').shadowRoot.querySelector('.cm-editor'));view.dispatch({changes:{from:0,to:view.state.doc.length,insert:'y=zeros(1,6); parfor (i=1:6, workers=4); y(i)=i^2; end; disp(sum(y));'}});document.querySelector('#clear').click();document.querySelector('#${button}').click();return true;})()`);
      await wait(()=>ev("document.querySelector('#stop').disabled && /91/.test(document.querySelector('#console').textContent)"),`${button} parfor from editor`);
      console.log(`PASS  ${button}: parfor executes through the Studio editor`);
    }
    await wait(()=>ev("!!document.querySelector('.offline-button')&&!document.querySelector('.offline-button').disabled"),'Studio offline control');
    await ev("document.querySelector('.offline-button').click();true");
    await wait(()=>ev("document.querySelector('.offline-button').dataset.state==='offlineReady'"),'Studio parfor offline preparation',60000);
    offline=true;
    await ev('window.__controlledAtStart=false;true');
    await cdp('Page.navigate',{url:`${base}/experiments/script-studio/`});
    await wait(()=>ev("window.__controlledAtStart && document.body.dataset.ready==='1'"),'offline Studio reload');
    await ev("document.querySelector('#clear').click();document.querySelector('#fast-run').click();true");
    await wait(()=>ev("document.querySelector('#stop').disabled && /91/.test(document.querySelector('#console').textContent)"),'offline parfor');
    if(!await ev('window.__csp.length===0'))throw Error('Studio parfor CSP');
    console.log('PASS  parfor and child runtime resources work offline in a subdirectory');
  }
  console.log(`${checks.length + 3} PASS, 0 FAIL`);
} catch (error) {
  console.error('FAIL  ' + error.message);
  if (cdp) {
    const state = await cdp('Runtime.evaluate', { expression: "JSON.stringify({url:location.href,controlled:window.__controlledAtStart,state:document.querySelector('#state')?.textContent,error:document.querySelector('#error')?.textContent,csp:window.__csp})", returnByValue: true }).catch(() => null);
    console.error(state?.result?.value || 'No page state');
    console.error(JSON.stringify(events.filter(e => e.method === 'Runtime.exceptionThrown').map(e => e.params.exceptionDetails.exception?.description)));
  }
  process.exitCode = 1;
}
finally {
  offline = false;
  if (cdp) await cdp('Browser.close').catch(() => {});
  socket?.close(); child.kill();
  await new Promise(resolve => server.close(resolve));
  // The profile was created by this process directly under the OS temporary dir.
  if (resolve(dirname(profile)) === resolve(tmpdir())) await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(() => {});
}
