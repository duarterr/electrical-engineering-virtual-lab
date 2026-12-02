import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const source=(await readFile(new URL('../assets/js/offline.js',import.meta.url),'utf8'))
 .replace("import {t} from './i18n.js';",'')
 .replace("import.meta.url", "'https://example.test/EEVL/assets/js/offline.js'")
 .replace('export function setupOfflineButton','function setupOfflineButton');
const dictionaries=Object.fromEntries(await Promise.all(['en','pt-BR','es'].map(async code=>[code,JSON.parse(await readFile(new URL(`../locales/${code}.json`,import.meta.url),'utf8'))])));
const download='M12 3v12m-5-5 5 5 5-5M4 17v3h16v-3',check='m5 12 4 4L19 6';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(predicate){for(let i=0;i<20;i++){if(predicate())return;await tick();}assert.ok(predicate(),'asynchronous UI settled');}

function page({ready=false,supported=true,waiting=false,holdStatus=false,path='simulators/demo/index.html',custom=false}={}){
 const events={},buttonEvents={},registrationEvents={},attributes={},icon={setAttribute(key,value){this[key]=value;}},progress={hidden:true,textContent:''};
 const button={dataset:{},attributes,setAttribute(key,value){attributes[key]=value;},querySelector:s=>s==='path'?icon:progress,addEventListener(type,fn){buttonEvents[type]=fn;}};
 let language='en',preparePort,statusPort;
 const control={ready,fail:false};
 const worker={postMessage(message,[port]){
  if(message.type==='OFFLINE_STATUS'){if(holdStatus)statusPort=port;else port.send({type:'status',ready:control.ready});}
  if(message.type==='OFFLINE_PREPARE'){preparePort=port;port.send({type:'progress',done:1,total:3});}
 }};
 const registration={active:worker,waiting:waiting?{postMessage(){}}:null,addEventListener(type,fn){registrationEvents[type]=fn;}};
 const navigator=supported?{serviceWorker:{ready:Promise.resolve(registration),controller:worker}}:{};
 const document={querySelector:()=>({insertAdjacentElement(position,element){assert.equal(position,'beforebegin');assert.equal(element,button);}}),createElement:()=>button,addEventListener(type,fn){events[type]=fn;}};
 const t=(key,values={})=>Object.entries(values).reduce((text,[name,value])=>text.replaceAll(`{${name}}`,String(value)),dictionaries[language][key]);
 const canonical=path.endsWith('/')?path+'index.html':path;
 let placed=false;
 const before={insertAdjacentElement(position,element){assert.equal(position,'beforebegin');assert.equal(element,button);placed=true;}};
 const context={URL,document,navigator,window:{caches:{}},location:{pathname:'/EEVL/'+path},t,before,console:{warn(){}},setTimeout:()=>1,clearTimeout(){},fetch:async()=>({ok:true,json:async()=>({simulators:{demo:{path:canonical}}})}),MessageChannel:class{constructor(){this.port1={close(){}};this.port2={send:data=>this.port1.onmessage({data})};}}};
 runInNewContext(source+(custom?'\nsetupOfflineButton({before,translate:t});':'\nsetupOfflineButton();'),context);
 if(custom)assert.equal(placed,true,'custom destination receives the button, outside the language menu');
 return {button,icon,progress,t,registration,control,async settled(){await until(()=>!button.disabled||button.dataset.state==='offlineUnsupported');},click:()=>buttonEvents.click(),language(code){language=code;events.languagechange();},update(){registration.waiting={postMessage(){}};registration.installing={state:'installed',addEventListener(type,fn){fn();}};registrationEvents.updatefound();},replyStatus(){statusPort.send({type:'status',ready:control.ready});},complete(fail=false){control.ready=!fail;preparePort.send(fail?{type:'error',message:'download failed'}:{type:'complete'});}};
}

test('Studio uses its explicit toolbar destination and supports the directory URL and translated state after reload',async()=>{
 for(const path of ['experiments/script-studio/','experiments/script-studio/index.html']){
  const p=page({path,custom:true,ready:true});await p.settled();state(p,'offlineReady');
  for(const lang of ['pt-BR','en','es']){p.language(lang);assert.equal(p.button.title,p.t('offlineReady'));}
 }
});
function state(p,expected){assert.equal(p.button.dataset.state,expected);assert.equal(p.icon.d,expected==='offlineReady'?check:download);assert.equal(p.button.attributes['aria-label'],p.button.title);}

test('shared offline control: download, visible progress, check, reload and retry after error',async()=>{
 const p=page();await p.settled();state(p,'offlineDownload');assert.equal(p.button.title,p.t('offlineDownload'));
 const preparing=p.click();state(p,'offlinePreparing');assert.equal(p.button.disabled,true);assert.equal(p.button.attributes['aria-busy'],'true');
 assert.equal(p.progress.hidden,false);assert.equal(p.progress.textContent,'1/3');assert.equal(p.button.title,p.t('offlineProgress',{done:1,total:3}));
 for(const language of ['pt-BR','es','en']){p.language(language);assert.equal(p.button.title,p.t('offlineProgress',{done:1,total:3}));}
 p.complete();await preparing;state(p,'offlineReady');assert.equal(p.progress.hidden,true);assert.equal(p.button.attributes['aria-busy'],'false');assert.equal(p.button.disabled,false);
 const reloaded=page({ready:p.control.ready});await reloaded.settled();state(reloaded,'offlineReady');
 const failing=p.click();state(p,'offlinePreparing');p.complete(true);await failing;state(p,'offlineError');assert.equal(p.button.disabled,false);
 const retry=p.click();state(p,'offlinePreparing');p.complete();await retry;state(p,'offlineReady');
});

test('unsupported and pending update stay unconfirmed; late old-worker replies cannot restore check',async()=>{
 const unsupported=page({supported:false});state(unsupported,'offlineUnsupported');assert.equal(unsupported.button.disabled,true);
 const waiting=page({ready:true,waiting:true});await waiting.settled();state(waiting,'offlineNeedsUpdate');
 const pending=page({ready:true,holdStatus:true});await tick();pending.update();pending.replyStatus();await pending.settled();state(pending,'offlineNeedsUpdate');
 const p=page({ready:true});await p.settled();state(p,'offlineReady');const preparing=p.click();p.update();p.complete();await preparing;state(p,'offlineNeedsUpdate');
 const currentVersion=page({ready:false});await currentVersion.settled();state(currentVersion,'offlineDownload');const currentPrep=currentVersion.click();currentVersion.complete();await currentPrep;state(currentVersion,'offlineReady');
});

test('shared visual rules use filled gray, green/white check and red with visible focus in both themes',async()=>{
 const css=await readFile(new URL('../assets/css/main.css',import.meta.url),'utf8');
 const rule=selector=>css.slice(css.indexOf(selector+'{')+selector.length+1).split('}')[0];
 assert.match(rule('.offline-button'),/background:#64727c/);assert.match(rule('.offline-button'),/color:#fff/);
 assert.match(rule('.offline-button[data-state=offlineReady]'),/background:#1b7f48/);assert.match(rule('.offline-button[data-state=offlineReady]'),/color:#fff/);
 assert.match(rule('.offline-button[data-state=offlineError]'),/background:#ba3535/);
 assert.match(css,/button:focus-visible[^}]+outline:3px solid var\(--blue\)/);
 assert.doesNotMatch(rule('.offline-button:disabled'),/opacity/);
});
