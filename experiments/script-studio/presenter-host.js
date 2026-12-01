// The teacher owns the presentation state. Projection windows never execute scripts.
import { createPresenterHost } from './presenter-channel.js?v=1.1.57';
import { presenterIcon } from './presenter-icons.js?v=1.1.57';
import { requestScreenPlacement, placeOnScreen } from './presenter-screens.js?v=1.1.57';
import { toolPreferences } from './presenter-annotations-core.js?v=1.1.57';

const TEXT = {
  'pt-BR': { open: 'Modo do apresentador', preview: 'Tela de anotações', openWindow: 'Abrir projeção', closeWindow: 'Fechar projeção', close: 'Fechar tela de anotações', notice: 'Mova a janela de projeção para o segundo monitor. As anotações ficam na memória desta aba; fechar ou recarregar o professor encerra a sessão.', blocked: 'O navegador bloqueou a projeção. Permita a janela e tente novamente.', unsupported: 'Este navegador não oferece a comunicação local necessária.', invalid: 'Não foi possível sincronizar este conteúdo; a última vista foi preservada.', connected: 'Projeção conectada', waiting: 'Aguardando a projeção', disconnected: 'Projeção desconectada' },
  en: { open: 'Presenter mode', preview: 'Annotation screen', openWindow: 'Open projection', closeWindow: 'Close projection', close: 'Close annotation screen', notice: 'Move the projection window to the second display. Annotations stay in this tab’s memory; closing or reloading the teacher ends the session.', blocked: 'The browser blocked the projection. Allow the window and try again.', unsupported: 'This browser does not provide the required local communication.', invalid: 'Could not synchronize this content; the last view was preserved.', connected: 'Projection connected', waiting: 'Waiting for projection', disconnected: 'Projection disconnected' },
  es: { open: 'Modo del presentador', preview: 'Pantalla de anotaciones', openWindow: 'Abrir proyección', closeWindow: 'Cerrar proyección', close: 'Cerrar pantalla de anotaciones', notice: 'Mueva la proyección al segundo monitor. Las anotaciones quedan en la memoria de esta pestaña; cerrarla o recargarla termina la sesión.', blocked: 'El navegador bloqueó la proyección. Permita la ventana e inténtelo de nuevo.', unsupported: 'Este navegador no ofrece la comunicación local necesaria.', invalid: 'No se pudo sincronizar este contenido; se conservó la última vista.', connected: 'Proyección conectada', waiting: 'Esperando la proyección', disconnected: 'Proyección desconectada' },
};
export const PRESENTER_HOST_MESSAGES = TEXT;
const copy = (value) => structuredClone(value);
const node = (tag, text) => { const el = document.createElement(tag); if (text) el.textContent = text; return el; };

/** `getSource` supplies presentation data and optionally a passive application mirror. */
export function createPresenterControls({ button, getSource, onHover = () => {}, announce = () => {} }) {
  let host = null, popup = null, timer = 0, status = 'waiting', warning = '';
  let lastState = null, signature = '', annotationRevision = 0, consoleRevision = 0, previousConsole = '';
  let options = { layout: 'mirror', showConsole: false, fontSize: 22 }, pointer = null;
  const preferenceKey = 'eevl-presenter-tools-v1';
  let stored = {}; try { stored = JSON.parse(sessionStorage.getItem(preferenceKey) || '{}') || {}; } catch {}
  let toolPrefs = toolPreferences(stored);
  function savePreferences() { try { sessionStorage.setItem(preferenceKey, JSON.stringify(toolPrefs)); } catch {} }
  const documents = new Map(), history = [];
  const annotationContext = 'screen';
  let annotationItems = [];
  const figureIds = new WeakMap();
  let nextFigure = 1, nextFigureRevision = 1;
  let previousFigureKey = '', figureRevision = 0;
  const tr = (key) => (TEXT[document.documentElement.lang] || TEXT.en)[key] || key;
  const dialog = node('dialog'); dialog.id = 'presenter-preview'; dialog.className = 's-presenter-dialog';
  const heading = node('h2'); heading.id = 'presenter-preview-title';
  dialog.setAttribute('aria-labelledby', heading.id);
  const bar = node('div'); bar.className = 's-presenter-controls';
  const launch = node('button'), closeProjection = node('button'), closePreview = node('button');
  for (const el of [launch, closeProjection, closePreview]) el.type = 'button';
  closePreview.id = 'presenter-preview-close';
  const connection = node('span'); connection.role = 'status'; connection.setAttribute('aria-live', 'polite');
  const notice = node('p'); notice.className = 's-presenter-notice';
  const frame = node('iframe'); frame.title = tr('preview'); frame.className = 's-presenter-frame';
  bar.append(launch, closeProjection, closePreview, connection);
  heading.hidden = true; bar.hidden = true; notice.hidden = true;
  button.replaceChildren(presenterIcon('presenter'));
  dialog.append(heading, bar, notice, frame); document.body.append(dialog);
  function retext() {
    button.title = tr('open'); button.setAttribute('aria-label', tr('open'));
    heading.textContent = tr('preview'); frame.title = tr('preview');
    launch.textContent = tr('openWindow'); closeProjection.textContent = tr('closeWindow');
    closePreview.textContent = tr('close'); notice.textContent = tr('notice');
    connection.textContent = tr(warning || status);
  }
  function report(next) { status = next; retext(); }
  function showWarning(key) { warning = key; retext(); announce(tr(key)); }

  function capture() {
    const source = getSource({ mirror: options.layout === 'mirror' });
    const doc = source.document;
    let tracked = documents.get(doc.id);
    if (!tracked) { tracked = { text: doc.text, revision: 0 }; documents.set(doc.id, tracked); }
    else if (tracked.text !== doc.text) { tracked.text = doc.text; tracked.revision++; }
    // The application already caps open tabs. Old document texts are not kept indefinitely.
    if (documents.size > 24) for (const key of documents.keys()) { if (key !== doc.id) { documents.delete(key); break; } }
    const documentState = { ...doc, revision: tracked.revision };
    let figure = null;
    const f = source.figure;
    if (f && !f.disposed && f.spec) {
      if (!figureIds.has(f)) figureIds.set(f, nextFigure++);
      const range = (div, axis) => {
        const value = div?._fullLayout?.[axis]?.range;
        return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) ? value.slice() : undefined;
      };
      const ranges = f.spec.axes.map((ax, i) => {
        if (f.mode === '3d') {
          const cell = f.cells?.find(c => c.i === i);
          const div = cell?.plotDiv;
          const x = range(div, 'xaxis'), y = range(div, 'yaxis');
          return { ...(x ? { x } : {}), ...(y ? { y } : {}) };
        }
        const suffix = i ? String(i + 1) : '';
        const x = range(f.div, `xaxis${suffix}`), y = range(f.div, `yaxis${suffix}`);
        return { ...(x ? { x } : {}), ...(y ? { y } : {}) };
      });
      const cameras = Array.from(f.cams || [], ([axes, camera]) => ({ axes, camera: { ...camera } }));
      const view = { ranges, cameras, pins: (f.pins || []).map(pin => ({ ...pin })) };
      const key = JSON.stringify([figureIds.get(f), f.rev, f.gridOverride, f.legendOverride, view]);
      if (key !== previousFigureKey) { previousFigureKey = key; figureRevision = nextFigureRevision++; }
      figure = { id: f.id, revision: figureRevision, spec: f.spec, gridOverride: f.gridOverride ?? null,
        legendOverride: f.legendOverride ?? null, view };
    } else previousFigureKey = '';
    if (source.consoleText !== previousConsole) { previousConsole = source.consoleText; consoleRevision++; }
    lastState = { document: documentState, figure, console: { text: source.consoleText, revision: consoleRevision },
      lang: source.lang, theme: source.theme, options: { ...options },
      annotations: { [annotationContext]: annotationItems }, annotationContext,
      pointer: pointer?.context === annotationContext ? pointer.point : null, toolPrefs: { ...toolPrefs }, mirror: source.mirror || null };
    return lastState;
  }
  function refresh(force = false) {
    if (!host) return;
    const s = capture();
    const next = JSON.stringify([s.document.id, s.document.name, s.document.revision, s.document.selections, s.document.scroll,
      s.figure?.revision, s.console.revision, s.lang, s.theme, s.options, annotationRevision, s.pointer, s.toolPrefs, s.mirror?.revision, s.mirror?.cursor]);
    if (!force && next === signature) return;
    signature = next;
    if (!host.publish()) showWarning('invalid');
    else if (warning === 'invalid') { warning = ''; retext(); }
  }
  function action(value) {
    const current = capture();
    if (value.type === 'options') return true; // Presentation always mirrors the complete application.
    if (value.type === 'tool') { toolPrefs = toolPreferences({...toolPrefs, tool:value.tool}); savePreferences(); refresh(true); return true; }
    if (value.type === 'color') { toolPrefs = toolPreferences({...toolPrefs, colors:{...toolPrefs.colors,[value.tool]:value.color}}); savePreferences(); refresh(true); return true; }
    if (value.type === 'text-size') { toolPrefs = toolPreferences({...toolPrefs, textSize:value.size}); savePreferences(); refresh(true); return true; }
    if (value.context !== current.annotationContext) return; // reject actions for a different overlay, independent of the application content
    if (value.type === 'pointer') {
      pointer = { context: value.context, point: value.point };
      onHover(value.point ? { x: value.point.x * current.mirror.width, y: value.point.y * current.mirror.height } : null);
      return true;
    }
    if (value.type === 'annotation-undo') {
      if (history.length) { annotationItems = history.pop(); annotationRevision++; }
    } else if (value.type === 'annotations') {
      if (JSON.stringify(annotationItems) === JSON.stringify(value.items)) return;
      history.push(annotationItems); if (history.length > 20) history.shift();
      const weight = items => items.reduce((n,item)=>n+item.points.length,0);
      let retained = history.reduce((n,items)=>n+weight(items),0);
      while (retained > 500000 && history.length) retained -= weight(history.shift());
      annotationItems = copy(value.items); annotationRevision++;
    }
    refresh(true);
    return true;
  }
  function ensureHost() {
    if (host) return host;
    if (typeof BroadcastChannel !== 'function' || !globalThis.crypto?.getRandomValues) { showWarning('unsupported'); return null; }
    warning = '';
    host = createPresenterHost({ getState: capture, onAction: action, onStatus: report });
    timer = setInterval(() => { if (status === 'connected') refresh(); }, 150);
    return host;
  }
  function open() {
    const session = ensureHost()?.session;
    if (!session) return null;
    if (popup && !popup.closed) { popup.focus(); refresh(true); return popup; }
    const url = new URL('presenter.html?v=1.1.57', import.meta.url); url.searchParams.set('session', session);
    const placement = requestScreenPlacement();
    try { popup = window.open(url.href, `eevl-presenter-${session}`, 'popup=yes,width=1440,height=960'); } catch { popup = null; }
    const opened = popup;
    placement.then(bounds=>{ if (popup===opened) placeOnScreen(opened,bounds); });
    if (!popup) showWarning('blocked'); else { warning = ''; retext(); refresh(true); }
    return popup;
  }
  function preview() {
    const session = ensureHost()?.session;
    if (!session) return;
    const url = new URL('presenter.html?v=1.1.57', import.meta.url); url.searchParams.set('session', session); url.searchParams.set('preview', '1');
    if (frame.src !== url.href) frame.src = url.href;
    if (!dialog.open) dialog.showModal();
    refresh(true);
  }
  function close() { if (popup && !popup.closed) popup.close(); popup = null; report('waiting'); }
  function buttonClick() { open(); preview(); }
  button.addEventListener('click', buttonClick);
  launch.addEventListener('click', open); closeProjection.addEventListener('click', close);
  closePreview.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { frame.src = 'about:blank'; button.focus(); });
  const mo = new MutationObserver(() => { retext(); refresh(true); });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'data-theme'] });
  const pageHide = () => { clearInterval(timer); host?.dispose(); host = null; };
  // Publish before background timer throttling can leave a stale teacher cursor.
  // Defer until mirror listeners have processed the same visibility/focus event.
  const visibilityChange = () => queueMicrotask(() => refresh(true));
  window.addEventListener('blur', visibilityChange);
  document.addEventListener('visibilitychange', visibilityChange);
  document.documentElement.addEventListener('pointerleave', visibilityChange);
  window.addEventListener('pagehide', pageHide);
  retext();
  return { open, preview, close, closeAnnotations: () => dialog.close(),
    snapshot: () => ({ session: host?.session || null, options: { ...options }, status, state: host ? capture() : null }),
    destroy() { pageHide(); close(); mo.disconnect(); button.removeEventListener('click', buttonClick); dialog.remove(); window.removeEventListener('pagehide', pageHide); window.removeEventListener('blur', visibilityChange); document.removeEventListener('visibilitychange', visibilityChange); document.documentElement.removeEventListener('pointerleave', visibilityChange); },
  };
}
