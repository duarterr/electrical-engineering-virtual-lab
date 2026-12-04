// Transport for SVG renderers that would otherwise interpret dollar-delimited strings themselves.
// Pure module. The source is still stored verbatim in the figure spec.
const sep='\u2063',prefix=sep+sep,dollar='\uff04';
export function figureText(value,mode='auto'){
 if(typeof value!=='string'||!value)return value;
 if(mode==='none')return value.includes('$')?prefix+'p'+sep+value.replaceAll('$',dollar):value;
 if(mode==='latex')return prefix+'l'+sep+value.replaceAll('$',dollar);
 let count=0;for(let i=0;i<value.length;i++){if(value[i]==='\\'&&value[i+1]==='$'){i++;continue;}if(value[i]==='$')count++;}
 if(count&&count%2===0)return prefix+'m'+sep+value.replaceAll('$',dollar);
 if(value.includes('$'))return prefix+'p'+sep+value.replaceAll('\\$','$').replaceAll('$',dollar);
 return value;
}
export function decodeFigureText(value){
 if(typeof value!=='string'||!value.startsWith(prefix)||value[3]!==sep)return null;
 const mode={p:'plain',l:'latex',m:'mixed'}[value[2]];
 return mode?{mode,value:value.slice(4).replaceAll(dollar,'$')}:null;
}
