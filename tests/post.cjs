/* Solver-free, synthetic checks for the offline view and section routines. */
'use strict';
const assert=require('node:assert/strict'),M=require('../post-math.js'),B=require('../aero-core.js');
let checks=0;
function yes(v,label){assert.ok(v,label);checks++}
function near(x,y,tol=1e-11){yes(Number.isFinite(x)&&Math.abs(x-y)<=tol, x+' / '+y)}
function reject(fn){assert.throws(fn);checks++}
const concave=[[0,0,0],[2,0,0],[2,1,0],[1,.4,0],[0,1,0]];
for(const face of [[0,1,2,3,4],[4,3,2,1,0]]){
  const tri=M.triangles(concave,face);yes(tri.length===9,'ear count');
  const native=M.polygon(face.map(i=>concave[i]));let sum=0;
  for(let i=0;i<tri.length;i+=3){
    const t=M.polygon(tri.slice(i,i+3).map(k=>concave[k]));
    yes(M.dot(t.normal,native.normal)>0,'preserve orientation');sum+=t.area;
  }
  near(sum,1.4);near(sum,native.area);
}
yes(!M.triangles(concave,[0,2,1,4]),'crossed loop rejected');
yes(!M.triangles(concave,[0,1,1,4]),'repeated node rejected');
yes(!M.triangles([[0,0],[1,0],[2,0]],[0,1,2]),'zero area rejected');
const patch={wall:false,v:[[0,0],[1,0],[1,1],[0,1],[3,0],[3,1],[6,0],[6,1]],p:[[0,1,2,3],[1,4,5,2],[4,6,7,5]],
 ids:[2,3,4],origin:[0,0,0],u:[1,0,0],w:[0,1,0],normal:[0,0,1],
 pieceAreas:[1,2,3],f:{density:[1,2,2],u:[0,0,0],v:[0,0,0],w:[10,5,-1],pt:[90,70,60],mach:[.5,1.1,1.6]},
 kind:'volume_storage_zero_based',source:'a'.repeat(64),step:2,regionId:4};
const z=B.flux(patch,1,100);
near(z.area,6);near(z.net,24);near(z.positive,30);near(z.negative,6);near(z.reverseAreaFraction,.5);
near(z.stats.pt.area,410/6);near(z.stats.pt.forward,230/3);near(z.stats.pt.reverse,60);
near(z.stats.speed.uniformity,1-(Math.abs(10-23/6)+2*Math.abs(5-23/6)+3*Math.abs(1-23/6))/(2*23));
near(z.recovery,23/30);near(z.referenceLoss,100-230/3);
near(B.flux(patch,-1).net,-24);yes(B.flux(patch,-1).recovery===null,'no reference');
yes(B.flux({...patch,f:{...patch.f,w:[0,0,0]}}).stats.pt.forward===null,'no forward flow');
reject(()=>B.flux({...patch,pieceAreas:[1,2,9]}));
reject(()=>B.flux({...patch,f:{...patch.f,density:[1,null,2]}}));
const limits=M.range([{g:patch}],'mach',[0,1.5]);near(limits.above,1);near(limits.max,1.6);
yes(M.isolines(patch,'mach',[1]).length>0,'sonic segments');
near(M.stats({...patch,ids:[2,3,3],f:{mach:[.5,1.6,1.6]}},'mach').total,2);
reject(()=>M.stats({...patch,ids:[2,3,3]},'mach'));
near(M.center(patch,1)[0],2);
const tpl=B.sidecarTemplate(patch,'pt');
function text(t){return t.map(r=>r.join(',')).join('\n')}
const good=[tpl[0],...tpl.slice(1).map((r,i)=>[...r.slice(0,-1),patch.f.pt[i]+.25]).reverse()];
const a=B.sidecar(patch,text(good));near(a.errors.rmse,.25);near(a.values[2],60.25);
for(const [i,x] of [[0,'b'.repeat(64)],[1,5],[2,45],[3,'wall'],[4,77],[5,99],[6,1],[7,'speed'],[8,'kPa'],[9,0],[9,'NaN'],[9,'']]){
  const t=structuredClone(good);t[1][i]=x;reject(()=>B.sidecar(patch,text(t)));
}
reject(()=>B.sidecar(patch,text(good.slice(0,-1))));
reject(()=>B.sidecar(patch,text([...good.slice(0,3),good[2]])));
const round=[[0,0],[.3,.09],[.7,.04],[1,0],[.6,-.07],[.25,-.03]];
const geometry={wall:true,groups:[['wing',0,6]],boundaries:[1],ids:Array.from({length:6},(_,i)=>i),
 v:[-1,0].flatMap(y=>round.map(([x,z])=>[x,y,z])),
 p:round.map((_,i)=>[i,(i+1)%6,(i+1)%6+6,i+6]),extra:{forceVerified:true,groups:[{start:0,boundary:1,count:6}]},
 area:[1,1,1,1,1,1],f:{cp:[-.8,-.7,-.1,.2,.22,.3],cf:[1,-1,-.1,1,-.3,1]},source:patch.source,step:patch.step,regionId:4,kind:'local_zero_based'};
const air=B.profile(geometry,0,-.3);near(air.chord,1);near(air.eta,.3);near(air.upper.points[1].z,.09);near(air.lower.points[1].z,-.03);
reject(()=>B.profile(geometry,0,-.3,[],'native'));reject(()=>B.profile(geometry,0,1));reject(()=>B.profile(geometry,0,-.3,[],'prefer',.1));
const table={table:2,boundary:1,rows:air.points.map(p=>[p.x,-.3,p.z,0,p.cp]).reverse(),y:-.3};
yes(B.profile(geometry,0,-.3,[table],'native').pointCount===6,'un-ordered sampling table');
reject(()=>B.profile(geometry,0,-.3,[{...table,rows:table.rows.slice(1)}],'native'));
const s=B.separation(geometry);near(s.count,3);near(s.fraction,.5);near(s.regions.length,2);
const wallCSV=B.sidecarTemplate(geometry,'yplus');
const wallResult=B.sidecar(geometry,text([wallCSV[0],...wallCSV.slice(1).map((r,i)=>[...r.slice(0,-1),i])]));
near(wallResult.values.at(-1),5);
const header='section,side,x_c,Cp\n01,upper,0.4,-0.5\n01,lower,0.2,0.3';
const taps=B.tunnel(header);near(taps.rows.length,2);near(taps.rows[0].cp,-.5);
near(B.tunnel(header.replace('Cp','-Cp')).rows[0].cp,.5);
reject(()=>B.tunnel(header.replace('0.4','1.1')));reject(()=>B.tunnel(header.replace('lower','')));
reject(()=>B.tunnel('section,side,x_c,Cp,-Cp\n01,u,0.2,.4,.4'));
yes(B.interpolate(air.upper.segments,0)===null,'no extrapolation');
yes(B.candidates(air,{}).length===0,'an isolated gradient cannot confirm a shock');
console.log('PASS '+checks+' post-processing checks including polygon winding, physical weights, typed imports and missing evidence.');
