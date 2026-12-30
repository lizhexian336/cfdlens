'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {Library,home,read,fileHash}=require('./store.cjs');
const {digest}=require('../../knowledge/schemas/validate.cjs');
const oracle=require('../oracle/reference.cjs');
const E=require('../../engineering.js'),reporter=require('../../engineering-report.js');
function run(folder,options={}){
 const checks=[];
 function test(title,x,y,level=4){checks.push({level,title,observed:x,reference:y,pass:x===y})}
 const lib=new Library(options.root);
 const id='CFDLENS-CONV-001-B-DLR13',entry=lib.catalog.get(id);
 const row=lib.record(entry);
 if(!lib.external||!fs.existsSync(lib.resolve(row.raw_evidence[0].uri))){
    return {tests:[{title:'Real SIM case workflow',level:4,pass:false,missing:true}]};
 }
 const args=[path.join(home,'tools/review.cjs'),'--case',id,'--out',folder,'--evidence-root',lib.external];
 const proc=spawnSync(process.execPath,args,{cwd:home,timeout:90000,maxBuffer:1024**2,encoding:'utf8',windowsHide:true});
 test('Real workflow returns failed engineering result',proc.status,2);
 if(!proc.stdout||!fs.existsSync(folder))return {tests:checks};
 const input=read(lib.resolve(row.raw_evidence[0].uri)),files=fs.readdirSync(folder).sort();
 const summary=JSON.parse(proc.stdout).results[0];
 const full=read(path.join(folder,'01-review.json'));
 const html=fs.readFileSync(path.join(folder,'01-review.html'),'utf8');
 const csv=fs.readFileSync(path.join(folder,'01-review.csv'),'utf8');
 const drag=fs.readFileSync(path.join(folder,'01-review-drag.csv'),'utf8').trim().split(/\r?\n/).slice(1);
 const review=E.evaluate(input);
 test('Four workflow exports',files.length,4,1);
 test('Immutable input checksum',summary.digest,entry.input,1);
 test('Recomputed API and CLI agree',JSON.stringify(full.analysis),JSON.stringify(review),4);
 if(checks.at(-1).pass){checks.at(-1).observed=digest(Buffer.from(checks.at(-1).observed));checks.at(-1).reference=checks.at(-1).observed}
 test('Full re-import keeps decisions',E.evaluate(full.engineering).issues.map(t=>t.id).join(','),review.issues.map(t=>t.id).join(','));
 test('Offline report text contains escaped rule evidence',html.includes(row.target)&&html.includes(entry.input)&&html.includes('CONFIRMED_CAUSE'),true,1);
 test('No executable script from report strings',/<(?:script|iframe|object|embed)\b/i.test(html),false,1);
 test('All statuses exported',review.checks.every(t=>csv.includes(t.id)&&csv.includes(t.status)),true,1);
 test('CLI retained signed samples',drag.length,50,2);
 const valid=drag.every((t,i)=>{
  const a=t.split(',');const j=input.history.cd.length-50+i;
  return +a[1]===input.history.iteration[j]&&+a[2]===input.history.cd[j]&&+a[3]===input.history.cdp[j]&&+a[4]===input.history.cdf[j];
 });
 test('Direct comparison with signed archive rows',valid,true,2);
 const mutation=structuredClone(review);mutation.drag.statistics.cd.mean+=.01;
 test('Numeric oracle rejects poisoned report',oracle.audit(row,input,mutation).tests.some(t=>!t.pass&&t.title==='cd mean'),true,2);
 const wrong=structuredClone(review);wrong.issues=wrong.issues.filter(t=>t.id!==row.target);
 test('Diagnostic oracle rejects missing finding',oracle.audit(row,input,wrong).tests.some(t=>!t.pass&&t.title.startsWith('expected ')),true);
 const unsafe=structuredClone(review);unsafe.issues[0].confirmedCause='Unsupported';
 test('Attribution audit rejects an invented cause',oracle.audit(row,input,unsafe).tests.some(t=>!t.pass&&t.title==='no invented cause'),true,3);
 const csv0=reporter.forceCSV(review);
 test('API/CLI export equality',csv0,fs.readFileSync(path.join(folder,'01-review-drag.csv'),'utf8'),2);
 if(checks.at(-1).pass){checks.at(-1).observed='same';checks.at(-1).reference='same'}
 return {tests:checks,files:Object.fromEntries(files.map(f=>[f,fileHash(path.join(folder,f))]))};
}
module.exports={run};
