/* Real inputs in separate bounded processes. RSS maxima are per-process and
 * include Node startup; no double-counting concurrent processes or private pages. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {performance}=require('node:perf_hooks');
const {Library,clean}=require('./store.cjs');
const historical=require('../benchmarks/historical-v030.json').items;
const jobs=['THERMAL-CELLS','CRM20.json','M020_A04.json','OpenFOAM-wing-audit.json','V1-tyres.json','Volume-Bend.vtu.json'];
async function child(key,folder){
 const lib=new Library(folder);
 if(!jobs.includes(key))throw Error('Unknown task');
 const field=key===jobs[0];
 const input=field?lib.resolve('local://witness/THERMAL-CELLS'):lib.external&&clean(lib.external,'legacy/'+key);
 if(!input||!fs.existsSync(input))return {key,missing:true};
 const bytes=fs.statSync(input).size;
 const prod=require('../../engineering.js'),t=performance.now();
 let x,stats;
 if(field){
   const {input:doc,digest}=await require('../../engineering-table.js').fromPath(input,{threshold:600});
   const elapsed=performance.now()-t,r=prod.evaluate(doc),s=doc.trace[0],z=doc.locations[0];
   x={key,bytes,format:'CSV',solver:'STAR-CCM+',domain:'external aero / temperature',digest,rows:s.rows,
     manifest:doc.source.blockManifestSHA256,readMs:elapsed,hotRow:z.id,hotValue:z.value,minimum:s.minimum.value,
     count:s.exceeded,issued:r.issues.some(i=>i.id==='THERMAL.HOT'),idType:z.idType};
 }else{
   if(bytes>96*1024**2)throw Error('Invalid record length');
   global.CFDReview=require('../../review.js');require('../../io.js');
   const buf=fs.readFileSync(input),digest=require('node:crypto').createHash('sha256').update(buf).digest('hex');
   const doc=await global.CFDInput.report(JSON.parse(buf));
   const elapsed=performance.now()-t;
   const eng=require('../../engineering-link.js').sample(doc);
   const result=prod.evaluate(eng);
   const drag=result.drag;
   x={key,bytes,format:'FoamLab 0.3 JSON',solver:eng.source.solver,digest,
    domain:key.startsWith('V1')?'ground vehicle':key.startsWith('Volume')?'field geometry':'external aero',
    rows:doc.values?.length??null,rules:result.checks.length,drag:drag.classification,readMs:elapsed};
 }
 return {...x,totalMs:performance.now()-t,peakMiB:process.resourceUsage().maxRSS/1024};
}
function run(options){
 const lib=new Library(options.root),tests=[],rows=[];
 const test=(title,observed,expected,pass=observed===expected,missing=false)=>tests.push({level:5,title,observed,reference:expected,pass,missing});
 const card=lib.record(lib.catalog.get('CFDLENS-THERMAL-039-B-HOT-100'));
 const witness=card.raw_evidence.find(t=>t.uri.endsWith('THERMAL-CELLS'));
 for(const key of jobs){
    const t=performance.now();
    const p=spawnSync(process.execPath,['--max-old-space-size=256',__filename,key,...(lib.external?[lib.external]:[])],
      {encoding:'utf8',windowsHide:true,timeout:150000,maxBuffer:1024**2});
    if(p.status!==0){test('benchmark '+key,String(p.stderr||p.error).slice(0,400),'completed',false);continue}
    const z=JSON.parse(p.stdout);
    if(z.missing){test('benchmark '+key,'missing','available',false,true);continue}
    z.wallMs=performance.now()-t;
    rows.push(z);
    const old=historical.find(r=>r.input===key);
    test(key+' byte identity',z.digest,old?.sha256||witness.sha256);
    test(key+' data rows',z.rows,old?old.count:2152607);
    if(old)test(key+' rule count',z.rules,57);
    else{
      test('temperature row number, not solver ID',z.idType,'CSV_LINE');
      test('temperature maximum row',z.hotRow,80142);
      test('temperature minimum',z.minimum,100);
      test('temperature maximum, K',z.hotValue,992.5783828878403);
      test('thermal review exceedances',z.count,2);
      test('thermal threshold check',z.issued,true);
    }
 }
 return {tests,rows};
}
if(require.main===module)child(process.argv[2],process.argv[3]).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e.stack);process.exitCode=1});
module.exports={run};
