import test from 'node:test';
import assert from 'node:assert/strict';
import {createVirtualFiles,encodeVirtualFiles,decodeVirtualFiles,validateFilePath,inferFileMime,sha256Bytes,bytesToBase64,base64ToBytes} from '../assets/js/virtual-files.js';
test('UTF-8, PNG, SVG and arbitrary binary roundtrip without changing bytes',async()=>{
 const store=createVirtualFiles();
 const png=base64ToBytes('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=');
 const raw=Uint8Array.from({length:256},(_,i)=>i);
 store.write('dados/medição.csv','tensão,corrente\n1,2\n');store.write('figures/pixel.png',png);
 store.write('figures/curva.svg','<svg xmlns="http://www.w3.org/2000/svg"/>');
 store.write('data.bin',raw);store.write('empty.txt','');
 const bundle=await encodeVirtualFiles(store),out=await decodeVirtualFiles(JSON.parse(JSON.stringify(bundle)));
 assert.deepEqual(out.list(),store.list());
 for(const {filename} of store.list())assert.deepEqual(out.read(filename),store.read(filename));
 assert.equal(out.readText('dados/medição.csv'),'tensão,corrente\n1,2\n');
 assert.equal(inferFileMime('data.constructor'),'application/octet-stream');
 assert.equal(await sha256Bytes('abc'),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
test('portable relative paths, collisions, explicit overwrite and memory isolation',()=>{
 for(const p of ['', '/x','../x','a/../b','a//b','a\\b','C:/x','a/CON.txt','a.','a/\u0000','a/ x','e\u0301.txt'])assert.throws(()=>validateFilePath(p));
 const s=createVirtualFiles(),buf=new Uint8Array([1,2]);s.write('a/b.bin',buf);buf[0]=9;
 assert.throws(()=>s.write('A/B.bin','x',{overwrite:true}));assert.throws(()=>s.write('a','x'));assert.throws(()=>s.write('a/b.bin/c','x'));assert.throws(()=>s.write('a/b.bin','x'));
 const copy=s.read('a/b.bin');copy.bytes[0]=8;assert.deepEqual([...s.read('a/b.bin').bytes],[1,2]);
 s.write('a/b.bin','ok',{overwrite:true});assert.equal(s.readText('a/b.bin'),'ok');assert.equal(s.totalBytes,2);assert.equal(s.remove('a/b.bin'),true);assert.equal(s.count,0);
});
test('reject malformed encoding, modified content, sizes, duplicates and quotas',async()=>{
 const s=createVirtualFiles({maxFiles:2,maxFileBytes:3,maxTotalBytes:4});s.write('a','abc');assert.throws(()=>s.write('b','xy'));s.write('b','x');assert.throws(()=>s.write('c',''));assert.throws(()=>s.write('a','abcd',{overwrite:true}));assert.equal(s.totalBytes,4);
 const b=await encodeVirtualFiles(s);const corrupt=structuredClone(b);corrupt.files[0].content=bytesToBase64('xyz');await assert.rejects(decodeVirtualFiles(corrupt),/integrity/);
 const wrong=structuredClone(b);wrong.files[0].size=2;await assert.rejects(decodeVirtualFiles(wrong));
 await assert.rejects(decodeVirtualFiles({...b,files:[b.files[0],b.files[0]]}));
 await assert.rejects(decodeVirtualFiles(b,{maxTotalBytes:3}));
 for(const x of ['a','YQ=','YQ==\n','YR==','===='])assert.throws(()=>base64ToBytes(x));
 assert.deepEqual([...base64ToBytes('YQ==',1)],[97]);assert.throws(()=>base64ToBytes('YWI=',1));
});
