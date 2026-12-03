// Browser-local directory infrastructure. No application-specific file extensions or runtime dependencies.
export const imageMime = name => ({svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp'})[String(name).split('.').pop().toLowerCase()] || null;
export function validLeaf(name) {
  return typeof name==='string' && name.length>0 && name.length<=240 && name.trim()===name && name!=='.' && name!=='..' && !/[\\/:*?"<>|\x00-\x1f]/.test(name);
}
export async function listDirectory(parent, prefix='', lang='en') {
  const out=[];
  for await(const [name,handle] of parent.entries()) {
    if(handle.kind!=='file' && handle.kind!=='directory') continue;
    out.push({name,path:prefix?prefix+'/'+name:name,handle,parent,kind:handle.kind});
  }
  return out.sort((a,b)=>Number(b.kind==='directory')-Number(a.kind==='directory')||a.name.localeCompare(b.name,lang,{numeric:true,sensitivity:'base'}));
}
// Read only expanded directories; do not traverse the entire disk on every refresh.
export async function listVisibleDirectory(root, expanded, lang='en', {maxEntries=3000,maxDepth=24}={}) {
  const out=[];
  async function walk(parent,prefix,depth) {
    for(const entry of await listDirectory(parent,prefix,lang)) {
      if(out.length>=maxEntries) return;
      out.push({...entry,depth});
      if(entry.kind==='directory' && expanded.has(entry.path) && depth<maxDepth) {
        try {await walk(entry.handle,entry.path,depth+1);} catch {out.find(e=>e.path===entry.path).unreadable=true;}
      }
    }
  }
  await walk(root,'',0);return out;
}
export async function writeDirectoryFile(root,path,data) {
  const segments=String(path).split('/');
  if(!segments.every(validLeaf))throw new Error('Invalid relative file path');
  let dir=root;const leaf=segments.pop();
  for(const name of segments)dir=await dir.getDirectoryHandle(name,{create:true});
  const h=await dir.getFileHandle(leaf,{create:true});
  const stream=await h.createWritable();
  try{await stream.write(data);await stream.close();}catch(e){try{await stream.abort();}catch{}throw e;}
  return h;
}
export function downloadFile(name,data) {
  const blob=data instanceof Blob?data:new Blob([data],{type:'text/plain;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=name;a.hidden=true;document.body.append(a);
  try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
}
// Copy only after checking that the destination does not exist. Never delete the original on failed copy.
export async function renameDirectoryFile(entry,name) {
  if(!validLeaf(name)||entry.kind!=='file')throw Error('Invalid file name');
  if(name===entry.name)return entry.handle;
  const siblings=await listDirectory(entry.parent);
  if(siblings.some(e=>e.name.toLowerCase()===name.toLowerCase()&&e.name!==entry.name))throw Error('File exists');
  if(typeof entry.handle.move==='function'){await entry.handle.move(name);return entry.handle;}
  if(name.toLowerCase()===entry.name.toLowerCase())throw Error('Unsupported case-only rename');
  const file=await entry.handle.getFile();let created;
  try{created=await writeDirectoryFile(entry.parent,name,file);await entry.parent.removeEntry(entry.name);return created;}
  catch(e){if(created)await entry.parent.removeEntry(name).catch(()=>{});throw e;}
}
// Render SVG only in an img element (never insert SVG markup into the app DOM).
export function createImageViewer({closeLabel='Close',downloadLabel='Download'}={}) {
  const dialog=document.createElement('dialog');dialog.className='eevl-image-viewer';
  const header=document.createElement('header'), title=document.createElement('strong'), download=document.createElement('button'),close=document.createElement('button'),img=document.createElement('img');
  download.type=close.type='button';download.textContent=downloadLabel;close.textContent=closeLabel;
  header.append(title,download,close);dialog.append(header,img);document.body.append(dialog);
  let file=null, revision=0;
  function release(){revision++;file=null;img.removeAttribute('src');}
  dialog.addEventListener('close',release);close.addEventListener('click',()=>dialog.close());download.addEventListener('click',()=>{if(file)downloadFile(file.name,file);});
  return {async open(entry){const mime=imageMime(entry.name);if(!mime)throw Error('Unsupported image');const next=await entry.handle.getFile();if(next.size>20*1024*1024)throw Error('Image too large');release();const token=revision;const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(new Blob([next],{type:mime}));});if(token!==revision)return;file=next;title.textContent=entry.path;img.alt=entry.name;img.src=data;if(!dialog.open)dialog.showModal();},dispose(){release();dialog.remove();}};
}
