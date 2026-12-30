#!/usr/bin/env node
/* The distributable library contains descriptors and synthetic/public inputs.
 * Physical records are optional, operator-selected local evidence only. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const {Library,home,read}=require('../verification/regression/store.cjs');
const {digest,need}=require('../knowledge/schemas/validate.cjs');
const {version:rules}=require('../engineering.js');
function encode(bytes){
 return {bytes:bytes.length,sha256:digest(bytes),data:zlib.deflateSync(bytes,{level:8}).toString('base64')};
}
function generate({privateFile,report,root,extended=false}={}){
 need(!extended||privateFile,"Local extensions are only allowed in a private pack");
 const lib=new Library(root,extended);
 const cards=[],inputs={};
 for(const x of lib.sequence.items){
   const c=lib.record(x);
   if(c.raw_evidence[0].uri.startsWith('store://')||privateFile){
      const f=lib.resolve(c.raw_evidence[0].uri);
      need(f&&fs.statSync(f).size<=24*1024**2,'missing or large packet');
      const buf=fs.readFileSync(f);need(digest(buf)===c.checksum,'input digest failed');
      inputs[c.case_id]=encode(buf);
   }
   cards.push(c);
 }
 let summary=null;
 if(report){
    const q=read(report);
    need(q.schema==='CFDLens.Verification/1'&&q.datasetSHA256===lib.sequence.sha256&&q.ruleVersion===rules,'stale verification report');
    summary={...q,tests:undefined,selection:{scope:q.scope},browser:q.browser?{engine:q.browser.engine,version:q.browser.version,status:q.browser.status}:undefined,
      results:q.results.map(v=>({case_id:v.case_id,outcome:v.outcome,status:v.status,
      ms:v.ms,decision:v.decision,target:v.target})),commands:q.commands.map(({name,status,ms,level,exit})=>({name,status,ms,level,exit})),
      failures:q.failures.map(v=>({id:v.id,outcome:v.outcome})),delta:undefined,historical:q.historical};
    summary.fileSHA256=digest(fs.readFileSync(report));
 }
 const metadata=JSON.stringify({cards,summary,version:lib.sequence.version,hash:lib.sequence.sha256});
 if(!privateFile)need(!/(?:[A-Z]:\\\\|[A-Z]:\/(?!\/)|\/Users\/|\/home\/|\\\\Users\\\\)/.test(metadata),'Local path in redistributable metadata');
 const compressed=encode(Buffer.from(metadata));
 const file=privateFile?path.resolve(privateFile):path.join(home,'knowledge-pack.js');
 if(privateFile){
    const real=fs.realpathSync.native(path.dirname(file)),rel=path.relative(home,real);
    need((rel.startsWith('..'+path.sep)||path.isAbsolute(rel))&&file.endsWith('.private.js')&&!fs.existsSync(file),'private output must be a new .private.js outside the source tree');
 }
 const js="'use strict';\nwindow.CFDKnowledgePack="+JSON.stringify({schema:'CFDLens.LibraryPack/1',private:!!privateFile,compressed,inputs})+';\n';
 need(!/<\/script/i.test(js),'inline safety');fs.writeFileSync(file,js);
 return {cases:cards.length,programInputs:Object.keys(inputs).length,bytes:Buffer.byteLength(js),sha256:digest(js)};
}
if(require.main===module){
 const args=process.argv.slice(2),v=k=>args.includes(k)?args[args.indexOf(k)+1]:undefined;
 console.log(JSON.stringify(generate({privateFile:v('--private'),report:v('--report'),root:v('--evidence-root'),extended:args.includes('--extended')})));
}
module.exports={generate};
