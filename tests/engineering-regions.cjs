'use strict';
const assert=require('node:assert/strict'),{regions}=require('../engineering-space.js');
const d=require('../engineering-data.js'),source='1'.repeat(64);
const x=d.empty(d.source('STAR-CCM+','foamlab','analytic surface split',null,source));
for(const [k,v,u]of [['area',2,'m²'],['speed',2,'m/s'],['rho',1,'kg/m³'],['forcePressure',1,'Pa']]){
 x.quantities[k]=d.quantity(k,{unit:u,value:v,from:'fixture'});
}
x.axes.drag=[1,0,0];
/* Native signed check. First region contributes (3 - 1) + 3 = 5 N and
 * second contributes 2 * (-(2 - 1) + 0.5) = -1 N. qA=4 N. */
x.history={iteration:[12],cd:[1],cdp:[0],cdf:[1]};
const doc={identity:source,step:12,post:{references:{scale:'report',speed:2,rho:1,area:2,q:2,force_pressure:1},
  wall:{source,step:12,wall:true,p:[[],[]],ids:[111,222],groups:[['A',0,1],['B',1,1]],
  f:{tau_x:[3,.5],tau_y:[0,0],tau_z:[0,0],pressure:[3,2],drag_density:[5,-.5]},
  extra:{forceVerified:true,areas:[1,2],normals:[[1,0,0],[-1,0,0]],integrals:{cd:1,cdp:0,cdf:1}}}}};
const actual=regions(x,doc);
assert.deepEqual(actual.map(k=>[k.force_N,k.value,k.cdp,k.cdf]),[[5,1.25,.5,.75],[-1,-.25,-.5,.25]]);
const cases=[
 (q,y)=>q.history.iteration[0]++,(q,y)=>y.post.references.area++,(q,y)=>y.post.references.q++,
 (q,y)=>y.post.wall.extra.forceVerified=false,(q,y)=>y.post.wall.groups.splice(1),
 (q,y)=>y.post.wall.groups[1][1]=0,(q,y)=>q.quantities.rho.si=null,
 (q,y)=>q.axes.drag=[-1,0,0],(q,y)=>y.post.references.force_pressure=2,
 (q,y)=>y.post.wall.extra.areas[0]=0,(q,y)=>y.post.wall.extra.normals[1]=null,
 (q,y)=>y.post.wall.f.tau_z[1]=null,(q,y)=>y.post.wall.f.drag_density[1]=.5,
 (q,y)=>q.history.cdp[0]=.1,(q,y)=>y.post.wall.extra.integrals.cdf=.4,(q,y)=>q.source.sha256='a'.repeat(64)
];
for(const change of cases){
 const q=structuredClone(x),y=structuredClone(doc);change(q,y);
 assert.equal(regions(q,y),null,change.toString());
}
console.log('PASS signed pressure, shear, regional CD, opposite-facing normals and '+cases.length+' missing/mismatched evidence controls');
