'use strict';
const assert=require('node:assert/strict');
const engine=require('../engineering.js');
const {base,grid,history,shock}=require('../verification/fixtures/development.cjs');
const status=(r,k)=>r.checks.find(x=>x.id===k).status;
{
 const x=base('independent-polynomial','MESH');
 // These three values satisfy f(h)=0.04+0.0025h² on h=4,2,1.
 // They have complete provenance, yet the relative GCI ratio is 0.85.
 x.gridStudy=grid();
 const r=engine.evaluate(x);
 assert.equal(r.bench.grid.available,true);
 assert.equal(r.bench.grid.order,2);
 assert.ok(Math.abs(r.bench.grid.asymptotic-.85)<1e-12);
 assert.equal(r.bench.grid.eligible,false);
 assert.equal(r.bench.grid.gci,null);
 assert.equal(r.bench.grid.independenceEstablished,false);
 assert.equal(status(r,'BENCH.GRID'),'WARNING');
 assert.equal(status(r,'MESH.INDEPENDENCE'),'PASS');
 x.gridStudy.levels[1].converged=false;
 const q=engine.evaluate(x);
 assert.equal(status(q,'MESH.INDEPENDENCE'),'WARNING');
 assert.equal(q.bench.grid.gci,null);
}
{
 const x=base('different-basis','CONV');x.model.regime='unsteady';x.history=history();
 const summary=engine.evaluate(x);
 assert.equal(summary.drag.closed,true);
 assert.equal(summary.drag.classification,'INSUFFICIENT_EVIDENCE');
 assert.equal(status(summary,'CONV.SHORT'),'NOT_APPLICABLE');
 x.history.cdf[179]+=.01;
 assert.equal(status(engine.evaluate(x),'FORCE.CLOSURE'),'FAIL');
}
{
 const x=base('wall-mach-control','SHOCK');x.signals=[shock({kind:'flat'})];
 x.signals[0].mach.fill(0);x.signals[0].machSource='wall';
 const r=engine.evaluate(x);
 assert.equal(status(r,'SHOCK.SINGLE'),'PASS');
 assert.equal(r.signals.rows[0].ignoredWallMach,true);
 x.signals=[shock()];x.signals[0].mach.fill(0);x.signals[0].machSource='wall';
 delete x.signals[0].pressure;delete x.signals[0].density;
 const q=engine.evaluate(x);
 assert.equal(q.signals.rows[0].weak.length,1);assert.equal(q.signals.rows[0].candidates.length,0);
 assert.notEqual(status(q,'SHOCK.SINGLE'),'PASS');
 assert.equal(q.signals.rows[0].confirmed,false);
}
{
 const x=base('same-lines','SHOCK');
 x.snapshots=[20,40,60].map((step,i)=>({identity:'A',coordinateSystem:'lab',step,signals:[shock({motion:i*.035})]}));
 assert.equal(engine.evaluate(x).tracking.moving,true);
 for(const key of ['mesh','model','coordinateSystem','geometry','caseGroup']){
   const y=structuredClone(x);y.snapshots[1][key]='other';
   assert.equal(engine.evaluate(y).tracking.eligible,false);
 }
 x.snapshots[1].signals[0].side='lower';
 assert.equal(engine.evaluate(x).tracking.eligible,false);
}
console.log('PASS independent boundary checks for grid eligibility, physical time, missing outer Mach and spatial identity');
