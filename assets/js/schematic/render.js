// Static SVG renderer. No HTML injection; component labels are escaped.
const esc = v => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const number = n => {if(!Number.isFinite(n))throw new TypeError('Nonfinite SVG coordinate');return String(n);};
const tags=new Set(['path','circle','line','text','polyline']);
const attrs=new Set(['d','fill','stroke','stroke-width','stroke-dasharray','stroke-linecap','stroke-linejoin','x','y','x1','x2','y1','y2','cx','cy','r','points','font-size','text-anchor','dominant-baseline','opacity']);
function element(e){
  if(!tags.has(e.tag))throw new TypeError('Unsupported SVG element');
  const a=Object.entries(e.attrs).map(([k,v])=>{
    if(!attrs.has(k)||/url\s*\(/i.test(String(v)))throw new TypeError('Unsupported SVG attribute: '+k);
    return ' '+k+'="'+esc(v)+'"';
  }).join('');
  return '<'+e.tag+a+'>'+esc(e.text??'')+'</'+e.tag+'>';
}
export function renderElectricalSvg(layout) {
  const {components,wires,warnings}=layout;
  // Do not silently render a known ambiguous layout as an electrical schematic.
  if(warnings.length) throw new Error('Layout requires review: '+warnings.map(w=>w.kind).join(', '));
  const xs=[0],ys=[0];
  for(const c of components){xs.push(c.x,c.x+c.width);ys.push(c.y,c.y+c.height);}
  for(const w of wires)for(const s of w.segments){xs.push(s.x1,s.x2);ys.push(s.y1,s.y2);}
  const x=Math.min(...xs)-40,y=Math.min(...ys)-40;
  const width=Math.max(...xs)-x+100,height=Math.max(...ys)-y+60;
  const line=s=>'<line x1="'+number(s.x1)+'" y1="'+number(s.y1)+'" x2="'+number(s.x2)+'" y2="'+number(s.y2)+'"/>';
  const text=(x,y,t)=>'<text x="'+number(x)+'" y="'+number(y)+'" stroke="none" fill="currentColor" font-size="11">'+esc(t)+'</text>';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+[x,y,width,height].map(number).join(' ')+'" role="img" aria-label="Electrical schematic"><g fill="none" stroke="currentColor" stroke-width="1.5">'+
    wires.flatMap(w=>w.segments.map(line)).join('')+
    components.map(c=>'<g transform="translate('+number(c.x)+' '+number(c.y)+')">'+c.elements.map(element).join('')+'</g>'+
      text(c.x+c.width+5,c.y+c.height/2,c.id+' '+c.displayValue)+
      c.pins.map(p=>'<circle cx="'+number(p.x)+'" cy="'+number(p.y)+'" r="2" fill="currentColor"/>'+text(p.x+4,p.y-4,p.net)).join('')).join('')+
    '</g></svg>';
}
