import {createRandom} from '../../assets/js/core/random.js';
import {mmul,eye} from '../../assets/js/core/matrix.js';
import {cmmul,fromParts} from '../../assets/js/core/cmatrix.js';
import {indexNets} from '../../assets/js/schematic/connectivity.js';

// Construct A = D (I + E), ||E||inf <= 1/4. D spans the requested scale ratio.
// The scale ratio is not a measured condition number.
export function linearCase({n=8,rhs=1,seed=1,density=1,scaleRatio=1,complex=false}={}) {
  if(!Number.isInteger(n)||n<1||n>512||!Number.isInteger(rhs)||rhs<1||rhs>64||
    !Number.isFinite(density)||density<0||density>1||!Number.isFinite(scaleRatio)||scaleRatio<1||scaleRatio>1e12)
    throw new RangeError('Invalid linear case dimensions or scaling');
  const {uniform}=createRandom(seed);
  const random=()=>2*uniform()-1;
  const re=eye(n),im=Array.from({length:n},()=>Array(n).fill(0));
  for(let i=0;i<n;i++){
    const scale=scaleRatio**(i/Math.max(1,n-1));
    for(let j=0;j<n;j++)if(i!==j&&uniform()<density){
      re[i][j]=random()/(8*n);if(complex)im[i][j]=random()/(8*n);
    }
    for(let j=0;j<n;j++){re[i][j]*=scale;im[i][j]*=scale;}
  }
  const xr=Array.from({length:n},()=>Array.from({length:rhs},random));
  const xi=Array.from({length:n},()=>Array.from({length:rhs},()=>complex?random():0));
  const A=complex?fromParts(re,im):re, expected=complex?fromParts(xr,xi):xr;
  const B=(complex?cmmul:mmul)(A,expected);
  return {id:'linear-v1',n,rhs,seed,density,scaleRatio,complex,A,B,expected};
}
export function nonlinearCase({n=4,seed=1}={}) {
  if(!Number.isInteger(n)||n<1||n>512)throw new RangeError('Invalid dimension');
  const {uniform}=createRandom(seed),expected=Array.from({length:n},()=>2*uniform()-1);
  return {id:'monotone-cubic-v1',seed,n,expected,x0:Array(n).fill(0),
    residual:x=>x.map((v,i)=>v+v**3-expected[i]-expected[i]**3)};
}
export function decayCase({n=4,rateRatio=10,tEnd=1}={}) {
  if(!Number.isInteger(n)||n<1||n>512||!Number.isFinite(rateRatio)||rateRatio<1||!Number.isFinite(tEnd)||tEnd<=0)
    throw new RangeError('Invalid decay case');
  const rates=Array.from({length:n},(_,i)=>rateRatio**(i/Math.max(1,n-1)));
  return {id:'diagonal-decay-v1',rates,tEnd,y0:Array(n).fill(1),
    derivative:(_t,y)=>y.map((v,i)=>-rates[i]*v),exact:t=>rates.map(k=>Math.exp(-k*t))};
}
export function diagramCase({sections=3,kind='ladder',seed=1}={}) {
  if(!Number.isInteger(sections)||sections<1||sections>32||!['ladder','chain','mesh'].includes(kind))throw new RangeError('Invalid diagram case');
  const {uniform}=createRandom(seed),components=[];
  const add=(id,type,a,b)=>components.push({id,type,displayValue:type==='V'?'5':type==='C'?'1u':'1k',ports:[{id:'p',net:a},{id:'n',net:b}]});
  add('V1','V','n0','0');
  for(let i=1;i<=sections;i++){
    add('R'+i,'R','n'+(i-1),'n'+i);
    if(kind!=='chain'||i===sections)add('C'+i,'C','n'+i,'0');
    if(kind==='mesh'&&i>1)add('X'+i,'R','n'+Math.floor(uniform()*(i-1)),'n'+i);
  }
  return {id:'diagram-v1',kind,sections,seed,components,nets:[...indexNets(components)]};
}
