'use strict';
const assert=require('node:assert/strict');
const W=require('../wall-feedback.js'),D=require('../mesh-design.js'),B=require('../mesh-report.js'),M=require('../mesh.js');
global.CFDReview=require('../review.js');require('../io.js');
const A=require('../diagnostics.js');
let count=0;
function ok(x,msg='failed expectation'){assert(x,msg);count++}
function near(a,b,eps=1e-10){ok(Number.isFinite(a)&&Math.abs(a-b)<eps*Math.max(1e-18,Math.abs(b)),String(a)+' vs '+b)}
const base={yplus:16,distance:.00032,H:.003,mode:'geometric'};
const one=W.solvePoint(base);
near(one.h1,.00004);near(one.local.centre,.00002);near(one.recovered,.003);
ok(one.previousH<.003&&one.ceilingH>=.003);near(M.growth(one.h1,one.N,one.r),.003);
near(W.solvePoint({...base,distance:undefined,rho:1.25,mu:.00002,tau:3.2}).h1,.00002);
const owner={...base,method:'owner_cells',ownerRho:1.25,ownerMu:2e-5,ustar:.8};
near(W.solvePoint(owner).h1,one.h1);ok(W.solvePoint({...owner,ownerRho:1.6}).why==='RECONSTRUCTION');
const local=W.solvePoint({...base,distance:null,localH1:.00064,localFraction:.5});near(local.h1,one.h1);
ok(W.solvePoint({...base,distance:null,nominal:1e-6}).status==='missing','global nominal is not a centre observation');
ok(!W.solvePoint({...base,distance:null,rho:1,mu:1e-5,tau:0}).N,'zero shear');
for(const prop of ['target','fraction','rMax','H','spread']){
 for(const x of [-2,0,NaN,Infinity])ok(!W.solvePoint(base,{[prop]:x}).N,prop);
}
for(const val of [-.5,NaN,Infinity])ok(!W.solvePoint({...base,yplus:val}).h1);
for(const yplus of [0,.2,1,1.2]){
 const v=W.solvePoint({...base,yplus});ok(v.anomaly==='within'&&!v.N&&!v.h1);
}
ok(W.solvePoint({...base,yplus:.2},{target:50,lower:30,upper:80}).anomaly==='low');
ok(W.solvePoint({...base,yplus:0},{target:50,lower:30,upper:80}).status==='missing');
ok(!W.solvePoint(base,{lower:2,upper:1}).N);
ok(!W.solvePoint(base,{fraction:1}).N);
ok(W.solvePoint({...base,H:.00002}).status==='infeasible');
for(const mode of ['tanh','unknown',undefined]){
 const v=W.solvePoint({...base,mode});ok(!v.N&&!v.r);near(v.h1,.00004);
 const j=W.solvePoint({...base,mode},{geometric:true});ok(j.assumed&&j.N>0);
}
function demo(overrides={}){
 const m={values:{h1:{value:20e-6,origin:'native'},H:{value:.003,origin:'native'},N:{value:14},mode:{value:'geometric'},control:{value:'wall'}},
  groups:[{name:'Fin',count:4},{name:'Body',count:1}],notes:[],state:'ok',source:'a'.repeat(64)};
 const record={mesh:m,cache:{},values:Array.from({length:160},(_,i)=>[i,.5,.03,.0002]),equations:['p'],step:159};
 const grid={f:{yplus:[16,8,1.2,7,5],wall_distance:[.00032,.00004,.00001,.000007,.00003]},area:[1,2,4,5,8],ids:[2,4,7,10,20],
   groups:[['Fin',0,4],['Body',4,1]],v:[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[2,0,0],[2,1,0],[2,2,0],[1,2,0],[3,1,0],[3,2,0]],
   p:[[0,1,2,3],[1,4,5,2],[2,5,6,7],[5,8,9,6],[4,8,5]],...overrides};
 W.bind(record,grid,{method:'export'});return record;
}
const doc=demo(),s=W.evaluate(doc),x=W.select(s),b=W.summary(s);
ok(s.total.high===4&&s.total.low===0&&s.groups[0].patchCount===2,'full edges only, not a vertex');
near(b.areaFraction,.8);ok(x.patchCount===2);ok(x.patchLimit.face===4);ok(x.groupLimit.face===10);
near(x.trial.h1,.00001);near(x.trial.limitY,1);near(x.trial.estimatedY,.25);near(x.baseline.h1,.00002);
ok(x.trial.N>x.baseline.N&&x.trial.withinBand);
ok(W.members(s,0).length===2&&!W.members(s,0).includes(3),'no connection across a single vertex');
ok(W.members(s,2).length===0);
ok(W.select(s,2).solved.status==='clear');ok(W.select(s,4).patchCount===1);
ok(A.diagnose(doc).issues.some(q=>q.code==='WALL_Y_REDESIGN'));
ok(A.diagnose(doc).wallFeedback.flagged===4);
const stable=A.diagnose(doc,'en',{target:30,upper:80});ok(!stable.wallFeedback.flagged);
ok(!stable.issues.some(q=>q.code==='WALL_Y_REDESIGN'));
const chosen=D.fromCase(doc,b),r=D.evaluate(chosen);
assert.throws(()=>D.fromCase(demo(),b),/source/);count++;
const restoredPoint=B.restore(JSON.parse(B.json(r)));restoredPoint.active=3;
ok(!D.copyText(D.evaluate(restoredPoint)),'reopening a reference does not grant copy permission');
const bandCase=demo({f:{yplus:[8,4,.25,.25,.8],wall_distance:[.00008,.0008,.00002,.00002,.00005]}});
const tooWide=W.select(W.evaluate(bandCase,{target:1,lower:.5,upper:1.2}),0);
ok(!tooWide.bounds.feasible&&tooWide.trial.why==='NO_COMMON_BAND'&&!tooWide.trial.N);
const opposed=demo({f:{yplus:[4,3,.9,1,.8],wall_distance:[.0004,.0003,.00002,.00003,.00005]}});
const limited=W.summary(W.evaluate(opposed,{target:1,lower:.5,upper:1.2}));
ok(limited.selected.directionConflict&&limited.selected.trial.withinBand);
const suspended=D.fromCase(opposed,limited);suspended.active=2;ok(!D.copyText(D.evaluate(suspended)));
const mismatch=W.solvePoint({...base,localH1:.02,localFraction:.5});
ok(!mismatch.h1&&mismatch.why==='DISTANCE_CONFLICT');
near(r.plans[1].h1,x.baseline.h1);near(r.plans[2].h1,x.trial.h1);
near(r.plans[3].h1,x.solved.h1);near(r.plans[2].limitY,1);
ok(B.report(r).includes('自动诊断与局部网格联动'));ok(!B.report(r).includes('[object Object]'));
ok(B.csv(r).includes('limiting_face'));
const reloaded=D.evaluate(B.restore(JSON.parse(B.json(r))));
ok(!reloaded.inputs.feedback&&!reloaded.plans[2].yPlus,'no promotion of restored worksheet into authentic evidence');
const csv=W.readCSV(W.csvTemplate());
const table=D.evaluate(D.fromCase(csv));
ok(table.regions.cells===null&&!table.regions.rows.some(x=>x.bound||x.faces),'CSV rows do not determine mesh face counts');
ok(B.report(table).includes('CSV SHA-256')&&!B.report(table).includes('SIM SHA-256'));
ok(W.evaluate(csv).total.flagged===2);
ok(!W.summary(W.evaluate(csv)).selected.patchCount,'tables have no adjacency');
ok(W.summary(W.evaluate(csv)).selected.solved.N>0);
for(const text of ['group,face,yplus\na,1,-1','group,face,yplus\na,1,5\na,1,2','group,face,yplus,wall_distance_mm\na,1,5,.001',
 'group,face,yplus,step\na,1,5,6\na,2,4,7','group,face,yplus,mode\na,1,1,foo','group,face,yplus,mode\na,1,1,tanh\nb,1,2,geometric']){
 assert.throws(()=>W.readCSV(text));count++;
}
for(let i=1;i<=45;i++){
 const y=1.3+i*4,ratio=1.0001+i*.006,f=.33+i*.005,dist=.0001*(1+i);
 const h=dist/(y*f),limit=h*(4+i);
 const z=W.solvePoint({distance:dist,yplus:y,H:limit,mode:'geometric'},{target:1,fraction:f,rMax:ratio});
 ok(z.ok,'solvable '+i);near(z.h1,h);near(z.recovered,limit);ok(z.previousH<limit*(1+1e-11)&&z.ceilingH>=limit*(1-1e-11));
}
console.log('PASS',count,'wall feedback checks, scope, matched scales, linked plans, targets, limits and independent CSV sources');
