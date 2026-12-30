/* Launched by monitor_links.py with five synthetic native packets on stdin. */
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const R=global.CFDReview=require('../review.js');
require('../io.js');
const D=require('../diagnostics.js');
const docs=JSON.parse(fs.readFileSync(0,'utf8'));
const seen=new Set();
(async()=>{
 for(const doc of docs){
   const state=doc.monitor_review.state;seen.add(state);
   const record=await CFDInput.report(doc);
   assert.equal(record.monitorHistory?.state,state);
   for(const language of ['en','zh']){
     const report=D.diagnose(record,language);
     assert.equal(report.monitorHistory.state,state);
     assert.equal(report.solverStarted,false);
     assert.ok(!report.issues.some(e=>e.code==='NO_MONITOR_WINDOW'));
     if(state==='paired'){
       assert.equal(record.values.length,180);
       assert.equal(report.window.first,131);
       assert.ok(R.csv(record).includes('CM'));
       assert.equal(record.monitorProof.confirmed,false);
       assert.equal(record.equations.length,0);
       assert.ok(record.monitorHistory.inventory.some(row=>row.name==='总体阻力系数监视器'));
     }else{
       const msg=report.issues.find(e=>e.code==='MONITOR_'+state.toUpperCase());
       assert.ok(msg?.actions[0]&&msg.evidence.length&&msg.retest);
       assert.equal(report.window,null);
       assert.ok(!record.values);
     }
   }
 }
 assert.equal(seen.size,5);
 const good=docs.find(d=>d.monitor_review.state==='paired');
 const attempts=[
   x=>x.monitor_review.rows[10][1]=9,
   x=>x.monitor_review.rows[0][0]=2,
   x=>x.monitor_review.inventory[0].mesh.representation=9999,
   x=>x.monitor_review.inventory[0].mesh.kind='UnsupportedProxy',
   x=>x.monitor_review.inventory[0].mesh.sides[0].face_count++,
   x=>x.monitor_review.inventory[0].reference_values.area_m2*=2,
   x=>x.monitor_review.source='b'.repeat(64),
   x=>x.monitor_review.roles.cd=x.monitor_review.roles.cl,
   x=>x.curves.find(v=>v.key==='cl').points[0][1]=1.2,
   x=>x.curves.find(v=>v.key==='cd').projection.report_id=900,
   x=>x.curves.push(structuredClone(x.curves.find(v=>v.key==='cd')))
 ];
 for(const change of attempts){
   const x=structuredClone(good);
   change(x);
   // Even a re-serialized envelope must pass the per-point and projection checks.
   x.monitor_review_wire=JSON.stringify(x.monitor_review);
   x.monitor_review_sha256=crypto.createHash('sha256').update(x.monitor_review_wire).digest('hex');
   // A record without a verified frame or other basis can be rejected entirely.
   let record;
   try{record=await CFDInput.report(x)}catch(e){assert.ok(['source','history','report','digest'].includes(e.message));continue}
   assert.ok(!record.values&&record.monitorHistory?.invalid);
 }
 console.log('PASS five native monitor states, Chinese and English diagnoses, independent projection checks and '+attempts.length+' inconsistent packets');
})().catch(e=>{console.error(e);process.exitCode=1});
