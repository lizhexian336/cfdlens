'use strict';
/* Independent parser interoperability tests. Labels for CFD accuracy never
 * come from the v0.3 replay. Raw previous outputs only detect drift. */
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {home,Library,fileHash,read,clean}=require('./store.cjs');
const A=require('../../engineering-import.js'),Engine=require('../../engineering.js'),D=require('../../engineering-data.js');
const ref=require('../benchmarks/historical-v030.json');
global.CFDReview=require('../../review.js');require('../../io.js');
async function run(options={}){
 const lib=new Library(options.root),results=[],historical=[];
 const record=(level,title,observed,reference,pass=observed===reference,details=null)=>results.push({level,title,observed,reference,pass,details});
 const missing=(title,level=7)=>results.push({level,title,pass:false,missing:true,observed:null,reference:'registered evidence'});
 const folder=lib.external;
 const input=key=>folder&&path.join(folder,'cases',key+'.json');
 async function one(item){
    const name=item.input;
    const p=folder&&clean(folder,'legacy/'+name);
    if(!p||!fs.existsSync(p)){missing(name);return}
    const raw=fs.readFileSync(p);
    record(7,name+' input SHA-256',fileHash(p),item.sha256);
    const saved=JSON.parse(raw);
    record(7,name+' actual archived release',saved.desktop_version,ref.version);
    const now=spawnSync(process.execPath,['--max-old-space-size=384',path.join(home,'cli.cjs'),'--zh',p],
      {encoding:'utf8',timeout:120000,maxBuffer:14*1024*1024,windowsHide:true});
    if(!now.stdout)throw Error(now.error?.message||now.stderr.slice(0,120));
    const obj=JSON.parse(now.stdout);
    const current={status:obj.status,count:obj.count??null,first:obj.first??null,end:obj.end??null,codes:obj.diagnosis.issues.map(x=>x.code)};
    const lost=item.codes.filter(key=>!current.codes.includes(key));
    const additions=current.codes.filter(key=>!item.codes.includes(key));
    historical.push({name,sha256:item.sha256,old:item.status,now:current.status,lost,additions,count:current.count});
    record(7,name+' legacy scope and outcome',[current.status,current.count,current.first,current.end].join('/'),
       [item.status,item.count,item.first,item.end].join('/'));
    record(7,name+' no vanished warning',lost.length,0);
    if(item.count){
      const doc=await global.CFDInput.report(saved),eng=D.fromRecord(doc,saved);
      record(7,name+' retained steps',eng.history?.iteration?.length,item.count);
      for(const k of ['cl','cd']){
        const expected=item[k].mean,computed=obj[k]?.mean;
        record(7,name+' '+k+' mean',computed,expected,Number.isFinite(computed)&&Math.abs(computed-expected)<1e-10);
      }
    }
    if(name==='Volume-Bend.vtu.json'){
      const doc=await global.CFDInput.report(saved),dash=D.fromRecord(doc,saved);
      record(5,'VTU metadata identity',dash.source.kind,'vtk');
      record(5,'a scalar field alone cannot establish a load history',!!dash.history,false);
    }
 }
 for(const t of ref.items)try{await one(t)}catch(err){record(7,t.input+' replay',String(err.message).slice(0,200),'clean',false)}
 const actual=input('NACA0012-MESH');
 if(actual&&fs.existsSync(actual)&&lib.registry?.['naca_family_medium_20261111-log.solver']){
   const p=lib.resolve('local://witness/naca_family_medium_20261111-log.solver');
   if(!p||!fs.existsSync(p))missing('OpenFOAM real log',5);
   else{
     const checksum=fileHash(p);record(5,'OpenFOAM true log digest',checksum,lib.registry['naca_family_medium_20261111-log.solver'].sha256);
     const observed=A.openFoam(fs.readFileSync(p,'utf8'),path.basename(p),checksum);
     const expected=read(actual);
     record(5,'OpenFOAM label count',observed.history?.cd?.length,1200);
     for(const k of ['iteration','cd','cl','cdp','cdf']){
        const a=observed.history?.[k],b=expected.history?.[k];
        record(5,'OpenFOAM '+k+' source and independent force-log parsing',a?.length,b?.length,
          a?.length===b?.length&&a?.every((v,i)=>Math.abs(v-b[i])<=1e-12));
     }
   }
 }else missing('OpenFOAM real log',5);
 // Same defined physical columns in two input formats; not a two-solver CFD experiment.
 const times=[10,11,12,13,14,15,16,17];
 const foam=['/*---------------------------------------------------------------------------*\\',
    '| ========= | OpenFOAM: The Open Source CFD Toolbox |','\\*---------------------------------------------------------------------------*/',
    'Build : v2506','Exec   : simpleFoam','Create time','Starting time loop'];
 const csv=['iteration,CL,CD,CDp,CDf'];
 for(const t of times){
   const a=(t-10)/5000,p=.02+a,f=.005,c=p+f;
   csv.push([t,.3,c,p,f].join(','));
   foam.push('Time = '+t,'GAMG:  Solving for p, Initial residual = 1e-3, Final residual = 1e-5, No Iterations 3',
    'ExecutionTime = 2 s  ClockTime = 2 s','forceCoeffs example write:','    Coefficient    Total    Pressure    Viscous    Internal',
    '    Cd: '+c+' '+p+' '+f+' 0','    Cl: 0.3 0.3 0 0');
 }
 foam.push('End');
 try{
  const log=A.openFoam(foam.join('\n')+'\n'),table=A.csv(csv.join('\n'));
  for(const k of ['cd','cl','cdf','cdp'])record(5,'analytic neutral transfer '+k,JSON.stringify(log.history?.[k]),JSON.stringify(table.history[k]));
  record(5,'neutral transfer same force class',Engine.evaluate(log).drag.classification,Engine.evaluate(table).drag.classification);
 }catch(e){record(5,'neutral transfer',e.message,'accepted',false)}
 const file=input('M020_A04');
 if(file&&fs.existsSync(file)){
    const analytic=read(file),converted=A.csv(fs.readFileSync(path.join(home,'examples/a40m20.csv'),'utf8'));
    for(const k of ['cl','cd','iteration']){
       const a=analytic.history[k],b=converted.history[k];
       record(5,'STAR archive / distributed CSV '+k,a.length,b.length,a.length===b.length&&a.every((x,i)=>Math.abs(x-b[i])<1e-12));
    }
 }else missing('STAR to CSV',5);
 return {tests:results,historical,legacy:ref.git};
}
module.exports={run};
if(require.main===module)run().then(v=>{console.log('Checks',v.tests.length);console.log(v.tests.filter(t=>!t.pass).slice(0,8));if(v.tests.some(t=>!t.pass))process.exitCode=1});
