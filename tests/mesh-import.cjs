'use strict';
/* checkMesh evidence is not an iteration trace, even when it contains a Time line. */
const assert=require('node:assert/strict'),map=require('../engineering-import.js'),E=require('../engineering.js');
function sample(tag,result,completed=true){
 return ['Build : v2506','Exec : checkMesh','Create time','Time = '+tag,'Mesh stats','    cells: 12345',
  'Checking topology...','Checking geometry...',result,completed?'End':''].join('\n')+'\n';
}
function read(raw){
 const d=map.openFoam(raw,'log.checkMesh');
 const out=E.evaluate(d);
 assert.equal(d.history,undefined);
 return {code:out.checks.find(x=>x.id==='MESH.QUALITY').status,mesh:d.mesh};
}
let count=0;
for(const time of ['constant','0','1e-6']){
 for(const n of [1,3,7]){
   const out=read(sample(time,'Failed '+n+' mesh checks.'));
   assert.equal(out.mesh.quality.failedChecks,n);assert.equal(out.code,'WARNING');count++;
 }
 assert.equal(read(sample(time,'Mesh OK.')).code,'PASS');count++;
 assert.equal(read(sample(time,'Mesh OK.',false)).code,'MISSING_EVIDENCE');count++;
 assert.notEqual(read(sample(time,'Failed 4 mesh checks.\nMesh OK.')).code,'PASS');count++;
}
console.log('PASS '+count+' mesh log adapter checks, incl. incomplete and conflicting markers');
