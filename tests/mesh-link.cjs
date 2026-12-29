/* Synthetic settings fixtures only; no proprietary SIM or archive data required. */
'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
global.CFDReview=require('../review.js');require('../io.js');
const D=require('../mesh-design.js'),B=require('../mesh-report.js'),A=require('../diagnostics.js');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex'),source=sha('test geometry only');
const setting=(value,unit,record,field)=>({value,unit,record,field});
function mesh(){
  return {schema:'CFDLens.MeshArchive/1',source,state:'partial',operation:99,operations:1,dirty:true,custom:false,
   values:{base:setting(.23,'m',22,'BaseSize.Value'),mode:setting('geometric','',31,'PrismStretchingFunction.Selected'),
   control:setting('wall','',32,'PrismStretchingOption.Selected'),N:setting(18,'1',33,'NumPrismLayers.NumLayers'),
   H:setting(.0012,'m',34,'PrismThickness.AbsoluteSize'),h1:setting(2e-6,'m',35,'PrismWallThickness.Value'),
   L:setting(.1412,'m',37,'MomentCoefficientReport.ReferenceRadius'),volumeGrowth:setting(1.3,'1',38,'PartsTetPolyGrowthRate.GrowthRate'),
   surfaceGrowth:setting(1.4,'1',39,'SurfaceGrowthRate.GrowthRate')},notes:['dirty','moment_reference']};
}
function row(m){
 const wire=JSON.stringify(m);
 return {schema:'FoamLab.Result/1',version:'0.10.0',kind:'STAR-CCM+',name:'Example.sim',metrics:[],curves:[],findings:[],
   run_id:'1'.repeat(32),project_id:'2'.repeat(32),build:'3'.repeat(16),desktop_source:source,
   evidence:[{sha256:source,path:'Example.sim'}],mesh_controls:m,mesh_controls_sha256:sha(wire),mesh_controls_wire:wire};
}
(async()=>{
 const doc=await CFDInput.report(row(mesh()));
 const r=A.diagnose(doc);
 assert.equal(r.level,'L2');assert.equal(r.designApproval,false);assert.equal(r.solverStarted,false);
 assert(r.issues.some(v=>v.code==='MESH_SETUP_ONLY'));
 const s=D.fromCase(doc);assert.equal(s.flow.L,undefined);assert.equal(s.plans[0].r,undefined);assert.equal(s.wall.target,undefined);
 const sample=D.evaluate(s);
 assert(Math.abs(sample.plans[0].r-1.345233)<1e-6);
 assert.equal(sample.plans[0].yPlus,undefined);
 assert.match(D.copyText(sample),/仅作几何/);assert.match(D.copyText(sample),/待更新/);
 assert.match(B.report(sample),/原生读取/);assert.match(B.report(sample),/体积增长率/);
 const reset=B.restore(JSON.parse(B.json(sample)));
 assert.equal(reset.archive,null);assert.equal(reset.wall.target,undefined);
 for(const mode of ['tanh',null]){
   const m=mesh();
   if(mode)m.values.mode.value=mode;else delete m.values.mode;
   const state=D.fromCase(await CFDInput.report(row(m))),out=D.evaluate(state);
   assert.equal(out.ready,false);assert.equal(out.plans[0].rows.length,0);
   assert.equal(out.plans[0].r,undefined);assert.equal(D.copyText(out),'');
   assert(!D.evaluate(B.restore(JSON.parse(B.json(out)))).ready);
 }
 const altered=row(mesh());altered.mesh_controls.values.h1.value=.07;
 await assert.rejects(()=>CFDInput.report(altered),/digest/);
 const diff=row(mesh());diff.desktop_source=sha('other');await assert.rejects(()=>CFDInput.report(diff),/source/);
 for(const f of [
   m=>m.values.h1.unit='mm',m=>m.values.r=setting(1.3,'1',38,'PartsTetPolyGrowthRate.GrowthRate'),
   m=>m.values.control.value='ratio',m=>m.values.mode.value='guess',m=>m.values.N.value=1.2,
   m=>m.values.h1.field='BaseSize.Value',m=>m.values.base.value=0,
   m=>m.values.h1.value=-1,m=>m.values.control.value='stretch']){
   const m=mesh();f(m);await assert.rejects(()=>CFDInput.report(row(m)),/mesh/);
 }
 const a=D.example();delete a.wall.target;
 const z=D.evaluate(B.restore(JSON.parse(B.json(D.evaluate(a)))));
 assert.equal(z.wall.values.h1,undefined);assert.equal(z.wall.values.target,undefined);
 const c=D.example();c.flow.V=100;
 const conflict=D.evaluate(c);assert(!conflict.flow.ok);assert(!conflict.flow.values.rho);assert(!conflict.flow.steps.length);
 assert(!B.report(conflict).includes('3.9413881'));
 const def=D.example();delete def.policy.growth;assert(B.report(D.evaluate(def)).includes('增长率上限提示'));
 console.log('PASS: archived controls, law separation, provenance, dimensions, incomplete inputs, invalid branches and restoration.');
})().catch(e=>{console.error(e);process.exitCode=1});
