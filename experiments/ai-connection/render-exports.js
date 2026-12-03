import {runRequest} from './runner.js';
window.renderEEVL=async request=>{
 const files=new Map();
 const envelope=await runRequest(request,{onFile:async(meta,blob)=>{
  const base64=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(r.error);r.readAsDataURL(blob);});
  files.set(meta.filename,{...meta,base64});
 }});
 return {envelope,files:[...files.values()]};
};
