/* Streaming, one saved CSV field. No pressure-datum or topology assumptions.
 * Browser and Node process the same byte blocks. Standard whole-file SHA-256
 * is available in Node; the browser labels its ordered chunk manifest separately.
 */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const D=node?require('./engineering-data.js'):root.CFDEngineeringData;
 const limit=1024**3,block=1024**2,cap=24;
 const required=['Temperature (K)','X (m)','Y (m)','Z (m)'];
 const ensure=(x,m)=>{if(!x)throw Error(m)};
 const names=s=>s.replace(/^\uFEFF/,'').split(/\r?\n/,1)[0].split(',').map(x=>x.trim().replace(/^"([^"]*)"$/,'$1'));
 function recognizes(first){
   const h=names(first);
   return required.every(k=>h.includes(k));
 }
 const numeric=/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
 const hex=u=>Array.from(new Uint8Array(u),b=>b.toString(16).padStart(2,'0')).join('');
 const digest=async bytes=>hex(await globalThis.crypto.subtle.digest('SHA-256',bytes));
 async function scan({size,read,name,threshold=null,progress=()=>{},signal=null}){
   ensure(Number.isSafeInteger(size)&&size>0&&size<=limit,'Temperature CSV · 1 GiB maximum');
   ensure(threshold===null||D.finite(threshold)&&threshold>0,'Positive temperature review limit required (K)');
   const full=node?require('node:crypto').createHash('sha256'):null;
   const dec=new TextDecoder('utf8',{fatal:true}),parts=[];
   let tail='',head=null,indices=null,rows=0,minimum=Infinity,lowest=null,excess=0,invalid=0;
   const hot=[];
   const cancel=()=>ensure(!signal?.aborted,'已取消读取 / Read cancelled');
   function feed(line){
     ensure(line.length<=8192,'Field CSV line exceeds 8192 characters');
     if(!head){
       head=names(line);
       ensure(recognizes(line)&&head.length<=64&&new Set(head).size===head.length&&head.every(t=>t&&!t.includes('"')),'Require unique Temperature (K), X (m), Y (m), Z (m) columns');
       indices=required.map(x=>head.indexOf(x));return;
     }
     ensure(++rows<=10000000,'10 million rows maximum');
     const fields=line.split(',');
     const bad=()=>{throw Error('Invalid temperature field CSV row '+(rows+1))};
     if(fields.length!==head.length)bad();
     const values=[];
     for(const k of indices){
       const x=fields[k].trim();
       if(!numeric.test(x)||!D.finite(+x))bad();values.push(+x);
     }
     const value=values[0];
     if(value<=0)invalid++;
     if(threshold!=null&&value>threshold)excess++;
     if(value>=minimum&&hot.length>=cap&&value<=hot[cap-1].value)return;
     const item={kind:'temperature',idType:'CSV_LINE',id:rows+1,index:rows-1,position:values.slice(1),value,unit:'K',limit:threshold,
       method:'export row · no solver entity mapping'};
     if(value<minimum){minimum=value;lowest=item}
     if(hot.length<cap||value>hot[cap-1].value){
       hot.push(item);hot.sort((a,b)=>b.value-a.value||a.id-b.id);
       if(hot.length>cap)hot.pop();
     }
   }
   for(let i=0;i<size;i+=block){
     cancel();const end=Math.min(i+block,size),buf=await read(i,end);
     ensure(buf.byteLength===end-i,'Field changed during read');cancel();
     full?.update(buf);parts.push(await digest(buf));
     const s=tail+dec.decode(buf,{stream:end<size});let start=0;
     for(;;){
       const j=s.indexOf('\n',start);if(j<0)break;
       feed(s.slice(start,j>start&&s.charCodeAt(j-1)===13?j-1:j));start=j+1;
     }
     tail=s.slice(start);ensure(tail.length<=8192,'Field CSV row too long');
     await progress({bytes:end,size,rows});
   }
   if(tail)feed(tail);
   cancel();ensure(rows>0,'Empty field');
   const chunkManifest={schema:'CFDLens.SHA256Blocks/1',block,size,sha256:parts};
   const content=await digest(new TextEncoder().encode(JSON.stringify(chunkManifest)));
   const sha=full?full.digest('hex'):parts.length===1?parts[0]:null;
   const d=D.empty(D.source('CSV','csv',name,null,sha));
   d.source.blockManifestSHA256=content;
   d.trace.push({operation:'Temperature extrema',columns:head,used:required,rows,threshold_K:threshold,exceeded:threshold==null?null:excess,
     nonpositive_K:invalid,minimum:lowest,retainedHotRows:hot.length,chunkManifest,
     registration:'CSV_LINE is 1-based including the header. No mapping to a cell, wall or CFD step. The temperature type was not inferred.'});
   d.thermal={maximum:{value:hot[0].value,unit:'K',from:'CSV Temperature (K)'},minimum:{value:minimum,unit:'K',from:'CSV Temperature (K)'},
      basis:threshold==null?'unreviewed':'declared',limit:threshold==null?null:{value:threshold,unit:'K',from:'operator review criterion'}};
   d.locations=hot;
   cancel();return {input:D.normalize(d),digest:sha};
 }
 async function fromFile(file,options={}){
   return scan({size:file.size,name:file.name,read:async(i,j)=>new Uint8Array(await file.slice(i,j).arrayBuffer()),
      threshold:options.threshold,signal:options.signal,progress:options.progress});
 }
 async function fromPath(file,options={}){
   ensure(node,'Node only');
   const fs=require('node:fs'),path=require('node:path');
   ensure(fs.lstatSync(file).isFile(),'Select a local regular file');
   const f=await fs.promises.open(file,'r');
   try{
     const before=await f.stat(),bin=Buffer.allocUnsafe(block);
     const result=await scan({size:before.size,name:path.basename(file),threshold:options.threshold,
        progress:options.progress,signal:options.signal,read:async(i,j)=>{
          const {bytesRead}=await f.read(bin,0,j-i,i);return bin.subarray(0,bytesRead);
        }});
     const after=await f.stat();
     ensure(before.mtimeMs===after.mtimeMs&&before.size===after.size,'Field changed during read');
     return result;
   }finally{await f.close()}
 }
 const api={fromFile,fromPath,recognizes,scan,limit};
 if(node)module.exports=api;else root.CFDEngineeringTable=api;
})(globalThis);
