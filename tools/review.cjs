#!/usr/bin/env node
/* Offline engineering review. The process reads only the explicitly selected
 * inputs, or a registered case resolved by the private evidence index. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
global.CFDReview=require('../review.js');require('../io.js');
const E=require('../engineering.js'),A=require('../engineering-import.js'),Report=require('../engineering-report.js');
const {Library}=require('../verification/regression/store.cjs');
function parse(args){
 const out={files:[],window:{}};
 for(let i=0;i<args.length;i++){
    const x=args[i];
    const value=()=>{if(typeof args[i+1]!=='string'||args[i+1].startsWith('--'))throw Error('Missing value '+x);return args[++i]};
    if(x==='--en')out.en=true;
    else if(x==='--zh')out.en=false;
    else if(x==='--sort')out.sort=true;
    else if(x==='--batch')out.batch=true;
    else if(x==='--extended')out.extended=true;
    else if(x==='--steady')out.regime='steady';
    else if(x==='--temperature-limit'){
      out.threshold=Number(value());if(!Number.isFinite(out.threshold)||out.threshold<=0)throw Error('Invalid temperature limit in K');
    }
    else if(x==='--compare')out.compare=value();
    else if(x==='--purpose')out.purpose=value();
    else if(x==='--case')out.id=value();
    else if(x==='--evidence-root')out.root=value();
    else if(x==='--out')out.out=value();
    else if(['--from','--to','--count'].includes(x)){
       const t=Number(value());if(!Number.isFinite(t))throw Error('Invalid window');out.window[x.slice(2)]=t;
    }else if(x==='--help')out.help=true;
    else if(!x.startsWith('--'))out.files.push(x);else throw Error('Unknown option '+x);
 }
 if(out.purpose&&!['coefficient','functional','cell','residual','same_snapshot','attribution'].includes(out.purpose))throw Error('Unknown comparison basis');
 return out;
}
async function readInput(filename,options){
 const stat=fs.lstatSync(filename);
 if(stat.isFile()&&/\.csv$/i.test(filename)){
   const t=require('../engineering-table.js'),probe=Buffer.alloc(8192),fd=fs.openSync(filename,'r');
   let n=0;try{n=fs.readSync(fd,probe,0,probe.length,0)}finally{fs.closeSync(fd)}
   if(t.recognizes(probe.subarray(0,n).toString('utf8')))return t.fromPath(filename,options);
 }
 if(stat.isSymbolicLink()||!stat.isFile()||stat.size<1||stat.size>96*1024**2)throw Error('Select a local record up to 96 MiB');
 const bytes=fs.readFileSync(filename);
 if(bytes.length!==stat.size)throw Error('Input changed');
 const digest=crypto.createHash('sha256').update(bytes).digest('hex');
 const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 const input=await A.input(raw,path.basename(filename),digest,options);
 return {input,digest};
}
async function run(options){
 if(options.help){console.log('node tools/review.cjs file [--steady] [--compare other.json --purpose coefficient] [--from x --to y] [--out new-folder]\nnode tools/review.cjs --case CASE-ID [--evidence-root folder] [--out new-folder]');return 0}
 if(options.id&&(options.files.length||options.compare)||!options.id&&(!options.files.length||options.files.length>(options.batch?12:1)))throw Error('Select one library case, one file or up to 12 --batch files');
 const out=options.out&&path.resolve(options.out);
 if(out){if(fs.existsSync(out))throw Error('Output already exists');fs.mkdirSync(out,{recursive:true})}
 const other=options.compare?await readInput(options.compare,options):null;
 const result=[];
 let code=0;
 for(const key of options.id?[options.id]:options.files){
  try{
   let input,digest,c=null;
   if(options.id){
     const lib=new Library(options.root,options.extended);const entry=lib.catalog.get(key);
     if(!entry)throw Error('Unknown case');
     c=lib.record(entry);const {raw}=lib.input(c);
     if(!raw)throw Error('MISSING_EVIDENCE');
     input=E.normalize(raw);digest=entry.input;
   }else ({input,digest}=await readInput(key,options));
   const comparison=other?E.compare(input,other.input,options.purpose):null;
   const actual=E.evaluate(input,{window:options.window,lang:options.en?'en':'zh'});
   const full=Report.pack(input,actual,{digest,case_id:c?.case_id,type:c?.source_type,comparison,
      context:c?{provenance:c.raw_evidence,confirmed_cause:c.confirmed_root_cause,cause_evidence:c.cause_evidence,limitations:c.limitations}:null});
   let exit=actual.summary.fail?2:actual.summary.warn||!actual.summary.evaluated||!actual.drag.closed||comparison&&comparison.status!=='COMPARABLE'?3:0;
   let stem;
   if(out){
     stem=String(result.length+1).padStart(2,'0')+'-review';
     const write=(ext,text)=>fs.writeFileSync(path.join(out,stem+ext),text,{flag:'wx'});
     write('.json',JSON.stringify(full,null,2));write('.html',Report.html(full,!options.en));write('.csv',Report.findingsCSV(full));
     if(actual.drag.rows)write('-drag.csv',Report.forceCSV(actual));
   }
   result.push({id:input.source.id,exit,digest,summary:actual.summary,issues:actual.issues.map(t=>t.id),classification:actual.drag.classification,
     comparison:comparison?.status||null,report:stem||null,...(!out?{evidence:full}:{})});
   if(exit===2&&code!==1)code=2;else if(exit===3&&!code)code=3;
  }catch(e){result.push({exit:1,error:String(e.message).slice(0,340)});code=1}
 }
 console.log(JSON.stringify({schema:'CFDLens.Batch/1',version:E.version,results:result,exit:code}));return code;
}
if(require.main===module)Promise.resolve().then(()=>run(parse(process.argv.slice(2)))).then(k=>process.exitCode=k).catch(e=>{
 console.error(String(e.message).slice(0,320));process.exitCode=1
});
module.exports={run,parse,readInput};
