'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'..'),R=global.CFDReview=require('../review.js');
require('../io.js');require('../samples.js');
for(const k of require('../release/web-files.json'))if(/-(wall|cut)\.js$/.test(k))require('../'+k);
const I=global.CFDInput,S=global.CFDLensSamples;
let n=0;
function same(x,y){assert.deepEqual(x,y);n++}
function close(x,y,tolerance=1e-10){assert.ok(Math.abs(x-y)<=tolerance,String(x)+' differs from '+String(y));n++}
function invalid(t,re){assert.throws(()=>R.parseCSV(t),re);n++}
const example=key=>fs.readFileSync(path.join(root,'examples',key+'.csv'),'utf8');
const h=(len,amp=.001)=>R.history(['Eq'],Array.from({length:len},(_,i)=>[i+1,.53,.016,amp]));
(async()=>{
 same(Object.keys(S).length,12);
 same(R.summarize(h(149)).loads,'missing');
 same(R.summarize(h(150)).loads,'pass');
 same(R.summarize(h(150)).res,'pass');
 same(R.summarize(h(49)).res,'missing');
 same(R.summarize(h(50,-.001001)).res,'fail');
 const startup=h(150);startup.values[99][3]=5;same(R.summarize(startup).res,'pass');
 startup.values[100][3]=5;same(R.summarize(startup).res,'fail');
 const drift=h(150);for(const row of drift.values.slice(-25))row[2]+=.00016;
 same(R.summarize(drift).loads,'fail');
 const loadOnly=R.parseCSV('\uFEFF"iteration","Cl","Cd"\r\n1,2e-1,-2.1e-3\r\n');
 same(R.summarize(loadOnly).res,'missing');same(R.summarize(loadOnly).ld,null);
 const head='iteration,CL,CD\n';
 for(const row of ['1,1,NaN','3,1,','1,="1",1','0,0x21,0','4,.1,.1,1','1,1e999,0','1,1e-999,1','0,Infinity,0'])
   invalid(head+row,/number|format/);
 for(const row of ['1,.1,.01\n1,.1,.02','3,.1,.02\n5,.1,.01','-1,.1,.01','1.5,.1,.01'])invalid(head+row,/steps/);
 invalid('iteration,CL,CD,res:U,res:u\n1,.1,.1,0,0',/header/);
 invalid('iteration,CL,CD,res:=A\n1,.1,.1,0',/header/);
 invalid('iteration,CL,CD,raw\n1,.1,.1,0',/header/);
 for(const file of ['app.js','desktop/bridge.js','index.html','README.md','README.zh-CN.md']){
   const src=fs.readFileSync(path.join(root,file),'utf8');
   assert.doesNotMatch(src,/\/\s*200\b|200[- ]point|[0-9]+ points per passed|工程评分|200 分制/i);
 }
 const stats={},t=Object.values(S).filter(s=>s.family==='T17');
 for(const [k,z]of Object.entries(S)){
   const s=stats[k]=R.summarize(z);
   same(s.end,z.step);same(s.res,'fail');
   if(z.family==='T17'){same(s.loads,'pass');same(s.failed,6);same(z.pressure.face,421792);same(z.pressure.owner,97938)}
   else{same(s.loads,'fail');same(s.failed,5)}
   same(R.parseCSV(R.csv(z)),{equations:z.equations,values:z.values});
   if(z.maps)same(R.parseCSV(example(k)).values,z.values);
 }
 close(stats.a40m20.cl.mean,.5513067257225507);close(stats.a40m20.cd.mean,.05756574904903291);
 close(stats.a59m20.ld.mean,10.107646700380396);
 close(stats.a60m20.ld.mean,10.106904971509636);
 same(stats.a59m20.ld.min<stats.a60m20.ld.max,true);
 const counts={alpha:0,mach:0,mixed:0};
 for(let i=0;i<t.length;i++)for(let j=i+1;j<t.length;j++)counts[R.pairing(t[i],t[j])]++;
 same(counts,{alpha:36,mach:3,mixed:16});same(R.pairing(t[0],t[0]),'same');
 for(const kind of ['cut','wall']){
   const a=await I.sample(S.a40m20,kind),b=await I.sample(S.a60m20,kind),wall=kind==='wall';
   const v=I.pairGeometry(a,b,wall);
   same(v.p.length,wall?24418:11042);
   for(const key of Object.keys(v.f))same(v.f[key].every((z,i)=>z===b.f[key][i]-a.f[key][i]),true);
   if(wall){
    close(I.integrate(a,'lift_density'),280203.55693246494,1e-7);close(I.integrate(b,'drag_density'),37228.66130819997,1e-7);
    close(I.integrate(v,'lift_density'),96051.32170034299,1e-7);
    const i=a.f.cp.indexOf(Math.max(...a.f.cp));same(a.ids[i],421792);close(a.f.cp[i],1.4492050248734376);
   }
   b.ids[0]++;assert.throws(()=>I.pairGeometry(a,b,wall),/pair/);n++;
 }
 const front=await I.sample(S.car,'wall');same(front.groups[1].slice(1),[5136,320]);
 close(I.integrate(front,'lift_density',5136,5456),5.22398,1e-6);
 close(I.integrate(front,'drag_density',5136,5456),23.683528,1e-6);
 same((await I.sample(S.car,'cut')).p.length,3924);
 const bad={maps:{wall:{...S.car.maps.wall,hash:'0'.repeat(64)}}};
 await assert.rejects(I.sample(bad,'wall'),/digest/);n++;
 const cli=cp.spawnSync(process.execPath,['cli.cjs','examples/a40m20.csv'],{cwd:root,encoding:'utf8'});
 same(cli.status,2);same(JSON.parse(cli.stdout).residuals.length,6);
 console.log('PASS '+n+' checks. '+t.length+' transport cases, 1 car, 6 fields, 55 pairs.');
})().catch(error=>{console.error(error);process.exitCode=1});
