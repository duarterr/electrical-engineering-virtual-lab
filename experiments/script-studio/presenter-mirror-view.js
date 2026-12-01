import { applyMirror } from './presenter-mirror.js?v=1.1.57';
const session = new URLSearchParams(location.search).get('session');
let revision = -1;
let cursor = null;
function paintCursor(point) {
  if (!cursor || !cursor.isConnected) {
    cursor = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    cursor.setAttribute('viewBox', '0 0 24 28'); cursor.setAttribute('aria-hidden', 'true');
    Object.assign(cursor.style, { position: 'fixed', width: '20px', height: '24px', zIndex: '2147483647', pointerEvents: 'none' });
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M2 2v22l6-7 5 10 4-2-5-10h10Z'); path.setAttribute('fill', '#172f43'); path.setAttribute('stroke', '#fff'); path.setAttribute('stroke-width', '1.5'); cursor.append(path); document.body.append(cursor);
  }
  cursor.style.display = point?.visible ? '' : 'none';
  if (point) { cursor.style.left = `${point.x}px`; cursor.style.top = `${point.y}px`; }
}
addEventListener('message', event => {
  const m = event.data;
  if (event.source !== parent || event.origin !== location.origin || !m || m.type !== 'mirror-state' || m.session !== session) return;
  if (m.snapshot?.revision !== revision || document.documentElement.lang !== m.lang || document.documentElement.dataset.theme !== m.theme) {
    if (applyMirror(m.snapshot, m)) revision = m.snapshot.revision;
  }
  paintCursor(m.snapshot?.cursor);
});
parent.postMessage({ type: 'mirror-ready', session }, location.origin);
