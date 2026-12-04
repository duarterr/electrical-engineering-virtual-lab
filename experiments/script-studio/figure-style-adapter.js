import {resolveFigureStyle,figureSize,ptToPx,seriesAppearance} from '../../assets/js/graphics/figure-styles.js';
export const scientificStyle=spec=>spec?.plotStyle&&spec.plotStyle!=='default'?resolveFigureStyle(spec.plotStyle):null;
export function figureTheme(theme,spec){
 const s=scientificStyle(spec);return s?{...theme,dark:false,ink:s.ink,paper:s.background,line:'#cccccc',muted:s.ink,scientific:s}:theme;
}
const lineStyle={solid:'-',dash:'--',dot:':',dashdot:'-.'};
export function styledAxes(ax,s){
 if(!s)return ax;
 return {...ax,grid:ax.gridExplicit?ax.grid:{x:s.grid,y:s.grid,minor:false},traces:ax.traces.map(t=>{
  const app=seriesAppearance(s,t.styleIndex??t.colorIndex??0);
  return {...t,color:t.color??app.color,lineStyle:!t.lineStyleExplicit&&t.lineStyle==='-'?lineStyle[app.dash]:t.lineStyle,lineWidth:t.lineWidthExplicit?t.lineWidth*ptToPx(1)/1.5:app.width/1.5,markerSize:t.markerSizeExplicit?ptToPx(t.markerSize):ptToPx(s.markerPt)};
 })};
}
export function exportFigureSize(spec,fallbackWidth,fallbackHeight,fallbackDpi){
 const s=scientificStyle(spec);return s?figureSize(s):{width:fallbackWidth,height:fallbackHeight,dpi:fallbackDpi};
}
export function physicalSvg(source,spec){
 const s=scientificStyle(spec);if(!s)return source;
 return source.replace(/<svg\b[^>]*>/,tag=>tag.replace(/\s(width|height)="[^"]*"/g,'').slice(0,-1)+' width="'+s.widthMm+'mm" height="'+s.heightMm+'mm">');
}
