const paths = {
  presenter: 'M3 3h18M4 3v13h16V3M12 16v3m0 0-4 3m4-3 4 3M6 12l4-5 4 3 4-4',
  open: 'M3 3h18M4 3v13h16V3M12 16v3m0 0-4 3m4-3 4 3M9 9h6m-3-3v6',
  close: 'M3 3h18M4 3v13h16V3M12 16v3m0 0-4 3m4-3 4 3M9 6l6 6m0-6-6 6',
  dismiss: 'M6 6l12 12M18 6 6 18',
};
export function presenterIcon(name, document = globalThis.document) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns,'svg'), path = document.createElementNS(ns,'path');
  for (const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'24',height:'24',fill:'none',stroke:'currentColor','stroke-width':'1.6','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'})) svg.setAttribute(key,value);
  path.setAttribute('d',paths[name]); svg.append(path); return svg;
}
