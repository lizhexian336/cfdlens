'use strict';
// Raw-row and published-value witnesses. No dependency on CFDLens calculations.
const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline');
const {Library,read}=require('../regression/store.cjs');
async function run(options={}){
 const lib=new Library(options.root);
 const history=[];
 function check(name,a,b,tol=0){
   history.push({level:6,title:name,observed:a,reference:b,
      pass:Number.isFinite(a)&&Number.isFinite(b)?Math.abs(a-b)<=tol:a===b});
 }
 function unavailable(name){history.push({level:6,title:name,missing:true,pass:false,observed:null,reference:'raw witness'})}
 function file(key){
   const p=lib.resolve('local://witness/'+key);
   if(!p||!fs.existsSync(p))throw Error('missing:'+key);
   return p;
 }
 function material(key){
   const f=lib.resolve('local://cases/'+key+'.json');
   if(!f||!fs.existsSync(f))throw Error('missing:'+key);
   return read(f);
 }
 const text=k=>fs.readFileSync(file(k),'utf8').replace(/^\uFEFF/,'');
 async function probe(title,fn){
   try{await fn()}catch(e){if(e.message.startsWith('missing:'))unavailable(title);else check(title,e.message.slice(0,200),'verified')}
 }
 await probe('thermal field',async()=>{
    const d=material('HOT-100'),stop=read(file('STAR-THERMAL-stop_sha256'));
    const lines=readline.createInterface({input:fs.createReadStream(file('THERMAL-CELLS'),{encoding:'utf8'}),crlfDelay:Infinity});
    let count=0,low=Infinity,high=-Infinity,at=-1,hot=0;
    for await(const line of lines){
      if(!count++){check('Raw temperature column identity',line.split(',')[1],'"Temperature (K)"');continue}
      const comma=line.indexOf(','),v=Number(line.slice(comma+1,line.indexOf(',',comma+1)));
      if(!Number.isFinite(v))throw Error('bad raw temperature at '+count);
      if(v>high){high=v;at=count}if(v<low)low=v;
      if(v>600)hot++;
    }
    check('Thermal raw volume length',count-1,d.mesh.cells);
    check('Full native maximum versus saved protection event',high,Number(stop.Tmax),1e-8);
    check('Actual line versus export ordinal',at,d.locations[0].id);
    check('Whole field temperature minimum',low,Number(stop.Tmin),1e-9);
    check('Raw maximum equals reviewed evidence',high,d.thermal.maximum.value,1e-9);
    check('Retrospective >600 K count',hot,2);
    const f=text('STAR-THERMAL-original_log_sha256').split(/\r?\n/);
    check('Temperature limiter lines',d.thermal.lines.every(n=>f[n-1]?.includes('Minimum Temperature limited')),true);
 });
 await probe('active expression',()=>{
    const a=text('RAE1609-fix'),b=text('RAE1609-reopen'),before=material('INITIAL-BEFORE'),after=material('INITIAL-AFTER');
    check('Native original expression in trace',a.includes('old_definition='+before.integrity.expressions[0].definition),true);
    check('Inactive cache did not replace numeric value',after.integrity.expressions[0].definition,'');
    check('Explicit same-step reopened value',Number(/initialPa=([-.\d]+)/.exec(b)?.[1]),after.integrity.expressions[0].value);
    check('Same preserved iteration',Number(/step=(\d+)/.exec(b)?.[1]),before.integrity.fieldStep);
 });
 await probe('M6 raw wind',()=>{
    const raw=text('M6-wind').split(/\r?\n/).map(t=>t.trim().split(/\s+/).map(Number)).filter(a=>a.length===5&&a.every(Number.isFinite));
    const d=material('M6-2308');
    const values=new Map(raw.map(v=>[v.slice(0,2).join('/'),v]));
    check('M6 raw distinct tap keys',values.size,271);
    check('M6 station and pressure table',d.taps.every(t=>{const p=values.get(t.station+'/'+t.tap);return p&&p[2]===t.x&&p[4]===t.observed}),true);
 });
 for(const [k,input,quantity] of [['LOT273','WB-273',246],['WBPN183','WBNP-P',302]])await probe(k+' wind',()=>{
   const lines=text(k).split(/\r?\n/);check(k+' physical Cp sign',lines[1].includes('"-Cp"'),true);
   const included=lines.slice(2).filter(line=>line.trim()&&!line.startsWith('ZONE')).map(s=>s.trim().split(/\s+/).map(Number));
   const d=material(input);
   check(k+' declared support',included.length,quantity);
   const order=x=>x.slice().sort().join(';');
   check(k+' signed pressure observations',order(included.map(s=>String(-s[6])))===order(d.taps.map(t=>String(t.observed))),true);
   if(k==='LOT273')
     check('Station 8 upper-only coverage',d.taps.filter(t=>t.station==='08'&&t.side==='lower').length,0);
 });
 await probe('S-duct',()=>{
    const field=text('SDUCT-FLUX').trim().split(/\r?\n/).slice(1).map(t=>Number(t.split(',').at(-1)));
    check('Full boundary flux count',field.length,13340);
    check('S-duct signed total from 13,340 boundary rows',field.reduce((s,v)=>s+v,0),material('DUCT-1400').balance.mass.outward.reduce((s,v)=>s+v,0),1e-8);
 });
 await probe('RAE conflict',()=>{
    const d=material('RAE-C6');
    check('All RAE source points retained',d.taps.length,103);
    check('One competing pressure sign quarantined',d.taps.filter(t=>t.observed==null).length,1);
    check('No guessed leading-edge value',d.taps.filter(t=>t.cfd==null).length,1);
 });
 await probe('NACA independent tabular history',()=>{
    const d=material('NACA0012-MESH'),data=text('NACA-force').trim().split(/\r?\n/).filter(t=>!t.startsWith('#')).map(t=>t.trim().split(/\s+/).map(Number));
    check('Force file/log retained rows',data.length,d.history.cd.length);
    check('OpenFOAM body rather than axle columns',data.every((t,i)=>Math.abs(t[1]-d.history.cd[i])<1e-12&&t[0]===d.history.iteration[i]),true);
 });
 return history;
}
module.exports={run};
if(require.main===module)run().then(t=>{console.log(t.length,t.filter(x=>!x.pass));if(t.some(x=>!x.pass))process.exitCode=1});
