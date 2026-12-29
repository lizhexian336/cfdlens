'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'..'),R=require('../review.js');
let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
const test=(x,m)=>{assert.ok(x,m);checks++};
function wave(f,n=200,equations=['Continuity']){
 return R.history(equations,Array.from({length:n},(_,i)=>[i+1,...f(i+1)]));
}
const load=R.parseCSV('res:U,CD,iteration,CL\n.01,.03,71,.1');
eq(load.values,[[71,.1,.03,.01]]);
eq(load.equations,['U']);
for(const [body,key,line]of [['iteration,CD,CL,CL\n1,2,3,4','header',1],['iteration,CD,CL\n1,2,3\n1,2,4','steps',3],
 ['iteration,CL,CD\n1,1,1\n2,1,NaN','number',3],['iteration,CL,CD\n1,2,3\n2,1','format',3],['iteration,CD\n1,.01','header',1]]){
 assert.throws(()=>R.parseCSV(body),e=>e.message===key&&e.line===line);checks++;
}
const parts=R.parseCSV('CDp,iteration,res:Energy,CL,CD,CDf\n.1,1,.02,1,.2,.1');
eq(parts.components.CDp,[.1]);eq(parts.components.CDf,[.1]);
eq(R.parseCSV(R.csv(parts)),parts);
eq(R.summarize(wave(i=>[i%2?.5:.502,i%2?.03:.0305,.001])).loads,'pass');
eq(R.summarize(wave(i=>[i%2?.5:.502001,.03,.001])).loads,'fail');

const D=require('../diagnostics.js');
const runs={
 clean:wave(i=>[.44,.025,.0003]),
 flat:wave(i=>[.4,.03,.02]),
 rise:wave(i=>[.5,.024,.0001*Math.pow(2,(i-151)/6)]),
 impulse:wave(i=>[.4,.023,i===177?.05:.00001]),
 falling:wave(i=>[.4,.023,.15*Math.pow(.5,i/30)]),
 drifting:wave(i=>[.4+i*.00007,.03,.00002]),
 periodic:wave(i=>[.4,.03+Math.sin(2*Math.PI*i/12)*.001,.00002]),
 peak:wave(i=>[.4+(i===188?.09:0),.03,.00002]),
 late:wave(i=>[.4+(i===200?.005:0),.03,.00002]),
 stepChange:wave(i=>[i<189?.4:.41,.03,.00001]),
 sparse:wave(i=>[.4,.03],200,[]),
 short:wave(i=>[.4,.02,.001],12),
 old:wave(i=>[.4,.02,i===141?5:.00001]),
 pulses:wave(i=>[.4+(i===157||i===185?.015:0),.03,.00001]),
 shortDrift:wave(i=>[.41+i*.0006,.023,.003],94),
};
const issue=(d,c)=>d.issues.find(x=>x.code===c);
function run(k){return D.diagnose({...runs[k],family:'CSV'},'en')}
for(const [k,codes] of Object.entries({
 clean:[],flat:['LOADS_FLAT_RESIDUAL_HIGH','RESIDUAL_HIGH'],rise:['RESIDUAL_RISE'],impulse:['RESIDUAL_SPIKE'],
 drifting:['RESIDUAL_LOW_LOADS_UNSTABLE','LOAD_DRIFT'],periodic:['LOAD_OSCILLATION'],peak:['LOAD_SPIKE'],
 sparse:['NO_RESIDUALS'],short:['SHORT_HISTORY'],shortDrift:['SHORT_HISTORY']
})){
 const result=run(k);
 for(const code of codes)test(issue(result,code),k+' needs '+code+' (found '+result.issues.map(x=>x.code)+')');
 eq(result.designApproval,false);
 if(k==='clean')eq(result.issues.length,0);
 if(['short','sparse','clean'].includes(k))eq(result.level,'L2');
 if(k==='shortDrift')test(!issue(result,'RESIDUAL_LOW_LOADS_UNSTABLE'),'do not infer load state from <150 steps');
 const z=D.diagnose({...runs[k],family:'CSV'},'zh');
 eq(z.issues.map(f=>f.code),result.issues.map(f=>f.code));
 for(const x of result.issues){
  test(x.evidence.length&&x.impact&&x.actions.length&&x.retest&&x.symptom,'evidence-linked guidance');
  if(x.level==='L3')test(x.causes.length>=2&&x.causes.every(h=>h.hypothesis&&h.reason),'ranked hypotheses');
 }
}
eq(issue(run('peak'),'LOAD_SPIKE').step,188);
eq(issue(run('impulse'),'RESIDUAL_SPIKE').step,177);
test(!issue(run('late'),'LOAD_SPIKE'),'No evidence of recovery at the last point');
test(issue(run('pulses'),'LOAD_PULSES')&&!issue(run('pulses'),'LOAD_STEP'),'multiple spikes are not one step');
test(issue(run('stepChange'),'LOAD_STEP'),'true staircase held');
test(!issue(run('stepChange'),'LOAD_OSCILLATION'),'Single jump is not periodic');
test(!run('old').issues.some(f=>f.severity==='fail'),'An old peak does not fail this window');
test(!issue(run('falling'),'RESIDUAL_RISE'),'Falling residual is not divergence');
const cancelled=wave(i=>[.32,.042,.0003]);
cancelled.components={CDp:cancelled.values.map(r=>.03+r[0]*.000025),CDf:cancelled.values.map(r=>.012-r[0]*.000025)};
test(issue(D.diagnose(cancelled),'COMPONENT_CANCELLATION'),'compensating drag components');
cancelled.components.CDp[185]+=.002;
test(issue(D.diagnose(cancelled),'COMPONENT_CLOSURE'),'changed sum');
test(!issue(D.diagnose(cancelled),'COMPONENT_CANCELLATION'),'avoid cancellation claim after closure failure');
console.log('PASS '+checks+' diagnostic assertions');
