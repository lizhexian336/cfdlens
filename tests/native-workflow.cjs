/* Optional local full-reader test. Uses a new isolated history for each case.
 * The only executable child is the selected offline desktop package worker. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {Library,fileHash,read}=require('../verification/regression/store.cjs');
const {performance}=require('node:perf_hooks');
global.CFDReview=require('../review.js');require('../io.js');
const old=require('../diagnostics.js'),engine=require('../engineering.js'),report=require('../engineering-report.js');
const [base,pkg,root,key]=process.argv.slice(2);
const spec={
  DLR09:{target:'CFDLENS-CONV-001-B-DLR09',count:800,last:[.606500391,.038890635,-.153119846]},
  DLR13:{target:'CFDLENS-CONV-001-B-DLR13',count:1600,last:[.49973774659488485,.033518753659426095,-.15513478814100018]},
  CRM20:{target:'CFDLENS-CONV-001-B-CRM20',count:506,last:[.5677637238251719,.03495518498124593]}
}[key];
assert(spec&&base&&pkg&&root,'Usage: new-folder desktop-folder evidence-directory DLR09|DLR13|CRM20');
const dir=path.resolve(base),app=path.resolve(pkg),history=path.join(dir,'History');
const reader=path.join(app,'runtime','python.exe'),worker=path.join(app,'worker.py');
const lib=new Library(root);
const proof={case:key,steps:[],checks:[],utc:new Date(),status:'FAIL'};
fs.mkdirSync(dir);fs.mkdirSync(history);
const store=()=>fs.writeFileSync(path.join(dir,'checks.json'),JSON.stringify(proof,null,2));
const ok=(test,title)=>{assert.ok(test,title);proof.checks.push(title)};
const close=(a,b,t=1e-10)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
function job(op,props){
  const t=performance.now();
  const p=spawnSync(reader,['-B','-I','-X','utf8',worker,history],{cwd:app,input:JSON.stringify({op,...props})+'\n',
     windowsHide:true,timeout:360000,encoding:'utf8',maxBuffer:2097152,env:{...process.env,CFDLENS_PROGRESS:'1'}});
  fs.writeFileSync(path.join(dir,proof.steps.length+'-'+op+'.log'),p.stderr||p.error?.message||'');
  if(p.status!==0)throw Error((p.stdout||p.stderr||p.error?.message||'Worker exit '+p.status).slice(-340));
  const rec=JSON.parse(p.stdout);
  proof.steps.push({op,elapsedMs:performance.now()-t,id:rec.id,sha256:rec.sha256});store();
  return rec;
}
function archive(row){
  assert.match(row.id,/^[a-f0-9]{32}$/);
  const f=path.join(history,row.id+'.json'),meta=read(path.join(history,row.id+'.meta'));
  const hash=fileHash(f);
  ok(meta.sha256===hash&&row.sha256===hash,'worker receipt '+row.op);
  const raw=read(f);
  ok(raw.desktop_source===proof.source&&raw.run_id===row.id,'source and history id '+row.op);
  return raw;
}
async function run(){
 const card=lib.record(lib.catalog.get(spec.target)),native=card.raw_evidence.find(x=>x.uri==='local://witness/'+key);
 const src=lib.resolve(native.uri),fixture=lib.resolve(card.raw_evidence[0].uri);
 if(!src||!fs.existsSync(src)||!fixture||!fs.existsSync(fixture)){proof.status='MISSING_EVIDENCE';process.exitCode=3;return}
 const baseline=fs.statSync(src);
 ok(path.extname(src).toLowerCase()==='.sim'&&fileHash(src)===native.sha256&&fileHash(fixture)===card.checksum,'sealed raw and historical input');
 proof.source=native.sha256;proof.bytes=baseline.size;proof.worker=fileHash(worker);
 const anchor=read(fixture);
 let row=job('analyze',{path:src}),raw=archive(row);
 const wall=raw.surface?.content_sha256;
 if(key==='DLR13'){
   ok(raw.surface.face_count===19519&&raw.post_fields.wall,'original irregular wall');
   row=job('cut',{id:row.id,sha256:row.sha256,axis:'y',coord:'-0.24037',normal:''});raw=archive(row);
   ok(raw.surface.content_sha256===wall,'recut retains wall');
   row=job('gradients',{id:row.id,sha256:row.sha256});raw=archive(row);
   ok(raw.surface.content_sha256===wall,'3D gradient work preserves original wall');
 }
 const savedHash=row.sha256;
 const reopened=job('reopen',{id:row.id});
 ok(reopened.id===row.id&&fileHash(path.join(history,row.id+'.json'))===savedHash,'immutable reopen');
 const current=await global.CFDInput.report(raw),d=current.engineering,r=engine.evaluate(d,{lang:'zh'});
 const diagnosis=old.diagnose(current,'zh');
 ok(!diagnosis.invalid&&!current.nativeEvidenceRejected&&!!d,'accepted by original and new pipelines');
 ok(d.source.sha256===native.sha256&&d.history.iteration.length===spec.count&&d.history.iteration.every((t,j)=>t===j+1),'all common indices');
 const h=d.history;
 for(const [j,k]of ['cl','cd','cm'].entries()){
   if(j<spec.last.length)ok(close(h[k]?.at(-1),spec.last[j],1e-9),'last '+k);
 }
 for(const k of ['cl','cd','cdp','cdf']){
    const a=anchor.history[k];ok(a.length>0&&a.every((v,i)=>close(v,h[k][anchor.history.iteration[i]-1],1e-11)),k+' matches every anchored step');
 }
 proof.count=h.iteration.length;proof.last={cl:h.cl.at(-1),cd:h.cd.at(-1),cm:h.cm?.at(-1)??null};
 proof.legacyFindings=diagnosis.issues.map(q=>q.code);
 proof.findings=r.issues.map(t=>t.id);
 ok(!proof.legacyFindings.includes('NO_MONITOR_WINDOW'),'monitor window is present');
 if(key==='CRM20'){
    ok(current.monitorProof?.confirmed&&proof.legacyFindings.includes('WALL_Y_REDESIGN'),'CRM curves, evidence and wall redesign');
    ok(['cl','cd','cdp','cdf'].every(k=>raw.native_curve_aliases?.some(t=>t.shared_with===k&&t.descriptor.projection.usage==='PROJECTION_ONLY')),'four exact duplicate views retained as aliases');
 }else ok(raw.monitor_review.state==='paired'&&current.monitorProof?.confirmed,'audited native monitor history');
 if(key==='DLR13'){
   const g=current.post.planes[0];
   ok(new Set(g.ids).size===6661&&g.ids.length===6677&&['grad_p','grad_rho','vort','qcriterion'].every(k=>g.f[k]?.every(Number.isFinite)),'all real DLR cut quantities');
   ok(current.post.wall.p.length===19519&&current.post.wall.extra.forceVerified,'mapped wall and force checks');
   ok(d.forceRegions?.length===2,'two load partitions');
   for(const k of ['cd','cdp','cdf']){
     const sum=d.forceRegions.reduce((s,t)=>s+t[k==='cd'?'value':k],0);
     ok(close(sum,h[k].at(-1),1e-10),'signed regional closure '+k);
   }
   proof.regions=d.forceRegions;
   ok(d.signals.length===16&&r.signals.rows.every(x=>x.valid)&&!r.tracking.eligible,'8 paired surface branches and a single static state');
   const dataset=lib.record(lib.catalog.get('CFDLENS-BENCH-055-A-WB-273'));
   const lot=dataset.raw_evidence.find(e=>e.uri==='local://witness/LOT273'),p=lib.resolve(lot.uri);
   ok(p&&fileHash(p)===lot.sha256,'original experimental file hash');
   fs.writeFileSync(path.join(dir,'tunnel-overlay.private.json'),JSON.stringify({...raw,
     tunnel_attachment:{encoding:'utf-8',source:proof.source,text:fs.readFileSync(p,'utf8'),sha256:lot.sha256}}),{flag:'wx'});
 }
 const receipt=job('diagnose',{id:row.id,sha256:row.sha256,audit:diagnosis,language:'zh'});
 const dest=path.join(dir,'full-export.private.json');
 job('export',{id:row.id,sha256:row.sha256,target:dest,signature:receipt.signature});
 ok(read(dest).diagnosis?.input_sha256===row.sha256&&fileHash(path.join(history,row.id+'.json'))===row.sha256,'export and unchanged record');
 const pack=report.pack(d,r,{digest:savedHash,record:row.id});
 fs.writeFileSync(path.join(dir,'engineering.html'),report.html(pack));
 fs.writeFileSync(path.join(dir,'engineering.json'),JSON.stringify(pack));
 fs.writeFileSync(path.join(dir,'findings.csv'),report.findingsCSV(pack));
 const after=fs.statSync(src);
 ok(baseline.size===after.size&&baseline.mtimeMs===after.mtimeMs&&fileHash(src)===native.sha256,'native source unchanged');
 proof.status='PASS';
}
run().catch(e=>{proof.error=e.stack.slice(0,900);process.exitCode=1;console.error(e.stack)})
  .finally(()=>{proof.end=new Date();store();console.log(key,proof.status,proof.checks.length,'checks',proof.count,'steps')});
