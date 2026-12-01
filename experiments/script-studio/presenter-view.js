// Passive projection: the Studio owns execution and the authoritative session state.
import { createPresenterClient } from './presenter-channel.js?v=1.1.57';
import { createAnnotations } from './presenter-annotations.js?v=1.1.57';
import { presenterText } from './presenter-locales.js?v=1.1.57';
import { presenterIcon } from './presenter-icons.js?v=1.1.57';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const preview = params.get('preview') === '1';
document.body.classList.toggle('is-preview', preview);
$('preview-label').hidden = true;
if (preview) document.querySelector('.presenter-bar strong').dataset.presenter = 'preview';
document.querySelector('.presenter-bar').hidden = !preview;
const root = document.documentElement;
let lang = 'pt-BR'; let status = 'waiting'; let state = null;
let client; let annotationContext = '';
const tr = (key) => presenterText(lang, key);
const mirrorUrl = new URL('presenter-mirror.html', import.meta.url);
mirrorUrl.searchParams.set('session', params.get('session') || '');
function sendMirror() {
  if (state?.options.layout !== 'mirror' || !state.mirror) return;
  $('mirror-frame').contentWindow?.postMessage({ type: 'mirror-state', session: params.get('session'), snapshot: state.mirror, lang, theme: state.theme }, location.origin);
}
$('mirror-frame').addEventListener('load', sendMirror);
addEventListener('message', event => {
  if (event.origin === location.origin && event.source === $('mirror-frame').contentWindow && event.data?.type === 'mirror-ready' && event.data.session === params.get('session')) sendMirror();
});
$('mirror-frame').src = mirrorUrl.href;

function retext() {
  root.lang = lang;
  document.querySelectorAll('[data-presenter]').forEach((el) => { el.textContent = tr(el.dataset.presenter); });
  document.title = `EEVL · ${tr(preview ? 'preview' : 'title')}`;
  $('status').textContent = tr(status);
  const label = tr(document.fullscreenElement ? 'exitFullscreen' : 'fullscreen');
  $('fullscreen').title = label; $('fullscreen').setAttribute('aria-label', label);
  $('fullscreen').setAttribute('aria-pressed', String(!!document.fullscreenElement));
  annotations.setLanguage(lang);
  document.querySelectorAll('[data-presenter-command]').forEach(button => {
    const label = tr(button.dataset.presenterCommand); button.title = label; button.setAttribute('aria-label',label);
  });
}
const annotations = createAnnotations({ host: $('annotation-host'), toolbar: $('annotation-toolbar'), lang,
  onChange(items) { if (client && annotationContext) client.sendAction({ type: 'annotations', context: annotationContext, items }); },
  onUndo() { if (client && annotationContext) client.sendAction({ type: 'annotation-undo', context: annotationContext }); },
  onPointer(point) { if (client && annotationContext) client.sendAction({ type: 'pointer', context: annotationContext, point }); },
  onAction(action) { if (client && ['tool','color','text-size'].includes(action.type)) client.sendAction(action); },
});
if (preview) {
  const header = document.querySelector('.presenter-bar');
  const left = document.createElement('div'); left.className='presenter-left-controls';
  const right = document.createElement('div'); right.className='presenter-right-controls';
  const commands = document.createElement('span'); commands.className = 'presenter-window-controls';
  for (const [key, method, icon] of [['openPresentation','open','open'],['closePresentation','close','close'],['closeAnnotations','closeAnnotations','dismiss']]) {
    const button = document.createElement('button'); button.type = 'button'; button.dataset.presenterCommand = key;
    button.append(presenterIcon(icon));
    button.addEventListener('click', () => {
      try { const teacher = parent !== window && parent.__presenterHost;
        if (teacher?.snapshot().session === params.get('session')) teacher[method]();
      } catch { /* Embedded controls are restricted to this teacher session. */ }
    });
    (key==='closeAnnotations' ? right : commands).append(button);
  }
  const identification=document.createElement('span');identification.className='presenter-identification';
  identification.append(header.querySelector('strong'),$('status'));
  left.append(identification); header.prepend(left);
  right.prepend(commands,$('fullscreen')); header.append(right);
}
function stageSize() {
  const width = state?.mirror?.width || 1600;
  const height = state?.mirror?.height || 900;
  const frame = $('stage-frame'); const scale = Math.min(frame.clientWidth / width, frame.clientHeight / height);
  const content = $('content');
  content.style.width = `${width}px`; content.style.height = `${height}px`;
  content.style.transform = `scale(${scale})`;
  content.style.left = `${(frame.clientWidth - width * scale) / 2}px`;
  content.style.top = `${(frame.clientHeight - height * scale) / 2}px`;
}
new ResizeObserver(stageSize).observe($('stage-frame'));

function applyState(next) {
  state = next;
  const previousLang = lang;
  lang = ['pt-BR', 'en', 'es'].includes(next.lang) ? next.lang : 'en';
  const theme = next.theme === 'dark' ? 'dark' : 'light';
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  if (previousLang !== lang) retext();
  stageSize(); sendMirror();
  annotationContext = next.annotationContext || '';
  annotations.setContext(annotationContext);
  if (next.toolPrefs) annotations.setPreferences(next.toolPrefs);
  annotations.setPointer(next.pointer || null);
  const items = (next.annotations || {})[annotationContext] || [];
  if (JSON.stringify(items) !== JSON.stringify(annotations.getDocument())) annotations.setDocument(items);
}

async function toggleFullscreen() {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
  catch { $('status').textContent = tr('fullscreenFailed'); }
}
$('fullscreen').addEventListener('click', toggleFullscreen);
if (!preview) {
  // The audience has no toolbar; a local gesture still permits fullscreen.
  $('stage-frame').tabIndex = 0;
  $('stage-frame').addEventListener('dblclick', toggleFullscreen);
  $('stage-frame').addEventListener('keydown', event => {
    if (event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); toggleFullscreen(); }
  });
}
document.addEventListener('fullscreenchange', retext);
client = createPresenterClient({ session: params.get('session'), onState: applyState, onStatus(next) {
  status = next; $('status').textContent = tr(status);
  $('annotation-host').inert = !preview || status !== 'connected';
  $('annotation-toolbar').inert = !preview || status !== 'connected';
} });
client.requestState();
addEventListener('pagehide', () => { client.destroy(); annotations.destroy(); });
retext(); stageSize();
window.__presenter = { snapshot: () => ({ status, lang, theme: root.dataset.theme, state, preview }) };
