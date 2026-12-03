// Reuse the same spec-to-Plotly normalization, colors and styles as the interactive view.
import {buildPlot} from './figures-plot.js';
import {renderCartesianSvg} from '../../assets/js/graphics/cartesian-svg.js';
export function renderHeadlessFigure(request){
 if(request.format!=='svg')throw Error('Headless PNG is not implemented; export SVG or use the browser renderer');
 const {spec}=request;
 if(spec.axes.some(a=>a.dim3||a.polar||a.yright||a.equal||a.grid.minor||a.texts.length||a.traces.some(t=>!['line','stairs','scatter'].includes(t.kind))))throw Error('Unsupported headless figure; use the browser renderer');
 const normalized=buildPlot(spec);
 const svg=renderCartesianSvg(normalized,{background:request.background});
 return new Blob([svg],{type:'image/svg+xml'});
}
