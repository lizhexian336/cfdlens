'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {fromFile,fromPath,recognizes}=require('../engineering-table.js');
const {evaluate}=require('../engineering.js');
const header='"Temperature (K)", "X (m)", "Y (m)", "Z (m)"\r\n',row='1.1e3,1.1,-.3,2.01e-5\r\n';
const f=s=>new File([s],'temperature.csv');
const go=(s,options)=>fromFile(f(s),options);
(async()=>{
  assert.ok(recognizes(header)&&!recognizes(header.replace('(K)','(℃)')));
  const a=await go(header+row);
  assert.equal(evaluate(a.input).checks.find(t=>t.id==='THERMAL.HOT').status,'MISSING_EVIDENCE');
  assert.equal(a.input.locations[0].id,2);
  const bad=[header,header.replace('(K)','(℃)')+row,header+' ,0,0,0',header+'NaN,0,0,0',header+'1.2,-,1,1',header+'1,2,3,4,5',header+'1e400,0,0,0',
   header+'1'.repeat(8300),header.replace('Y (m)','X (m)')+row,header+'1,2,3,',header+row+'\r\n'+row];
  for(const val of bad)await assert.rejects(()=>go(val));
  for(const t of [-1,0,Infinity,NaN])await assert.rejects(()=>go(header+row,{threshold:t}));
  const long=header+row.repeat(65000)+'0,0,0,0\n1111,1,2,3',controller=new AbortController();
  await assert.rejects(()=>go(long,{signal:controller.signal,progress:()=>controller.abort()}),/cancelled/);
  // Exercise the browser UMD branch as well as Node. A File object alone
  // inside Node still has access to a streaming full-file digest.
  const sandbox={CFDEngineeringData:require('../engineering-data.js'),crypto:globalThis.crypto,TextDecoder,TextEncoder};
  require('node:vm').runInNewContext(fs.readFileSync(require.resolve('../engineering-table.js'),'utf8'),sandbox);
  const data=await sandbox.CFDEngineeringTable.fromFile(f(long),{threshold:1100});
  const y=data.input,u=y.trace[0];
  assert.equal(u.rows,65002);assert.equal(u.exceeded,1);assert.equal(u.nonpositive_K,1);assert.equal(y.locations[0].id,65003);
  assert.equal(y.locations.length,24);assert.equal(y.locations[23].id,24);assert.equal(data.digest,null);
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'cfdlens-csv-')),file=path.join(folder,'temperature.csv');
  try{
     fs.writeFileSync(file,long);
     const z=await fromPath(file,{threshold:1100});
     assert.equal(z.digest,require('node:crypto').createHash('sha256').update(long).digest('hex'));
     assert.equal(y.source.blockManifestSHA256,z.input.source.blockManifestSHA256);
     assert.deepEqual(z.input.trace,structuredClone(y.trace));assert.deepEqual(z.input.locations,structuredClone(y.locations));
     assert.equal((await go(long)).digest,z.digest);
  }finally{fs.unlinkSync(file);fs.rmdirSync(folder)}
  console.log('PASS streamed CSV block boundary, limits, extrema, whole-file and block identities, cancellation and malformed rows');
})().catch(e=>{console.error(e);process.exitCode=1});
