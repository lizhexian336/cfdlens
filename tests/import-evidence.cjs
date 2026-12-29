'use strict';
const assert=require('node:assert/strict'),O=require('../observations.js'),D=require('../diagnostics.js');
global.CFDReview=require('../review.js');require('../io.js');
const id='a'.repeat(64),step=2;
const file=path=>({path,sha256:id});
const signal=(key,source,values,unit='')=>({key,unit,source,points:values.map((v,j)=>[j+1,v])});
const fact=(key,value,source,unit='')=>({key,value,source,unit});
const rule=(rule,status,source)=>({rule,status,source});
const log='log.simpleFoam',trace=log+':1–82',settings='system/fvSolution',where=settings+' / '+log,flux='2/phi';
const flowCase=()=>({
 kind:'OpenFOAM',schema:'FoamLab.Result/1',version:'0.10.0',
 evidence:[file(log),file(settings),file(flux),file('system/fvSchemes'),file('log.checkMesh')],
 solver_segments:[{first:1,last:82,lower:1,upper:2,count:2,completed:2,open_steps:0}],
 volume_frame:{receipt:{time_name:'2',plane_sha256:id}},
 metrics:[fact('cells',17,'log.checkMesh:2'),fact('ddt','steadyState','system/fvSchemes'),
   fact('segment_count',1,log),fact('p_tolerance','0.001',settings),fact('p_relTol','0.01',settings),fact('p_maxIter','3',settings),
   fact('p_capped_misses',2,where),fact('p_tolerance_misses',2,where),fact('p_tolerance_peak',4,where),
   fact('phi_in',8,flux,'m³/s'),fact('phi_out',7,flux,'m³/s'),fact('phi_error',1/7.5,flux),
   fact('phi_cell_net',-1,flux,'m³/s'),fact('phi_cell_worst_id',13,flux),fact('phi_cell_worst_abs',.4,flux,'m³/s')],
 curves:[signal('residual_p',trace,[.1,.2]),signal('final_p',trace,[.004,.005]),signal('p_linear_iter',log,[3,3],'次'),
   signal('p_tolerance_fraction',where,[4,2.5])],
 findings:[rule('MASS.BALANCE','WARNING',flux),rule('SOLVER.P_LIMIT','WARNING',log+':8 / '+settings)]
});
function verify(change=()=>{}){
 const d=flowCase();change(d);
 const o=O.audit(d,null,{step,identity:id,cache:{}},{},null,null);
 return Object.assign(o,{result:D.diagnose(o),codes:D.diagnose(o).issues.map(v=>v.code)});
}
const base=verify();
assert.equal(base.foam.phi.cell,13);assert.equal(base.foam.linear.missed,2);
assert.equal(base.foam.linear.worst.label,1);assert.equal(base.foam.linear.worst.multiple,4);
assert.deepEqual(base.codes,verify(d=>d.evidence.reverse()).codes);
for(const change of [
  d=>d.curves[0].source='log.foreign:1–82',
  d=>d.curves[3].unit='Pa',
  d=>d.evidence.splice(1,1),
  d=>d.solver_segments[0].completed=1,
  d=>d.solver_segments[0].open_steps=1,
  d=>d.curves.forEach(r=>r.points.forEach(x=>x[0]+=4))
]){
 const v=verify(change);
 assert(!v.foam.linear&&v.codes.includes('SOURCE_SOLVER_P_LIMIT')&&v.codes.includes('FOAM_FLUX_IMBALANCE'));
}
for(const change of [
  d=>d.metrics.find(r=>r.key==='phi_cell_worst_abs').unit='kg/s',
  d=>d.metrics.find(r=>r.key==='phi_cell_worst_id').value=17,
  d=>d.metrics.find(r=>r.key==='phi_cell_worst_id').value=-1,
  d=>d.metrics.find(r=>r.key==='phi_cell_worst_id').source='7/phi'
]){
 const v=verify(change);
 assert.equal(v.foam.phi.cell,null);
 assert(v.codes.includes('SOURCE_MASS_LOCAL')&&v.codes.includes('FOAM_PRESSURE_TOLERANCE'));
}
for(const change of [d=>d.metrics.find(r=>r.key==='phi_out').value=8,d=>d.curves[2].points[1][1]=4,
 d=>d.metrics.find(r=>r.key==='p_maxIter').value='50',d=>d.metrics.find(r=>r.key==='p_tolerance_peak').value=5]){
 assert.throws(()=>verify(change),/history/);
}
assert(!verify(d=>d.evidence=[]).codes.some(x=>x==='FOAM_PRESSURE_TOLERANCE'||x==='FOAM_FLUX_IMBALANCE'));
const state={values:Array.from({length:150},(_,j)=>[j+1,.44,.025,.0001]),equations:['p']};
assert.equal(D.diagnose({...state,failedChecks:['pressure']}).status,'fail');
assert.equal(D.diagnose({...state,failedGates:['mass']}).status,'fail');
assert.equal(D.diagnose({...state,archiveFailed:true}).status,'fail');
assert.equal(D.diagnose({...state,archiveFailed:true}).level,'L2');
const stopped={saved:150,logEnd:150,interrupted:true,temperature:{peak:850,peakStep:150,low:235,lowStep:1,stopped:true,baseline:290,amg:1,clips:4}};
const alerts=D.diagnose({archiveFailed:true,archivedFailures:[{rule:'STAR.THERMAL'}],replay:stopped});
assert.deepEqual(alerts.issues.map(x=>x.code),['THERMAL_EXCURSION']);
const few={values:state.values.slice(-100).map(([j])=>[j,.5+j*.0003,.024]),equations:[],replay:{saved:148,logEnd:150,interrupted:true,
 raw:[{name:'U',count:100,start:51,end:150,last:.052,source:'steps.csv'}]}};
const findings=D.diagnose(few).issues;
assert.deepEqual(findings.find(q=>q.code==='SHORT_HISTORY').evidence.map(r=>r.value),[100,50,98,52]);
assert.equal(findings.find(q=>q.code==='NO_RESIDUALS').evidence[0].value,1);
assert.equal(findings.find(q=>q.code==='SAVED_LOAD_VARIATION').step,148);
assert(!findings.some(q=>q.code==='LOAD_DRIFT'));
(async()=>{
 const skeleton={...flowCase(),version:'0.10.0',run_id:'a'.repeat(32),project_id:'b'.repeat(32),build:'1'.repeat(16),
   volume:{schema:'FoamLab.VolumeCatalog/1',provider:'foam',sets:[]},
   first_review:{run_id:'a'.repeat(32),project_id:'b'.repeat(32),snapshot_note:'Section deferred.'}};
 delete skeleton.volume_frame;
 skeleton.evidence.push(file('system/controlDict'));
 const recovered=D.diagnose(await CFDInput.report(skeleton));
 assert(recovered.issues.some(v=>v.code==='NO_SAVED_SECTION'));
 assert(recovered.issues.some(v=>v.code==='FOAM_PRESSURE_TOLERANCE'));
 assert(!recovered.designApproval);
 await assert.rejects(()=>CFDInput.report({...skeleton,volume_frame_blob:'orphan'}),/source/);
 await assert.rejects(()=>CFDInput.report({...skeleton,evidence:[]}),/source/);
 console.log('PASS: linear and local evidence, solver events, force endpoints and archives without a cut.');
})().catch(e=>{console.error(e);process.exitCode=1});
