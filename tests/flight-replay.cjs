'use strict';
/* Operator-selected local aircraft package. The input files are immutable
 * exports, not commands. Run independently of the signed-label cohorts. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {clean,read,fileHash}=require('../verification/regression/store.cjs');
global.CFDReview=require('../review');require('../io');
const D=require('../duct-core'),B=require('../aero-core'),E=require('../engineering'),P=require('../polar-core'),F=require('../flight-data'),R=require('../rotor');
const [folder,key,output]=process.argv.slice(2);
const counts={pass:0},now=performance.now();
const test=(x,n)=>{assert.ok(x,n);counts.pass++};
const near=(a,b,t=1e-9)=>test(Number.isFinite(a)&&Math.abs(a-b)<=t,'Expected '+b+', observed '+a);
async function run(){
  if(!folder||!fs.existsSync(folder))return 3;
  const base=path.resolve(folder);
  if(key==='rotor'){
     const f=clean(base,'Rotor67/rotor-points.json');if(!fs.existsSync(f))return 3;
     const sha=fileHash(f);test(sha===R.pinned,'Local Rotor 67 packet changed');
     const x=R.run(read(f),sha);
     test(x.length===2,'Two R67 snapshots');
     for(const [i,v]of x.entries()){
       near(v.pr,[1.7289959666834593,1.6414363305538495][i],1e-12);
       near(v.tr,[1.1869759497972905,1.1635958076686455][i],1e-12);
       near(v.eta,[.9056827466165486,.9297694523707123][i],1.e-12);
       near(v.correctedFlow,[32.31,34.57][i]);test(v.correctedRPM===null&&v.netThrust===null,'No unmeasured speed or thrust');
     }
     return {source:sha,records:x};
  }
  const refs=read(clean(base,'provenance.private.json'));
  test(['1200','1600','wing'].includes(key)&&refs.length>=3,'Unknown validation key');
  const r=refs.find(t=>key==='wing'?t.lot==='WB_273':t.lot==='WBPN_183'&&t.name.includes(key));
  test(r&&/^[a-f0-9]{32}$/.test(r.key),'Missing selected snapshot');
  const f=clean(base,'History/'+r.key+'.json');if(!fs.existsSync(f))return 3;
  test(fileHash(f)===r.digest&&fs.statSync(f).size<=96*1024**2,'Stored receipt SHA-256');
  const doc=await CFDInput.report(read(f)),post=doc.post,wall=post.wall;
  test(doc.identity===r.case&&doc.run===r.key&&!post.errors.length&&!doc.engineeringNote,'Registered field source and step');
  const t=B.tunnel(post.tunnelText),pts=[];
  test(t.rows.length===246&&t.stations.length===8,'All wing pressure taps');
  test(t.stations[7].taps.every(v=>v.side==='upper'),'Station 8 upper only');
  for(const s of t.stations){
     const k=wall.groups.findIndex(x=>/机翼/.test(x[0]));
     const p=B.profile(wall,k,s.y,post.tables||[],'prefer');
     pts.push(...B.compare(p,s.taps).rows);
  }
  const metrics=B.measures(pts);
  test(metrics.n===246&&t.meta.excludedCount===(key==='wing'?0:56),'Pressure support and non-wing exclusion');
  near(metrics.rmse,({wing:.12576510563258392,'1200':.12048557913686979,'1600':.12195496506810487})[key],1e-10);
  if(key==='wing'){
     test(doc.cells===689530&&doc.step===1600&&wall.p.length===19519,'Native WB record');
     near(doc.polar.cd,.033518753659426095);
     return {input:r.digest,source:doc.identity,metrics};
  }
  test(doc.cells===1185804&&doc.step===+key&&wall.p.length===35958,'WBNP geometry');
  test((doc.engineering.history?.iteration||[]).length===+key,'All common monitor samples');
  near(doc.polar.cl,key==='1200'?.5036060313651244:.5002820712865815);
  near(doc.polar.cd,key==='1200'?.03801342216076808:.03788076021197828);
  test(doc.polar.partition.status==='PASS'&&doc.polar.partition.partsChecks.length===12,'Raw component report checks');
  for(const x of doc.polar.partition.partsChecks)near(x.delta,0,1e-11);
  test(doc.polarSet?.tunnel?.length===82,'Two AIAA experimental sweeps');
  const series=doc.polarSet.points;
  const first=series.find(t=>t.id==='fields3'),second=series.find(t=>t.id==='WBNP1600');
  const sec=P.secant(first,second,.5);
  near(sec.prediction,.07103423772435065);test(!sec.bracket&&!sec.windowAccepted,'No certified extrapolation');
  test(!series.find(t=>t.id==='changed22').eligible,'Stale parameter excluded');
  test(series.find(t=>t.id==='series-20b').samples===100,'Empty continuum handling');
  const channels=[];
  for(let item of post.planes){
     if(item.lazy)item=await item.load();
     if(item.axis==='y'&&item.pos===-.205){
       const z=item.f;
       test(new Set(item.ids).size===17559&&item.p.length===17586,'Y cut');
       test(!z.tke&&!z.omega&&!!z.mu_t,'SA never implies k or omega');
       for(const k of ['pt','tt','pt_gauge','mu_ratio','dynamic','w_x','vort','p_x','grad_rho','qcriterion','delta_s','pt_loss'])test(z[k].every(Number.isFinite),'Verified '+k);
       test(item.compression&&item.compression.points>=0,'Screen evaluated');
       continue;
     }
     if(item.axis!=='x')continue;
     const comp=D.connected(item,wall);
     const inside=comp.flatMap((c,i)=>c.sealed?[i]:[]);
     test(inside.length===([.08,.15].includes(item.pos)?1:0),'Do not join exterior flow at x='+item.pos);
     if(!inside.length)continue;
     const t=D.station(item,wall,{component:inside[0],ambient:130335.68,correctT:288.15,correctP:101325});
     test(t.closed&&t.topology.edges===t.topology.matched&&t.topology.edges===(item.pos===.08?116:157),'Registered inner-wall perimeter');
     near(t.flux.area,item.pos===.08?.00238833723480252:.002155650917008916,1e-13);
     channels.push(t);
  }
  channels.sort((a,b)=>a.location-b.location);test(channels.length===2,'Two real interior planes');
  const compare=D.compare(...channels);
  test(compare.verified&&compare.thrust===null&&compare.turbine===null&&compare.compressor===null,'Through-flow exclusion');
  const quality=post.spatial.quality?.payload;
  test(quality?.wall.length===35958&&quality.prismCells===942737&&quality.layerStatus[0]===34164,'Prism topology counts');
  test(quality.stats.skew_angle.flagged===35573,'Adjustable angle gate');
  const iso=post.spatial.iso,traces=post.spatial.traces.payload;
  test(iso.payload.shown===iso.payload.fullCount&&iso.payload.field==='mach'&&iso.payload.level===1,'Complete Ma=1 content');
  const mesh=await iso.loadMesh();test(mesh.length===10*iso.payload.shown,'All binary triangle records');iso.dispose();
  test(!iso.mesh,'Release GPU input');test(traces.paths.length===17,'17 actual volume seeds');
  if(key==='1200'){
     near(channels[0].flux.net,.7052588255046081,1e-11);
     near(channels[1].flux.net,.7051816692999991,1e-11);
     near(compare.delta,200.466819285386,1e-6);
     test(iso.payload.shown===672115,'Sonic triangle count');
     test(traces.paths.every(t=>t.reason==='length_limit'),'All 17 propagated');
     near(wall.f.yplus[27870],263.7075385694046);
     test(wall.f.prism_n[27870]===null&&wall.f.prism_stop[27870]===2,'Unresolved column remains null');
     test(post.spatial.inspect.payload.adjacent===7,'Neighbour cell topology');
  }
  test(!E.evaluate(doc.engineering).physicalValidation,'No design approval from checks');
  return {source:doc.identity,input:r.digest,metrics,angles:sec,channels:channels.map(c=>[c.location,c.flux.net,c.pt,c.tt]),
     delta:compare.delta,steps:doc.step,iso:iso.payload.shown,checks:doc.polar.partition.partsChecks.length};
}
run().then(data=>{
 if(data===3){process.exitCode=3;return}
 const rec={key,counts,ms:performance.now()-now,peakMiB:process.resourceUsage().maxRSS/1024,...data};
 if(output)fs.writeFileSync(output,JSON.stringify(rec,null,2),{flag:'wx'});
 console.log('PASS',key,counts.pass,'checks',Math.round(rec.ms),'ms',rec.peakMiB.toFixed(1),'MiB');
}).catch(e=>{console.error(e.stack);process.exitCode=1});
