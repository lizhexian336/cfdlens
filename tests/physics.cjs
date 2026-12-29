'use strict';
const assert=require('node:assert/strict'),R=global.CFDReview=require('../review.js'),D=require('../diagnostics.js'),O=require('../observations.js');
require('../samples.js');require('../io.js');
const I=global.CFDInput,S=global.CFDLensSamples;
for(const k of require('../release/web-files.json'))if(/-(wall|cut)\.js$/.test(k))require('../'+k);
const issue=(obj,key)=>D.diagnose(obj).issues.find(i=>i.code===key);
const close=(x,y,t=1e-11)=>assert.ok(Math.abs(x-y)<=t,x+' vs '+y);
const pick=(c,lang='en')=>D.diagnose(c,lang);
(async()=>{
 for(const [k,count,components,peak,frac]of [['a40m20',43,41,1,.00033231236521164746],['car',22,1,22,.0031502534465291843]]){
   const a=S[k],map=await I.sample(a,'wall');
   O.peakEvidence(a,map);
   const p=a.pressure.spatial;
   assert.deepEqual([p.over,p.regions,p.size],[count,components,peak]);close(p.fraction,frac);
   const ev=issue(a,'PRESSURE_PEAK');
   assert.equal(ev.face,p.face);assert.equal(ev.pattern,peak===1?'isolated':'connected');
   const changed=structuredClone(a);changed.pressure.face++;assert.throws(()=>O.peakEvidence(changed,map),/history/);
   assert.deepEqual(pick(a,'zh').issues.map(i=>i.code),pick(a).issues.map(i=>i.code));
 }
 const multi={ids:[14,22,55],kind:'local_zero_based',area:[.5,.5,.5],groups:[['patch',0,3]],
   v:[[0,0,0],[1,0,0],[0,1,0],[1,1,0],[1,2,0],[2,1,0]],p:[[0,1,2],[1,3,2],[3,5,4]],f:{cp:[2,1.01,1.5]}};
 const z=O.fieldSummary(multi,'cp',1);
 assert.equal(z.regions,2);assert.equal(z.size,2);
 assert.equal(O.fieldSummary(multi,'cp',1.01).size,1); // equality is not exceedance
 assert.equal(O.fieldSummary(multi,'cp',2).size,0);
 close(z.xyz[0],1/3);close(z.xyz[1],1/3);
 const flow={mass:.004,step:48,balance:{inward:10,outward:10.04,net:.04}};
 assert.equal(issue(flow,'MASS_IMBALANCE').level,'L3');
 assert.ok(!issue({...flow,mass:.001},'MASS_IMBALANCE'));
 assert.ok(issue({ref:{gamma:1.4,mach:.7},thermal:{over:2,face:18,index:6,max:390,reference:295,gate:297.95,xyz:[3,4,1],size:2,faces:100,fraction:.001}},'WALL_HOTSPOT').cut.coord===4);
 const fo={foam:{mode:'transient',closed:true}};
 assert.equal(pick(fo).level,'L2');assert.equal(pick(fo).issues.length,0);
 const pk={foam:{mode:'steady',linear:{missed:6,limited:6,count:12,cap:2,tolerance:1e-10,relative:.01,
   worst:{label:6,initial:.64,final:1.12,iterations:2,bound:.0064}}}};
 assert.equal(issue(pk,'FOAM_PRESSURE_TOLERANCE').level,'L3');
 const high={replay:{temperature:{peak:700,peakStep:34,stopped:true,low:135,lowStep:22,baseline:305,amg:2,clips:14}}};
 assert.equal(issue(high,'THERMAL_EXCURSION').step,34);
 const gap=issue({replay:{saved:120,logEnd:128}},'CHECKPOINT_GAP');
 assert.equal(gap.evidence[2].value,8);
 assert.equal(gap.severity,'warning');
 const t=[0,1,2].map(i=>({alpha:i,mach:.85,cl:.2+i*.1,cd:.022+i*.008,point:i+12}));
 close(O.bracket(t,.25).cd,.026);
 assert.equal(O.bracket(t,.75),null);assert.equal(O.bracket([...t].reverse(),.25),null);
 assert.equal(O.bracket([t[0],t[2]],.25),null);
 assert.equal(O.bracket([t[0],{...t[1],cd:-888}],.25),null);
 console.log('PASS spatial topology, strict pressure gate, load decomposition, flow scope, conditional temperature, saved steps and CL bracket');
})().catch(e=>{console.error(e);process.exitCode=1});
