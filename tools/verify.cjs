#!/usr/bin/env node
/* Deterministic local verification. No downloads, solver or remote changes. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process'),crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {home,fileHash,read}=require('../verification/regression/store.cjs');
const {run:cases}=require('../verification/regression/cases.cjs');
const {save}=require('../verification/regression/report.cjs');
const {version:ruleVersion}=require('../engineering.js');
const {need}=require('../knowledge/schemas/validate.cjs');
function otherAlerts(rows){
  const groups=new Map();
  for(const row of rows){
    if(row.role!=='control'||row.label!=='negative')continue;
    const key=row.partition+'/'+row.type;
    if(!groups.has(key))groups.set(key,{partition:row.partition,type:row.type,controls:0,withOtherAlerts:0,missing:0,others:{}});
    const bucket=groups.get(key);
    if(!Array.isArray(row.alerts)){bucket.missing++;continue}
    bucket.controls++;
    const alerts=new Set(row.alerts.filter(x=>x!==row.target));
    if(alerts.size)bucket.withOtherAlerts++;
    for(const id of alerts)bucket.others[id]=(bucket.others[id]||0)+1;
  }
  return Array.from(groups.values());
}
const git=(...a)=>{const r=cp.spawnSync('git',a,{cwd:home,windowsHide:true,encoding:'utf8',maxBuffer:12*1024**2});return r.status===0?r.stdout.trim():null};
const walk=(dir,prefix='')=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>{
 const k=prefix+x.name;if(x.name.startsWith('.')||x.isSymbolicLink()||['node_modules','LocalData','verification/reports/runtime'].includes(k))return [];
 if(x.isDirectory())return walk(path.join(dir,x.name),k+'/');
 return /\.(?:js|cjs|cs|css|py|zip|json|html|svg)$/.test(x.name)&&!/\.private\.|^knowledge\/(?:cases|controls|evidence)\//.test(k)?[k]:[];
});
function snapshot(){
 const hash=crypto.createHash('sha256');
 for(const p of walk(home).sort())hash.update(p+'\0'+fileHash(path.join(home,p))+'\n');
 return {branch:git('branch','--show-current'),commit:git('rev-parse','HEAD')||'exported snapshot',
   dirty:!!git('status','--porcelain'),snapshot:hash.digest('hex')};
}
function options(args){
 const result={};
 const values=['category','solver','case','type','rule','partition','out','compare','python','desktop','evidence-root'];
 for(let i=0;i<args.length;i++){
   const k=args[i].slice(2);
   if(args[i].startsWith('--')&&values.includes(k)){
     const v=args[++i];need(v&&!v.startsWith('--'),'Missing '+k);
     result[k==='evidence-root'?'root':k]=v;
   }else if(['--cases-only','--full','--help','--benchmark','--browser','--native','--extended','--aerospace'].includes(args[i]))result[k]=true;
   else throw Error('Unknown option '+args[i]);
 }
 need(!result.partition||['development','holdout','all'].includes(result.partition),'Invalid partition');
 need(!result['cases-only']||!result.full,'Select one mode');
 need(!(result.native||result.aerospace)||!result['cases-only'],'Native file tests need a full run');
 return result;
}
const levelScope=['','结构与摘要，含应拒绝输入','重算、统计和时间积分','物理不变量与缺证降级','指定诊断目标与反例','格式迁移与同值传输，不含真实双求解器同工况精度确认','原件与测点误差复算，不作设计验收','旧版归档载入和状态保留'];
function counts(rows){
 const count=k=>rows.filter(z=>z===k).length;
 return {total:rows.length,pass:count('PASS'),fail:count('FAIL'),missing:count('MISSING_EVIDENCE'),skipped:count('SKIPPED')};
}
function state(s){return s.fail?'FAIL':s.missing?'MISSING_EVIDENCE':s.skipped?'PARTIAL':s.total?'PASS':'NOT_RUN'}
function calc(t){return t.missing?'MISSING_EVIDENCE':t.skipped?'SKIPPED':t.pass?'PASS':'FAIL'}
function compare(before,current){
 const priors=new Map(before.results.map(t=>[t.case_id,t]));
 const out=[];
 for(const row of current.results){
    const t=priors.get(row.case_id);
    out.push({id:row.case_id,before:t?.outcome||'NEW',after:row.outcome,inputBefore:t?.input||null,inputAfter:row.input});
    priors.delete(row.case_id);
 }
 for(const t of priors.values())out.push({id:t.case_id,before:t.outcome,after:'NOT_SELECTED',inputBefore:t.input,inputAfter:null});
 return out;
}
async function run(options){
 if(!Object.keys(options).length)options['cases-only']=true;
 if(options.help){
   console.log('node tools/verify.cjs [--category FORCE] [--solver OpenFOAM] [--type A] [--case CFDLENS-...] [--rule FORCE.CLOSURE]\n'+
     '[--partition development|holdout|all] [--evidence-root dir] [--compare previous/report.json] [--out new-dir] [--cases-only|--full]\n'+
     '[--desktop path] [--python path] [--browser] [--benchmark] [--extended] [--native]. Exit 0 passed, 1 unexpected failure, 2 usage, 3 missing or skipped.');
   return 0;
 }
 const before=new Date(),start=performance.now(),filtered=Boolean(options.category||options.case||options.solver||options.type||options.rule);
 const full=options.full||options.native||options.aerospace||!filtered&&!options['cases-only'];
 const directory=path.resolve(options.out||path.join(process.env.CFDLENS_STAGE||path.join(home,'verification/reports/runtime'),
     'verify-'+before.toISOString().replace(/[-:.]/g,'')+'-'+process.pid));
 need(!fs.existsSync(directory),'Select a fresh output folder. Existing evidence is immutable.');
 const gitState=snapshot();
 const previous=options.compare?read(options.compare):null;
 if(previous)need(previous.schema==='CFDLens.Verification/1'&&Array.isArray(previous.results),'Unexpected comparison file');
 const data=cases(options);
 fs.mkdirSync(directory,{recursive:true});
 const {root,desktop,python,out,...selection}=options;
 const result={schema:'CFDLens.Verification/1',software:fs.readFileSync(path.join(home,'desktop/VERSION'),'utf8').trim(),
   git:gitState,time:{utc:before.toISOString(),zone:Intl.DateTimeFormat().resolvedOptions().timeZone},selection,
   environment:{node:process.version,platform:os.platform(),arch:os.arch(),release:os.release(),cores:os.cpus().length,
    ramMiB:Math.round(os.totalmem()/1048576)},...data,commands:[],historical:[],delta:[],scope:full?'full':'selection'};
 const add=checks=>{result.tests.push(...checks)};
 result.offTarget=otherAlerts(result.results);
 if(options.benchmark||full){
   try{
     const perf=require('../verification/regression/performance.cjs').run(options);
     result.performance=perf.rows;add(perf.tests);
   }catch(e){add([{title:'registered performance samples',pass:false,level:5,observed:e.message,reference:'completed'}])}
 }
 const runCommand=(name,program,args,level,limits={})=>{
   const t=performance.now();
   const p=cp.spawnSync(program,args,{cwd:home,timeout:limits.timeout||210000,maxBuffer:4*1024**2,
         encoding:'utf8',windowsHide:true,env:{...process.env,...limits.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1'}});
   const log=(p.stdout||'')+(p.stderr||'')+(p.error?.message||'');
   const note=p.error?.code==='ENOENT'?'missing executable':log.trim().split('\n').slice(-2).join(' ').slice(0,230);
   const outcome=p.status===0?'PASS':p.error?.code==='ENOENT'||limits.missingCode===3&&p.status===3?'MISSING_EVIDENCE':'FAIL';
   const file=name.replace(/[^a-z0-9.-]/gi,'-')+'.txt';
   fs.writeFileSync(path.join(directory,file),log,{flag:'wx'});
   result.commands.push({name,level,exit:p.status,status:outcome,note,ms:performance.now()-t,log:file});
 };
 if(full){
   for(const [name,level,fn]of [
    ['metamorphic and numerical',3,()=>require('../verification/regression/challenge.cjs').run()],
    ['raw source witnesses',6,()=>require('../verification/oracle/native.cjs').run(options)],
    ['external mesh-gate replay',4,()=>{
       const external=require('../verification/regression/external-mesh.cjs').run(options);
       result.externalMesh={...external,tests:undefined,scope:'H2 post-fix regression; not a second blind estimate'};
       return external.tests;
    }],
    ['real workflow',4,()=>{
       const r=require('../verification/regression/workflow.cjs').run(path.join(directory,'pipeline'),options);
       result.pipeline=r.files||null;return r.tests;
    }],
    ['private case registration',1,()=>require('../verification/regression/local-cases.cjs').run(path.join(directory,'intake'),options)],
    ['transport and legacy',7,async()=>{
       const r=await require('../verification/regression/transport.cjs').run(options);
       result.historical=r.historical;result.previousCommit=r.legacy;return r.tests;
    }]
   ]){
      try{add(await fn())}catch(e){add([{title:name,pass:false,level,observed:e.message,reference:'completed'}])}
   }
   const py=python||process.env.CFDLENS_PYTHON|| (process.platform==='win32'?'python':'python3');
   const installed=desktop||process.env.CFDLENS_DESKTOP;
   const tests=['run','post','flight','engineering-boundaries','engineering-regions','mesh-import','temperature'];
   for(const t of tests)runCommand('node-'+t,process.execPath,['tests/'+t+'.cjs'],t==='run'?7:3);
   for(const t of ['mesh_native','wall_geometry','monitor_links','curve_identity'])
     runCommand('python-'+t,py,['-B','-I','-X','utf8','tests/'+t+'.py'],t==='monitor_links'?1:2);
   if(installed&&fs.existsSync(path.join(installed,'runtime/python.exe')))
     runCommand('desktop-smoke',py,['-B','-I','-X','utf8','desktop/smoke.py',path.resolve(installed)],7);
   else result.commands.push({name:'desktop-smoke',status:'SKIPPED',level:7,exit:null,note:'provide --desktop or CFDLENS_DESKTOP',ms:0});
   if(options.aerospace){
     const folder=process.env.CFDLENS_AEROSPACE_ROOT;
     for(const key of ['wing','1200','1600','rotor']){
       if(!folder)result.commands.push({name:'aero-'+key,status:'MISSING_EVIDENCE',level:6,exit:3,note:'Set CFDLENS_AEROSPACE_ROOT',ms:0});
       else runCommand('aero-'+key,process.execPath,['--max-old-space-size=684','tests/flight-replay.cjs',folder,key,path.join(directory,'aero-'+key+'.json')],6,{missingCode:3});
     }
   }
   if(options.native){
     const lib=new (require('../verification/regression/store.cjs').Library)(options.root);
     result.native=[];
     for(const k of ['DLR09','DLR13','CRM20']){
       const folder=path.join(directory,'native-'+k);
       if(!installed||!fs.existsSync(path.join(installed,'runtime/python.exe'))||!lib.external){
         result.commands.push({name:'native-'+k,status:'MISSING_EVIDENCE',level:7,exit:null,note:'Specify desktop package and registered evidence directory',ms:0});continue;
       }
       runCommand('native-'+k,process.execPath,['--max-old-space-size=448','tests/native-workflow.cjs',folder,
         path.resolve(installed),path.resolve(lib.external),k],7,{timeout:720000,missingCode:3});
       const file=path.join(folder,'checks.json');
       if(fs.existsSync(file)){
         const r=read(file);
         result.native.push({case:k,state:r.status,digest:r.source,bytes:r.bytes,passedChecks:r.checks?.length??0,
           count:r.count,last:r.last,worker:r.worker,steps:r.steps?.map(t=>({op:t.op,ms:t.elapsedMs}))});
       }
       if(k==='DLR13'&&(options.browser||process.env.CFDLENS_BROWSER_TEST==='1')){
         const overlay=path.join(folder,'tunnel-overlay.private.json');
         if(fs.existsSync(overlay)){
           runCommand('browser-native',process.execPath,['tests/browser-native.cjs',path.join(directory,'browser-native'),
             path.join(home,'index.html'),overlay,lib.registry.DLR13.sha256],5,{timeout:260000});
         }else result.commands.push({name:'browser-native',level:5,status:'MISSING_EVIDENCE',note:'DLR13 overlay unavailable',exit:null,ms:0});
       }
     }
   }
   if(options.browser||process.env.CFDLENS_BROWSER_TEST==='1'){
     const library=new (require('../verification/regression/store.cjs').Library)(options.root);
     const field=library.resolve('local://witness/THERMAL-CELLS');
     const canTestField=result.performance?.some(t=>t.key==='THERMAL-CELLS');
     const env={CFDLENS_TEST_FIELD:field&&canTestField?field:'',CFDLENS_TEST_RECEIPT:options.compare&&previous.ruleVersion===result.ruleVersion&&previous.datasetSHA256===result.datasetSHA256?path.resolve(options.compare):''};
     runCommand('browser-review',process.execPath,['tests/browser-review.cjs',path.join(directory,'browser')],5,{timeout:240000,env});
     const proof=path.join(directory,'browser','checks.json');
     if(fs.existsSync(proof)){
       const v=read(proof);result.browser={...v,reason:undefined,last:undefined};
       if(canTestField)add([{level:5,title:'Browser and CLI thermal CSV ordered blocks',pass:!!v.manifest&&v.manifest===result.performance.find(t=>t.key==='THERMAL-CELLS').manifest,
         observed:v.manifest,reference:result.performance.find(t=>t.key==='THERMAL-CELLS').manifest}]);
     }
   }else result.commands.push({name:'browser-review',status:'SKIPPED',level:5,exit:null,note:'browser test not configured; --browser',ms:0});
 }
 result.summary={cases:counts(result.results.map(t=>t.outcome)),assertions:counts(result.tests.map(calc)),commands:counts(result.commands.map(t=>t.status))};
 result.levels=levelScope.slice(1).map((scope,i)=>{
   const rows=[...result.tests.filter(t=>t.level===i+1).map(calc),...result.commands.filter(t=>t.level===i+1).map(c=>c.status)];
   if(i===0)rows.push(...result.results.filter(t=>t.outcome==='MISSING_EVIDENCE').map(t=>t.outcome));
   const count=counts(rows);
   return {level:i+1,scope,...count,state:state(count)};
 });
 const outcomes=[...result.results.map(x=>x.outcome),...result.tests.map(calc),...result.commands.map(c=>c.status)];
 result.state=state(counts(outcomes));
 result.failures=[
   ...result.results.filter(t=>t.outcome!=='PASS').map(t=>({id:t.case_id,outcome:t.outcome,reason:t.reason})),
   ...result.tests.filter(t=>calc(t)!=='PASS').map(t=>({id:(t.case_id||'L'+t.level)+' / '+t.title,outcome:calc(t),reason:JSON.stringify([t.observed,t.reference]).slice(0,480)})),
   ...result.commands.filter(t=>t.status!=='PASS').map(t=>({id:t.name,outcome:t.status,reason:t.note}))];
 if(previous)result.delta=compare(previous,result);
 result.elapsedMs=performance.now()-start;result.time.endUTC=new Date().toISOString();
 result.peakRSSMiB=process.resourceUsage().maxRSS/1024;
 result.exit=result.state==='PASS'?0:result.state==='FAIL'?1:3;
 save(directory,result);
 console.log(JSON.stringify({directory,state:result.state,exit:result.exit,counts:result.summary,elapsedMs:Math.round(result.elapsedMs),
       problems:result.failures.slice(0,8),levels:result.levels.map(t=>[t.level,t.state])},null,2));
 return result.exit;
}
if(require.main===module)Promise.resolve().then(()=>run(options(process.argv.slice(2)))).then(code=>process.exitCode=code).catch(err=>{console.error(err.message);process.exitCode=2});
module.exports={run,options,counts,snapshot,compare,otherAlerts};
