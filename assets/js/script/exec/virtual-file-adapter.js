// Script Studio-specific adapter: shared byte stores <-> existing Worker messages.
// Transport decoding/encoding is performed by the caller, not the script runtime.
import {createVirtualFiles,validateFilePath} from '../../virtual-files.js';
export function virtualRunFiles(store) {
 return store.list().map(({filename})=>store.read(filename));
}
export function createScriptFileOutputs() {
 const store=createVirtualFiles();
 const pending=new Map();
 return {
  store,
  accept(message){
   if(message.type==='files-out'){
    for(const [name,text] of Object.entries(message.files)){
     if(typeof text!=='string')throw new TypeError('Invalid script text output');
     store.write(name,text,{overwrite:true});
    }
   }else if(message.type==='fig-export'){
    for(const request of message.requests){
     validateFilePath(request.filename);pending.set(request.filename,request);
    }
   }
  },
  figureRequests(){return [...pending.values()];},
  async acceptFigure(request,blob){
   if(!['image/png','image/svg+xml'].includes(blob.type))throw new TypeError('Invalid figure MIME');
   if(blob.size>20*1024*1024)throw new RangeError('Figure too large');
   store.write(request.filename,new Uint8Array(await blob.arrayBuffer()),{mime:blob.type,overwrite:true});
   if(pending.get(request.filename)===request)pending.delete(request.filename);
  }
 };
}
