'use strict';
const assert=require('node:assert/strict');
const M=require('../mesh.js'),D=require('../mesh-design.js'),B=require('../mesh-report.js');
let checks=0;
function yes(ok,name){assert.ok(ok,name);checks++}
function near(a,b,rel=2e-10){
 assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=Math.max(1e-300,Math.abs(b)*rel),a+' vs '+b+' @ '+rel);checks++;
}
function has(r,k){yes(r.issues.some(x=>x.code===k),k)}
const input={Ma:.75,Re:3000000,L:.1412,T:300,mu:1.85508e-5,gamma:1.4,R:287.05};
const f=M.flow(input),w=M.wall(f,{target:1,x:input.L,actual:2e-6,H:.0012});
yes(f.complete&&w.complete,'specified SI reference');
for(const [k,x]of Object.entries({V:260.414213321777,rho:1.51350728967811,P:130335.68025063,q:51319.67409869,Tt:333.75,a:347.2189510957}))near(f.values[k],x);
for(const [k,x]of Object.entries({ReX:3e6,cf:.00299845444994,uTau:10.0832007605,y:1.21556926861e-6,h1:2.43113853722e-6,delta:.00264613605208,tau:153.879705171,actualY:.822659823529}))near(w.values[k],x);
near(w.values.y*2,w.values.h1);near(w.values.h1,w.values.h1Check);near(w.values.coverage,.0012/w.values.delta);
for(const [x,k]of [[['P','V','L','T','mu'],'Re'],[['P','V','Ma','Re','mu'],'L'],[['Tt','Ma','Re','L','nu','rho'],'mu'],[['V','Re','L','Tt','mu'],'P'],[['P','T','Re','L','nu'],'Ma'],[['P','Ma','Re','L','mu'],'T'],[['V','Ma','Re','mu','L'],'rho'],[['P','rho','Ma','nu','Re'],'L'],[['rho','V','mu','Re','Ma'],'T']]){
 const v=Object.fromEntries(x.map(n=>[n,f.values[n]]));
 const y=M.flow(v);yes(y.ok,x.join(','));near(y.values[k],f.values[k]);
}
const a=M.flow({Pref:101325,Pg:-2000,T:300,Ma:.25,mu:1.8e-5,L:.2});
near(a.values.P,99325);yes(a.ok,'negative gauge');
near(M.flow({Pref:0,Pg:89900}).values.P,89900);
has(M.flow({Pg:17000}),'GAUGE');
yes(!M.flow({Pg:-102000,Pref:101325}).ok,'impossible pressure');
has(M.flow({P:101325,T:300}),'UNDERDETERMINED');
has(M.flow({...input,Ma:.7,V:210}),'CONFLICT');
has(M.flow({...input,rho:1.8}),'CONFLICT');
has(M.flow({Ma:.2,Tt:270,T:300}),'TOTAL_T');
has(M.flow({...input,gamma:1}),'GAMMA');
for(const k of ['T','Ma','V','P','L','Re','mu','nu','rho','R','gamma']){
 for(const v of [0,-1,'1e600','1e-999',' 1 mm','NaN',Infinity]){
   yes(!M.flow({...input,[k]:v}).ok,'invalid '+k+'='+String(v));
 }
}
for(const [v,u,b,x]of [[1,'m','μm',1e6],[2,'μm','mm',.002],[.1,'cm','m',.001],[2,'MPa','Pa',2e6],[110.2,'kPa','MPa',.1102],
 [26.85,'℃','K',300],[0,'℃','K',273.15],[-60,'°C','K',213.15],[300,'K','℃',26.85]])near(M.convert(v,u,b),x);
for(const u of [[1,'kg','Pa'],['1e309','m','mm'],[2,'kPa','m'],[1,'K','kg'],[-273.15,'℃','K']]){
 assert.throws(()=>M.convert(...u));checks++;
}
const su=M.flow({...input,mu:undefined,viscosity:'sutherland'});
near(su.values.mu,1.84591625119758e-5);near(M.flow({viscosity:'sutherland',mu:su.values.mu}).values.T,300);
const corr=M.flow({P:su.values.P,L:input.L,Ma:.75,Re:3e6,viscosity:'sutherland'});
near(corr.values.T,300);near(corr.values.rho,su.values.rho);
const airSet={Ma:.75,L:.1412,rho:1.5135072896781112,Re:3014893.0084934365,viscosity:'sutherland'};
const coupled=M.flow(airSet);near(coupled.values.T,300);near(coupled.values.mu,su.values.mu);
has(M.flow({...airSet,Re:2159791.775090327}),'SUTHERLAND_BOUND');
for(const T of [180,235,300,500,1270]){
 const a=M.flow({T,rho:.9,Ma:.45,L:1.1,viscosity:'sutherland'});
 const b=M.flow({Re:a.values.Re,rho:.9,Ma:.45,L:1.1,viscosity:'sutherland'});
 near(b.values.T,T);near(b.values.V,a.values.V);
}
has(M.flow({...input,viscosity:'sutherland'}),'CONFLICT');
const fixed=M.flow({V:25,rho:1.2,L:1,mu:1.8e-5,medium:'fixed'});
near(fixed.values.Re,1.2*25/1.8e-5);yes(!fixed.values.T&&!fixed.values.Ma,'fixed density');
const lam=M.wall(f,{target:1,x:.0706,fraction:.25,regime:'laminar'});
near(lam.values.cf,.664/Math.sqrt(1.5e6));near(lam.values.delta,5*.0706/Math.sqrt(1.5e6));near(lam.values.h1,lam.values.y/.25);
const manual=M.wall(f,{target:1,x:.1412,friction:'manual',cf:.004});
near(manual.values.tau,f.values.q*.004);near(manual.values.uTau,f.values.V*Math.sqrt(.002));
const tau=M.wall(f,{target:1,x:.1412,tau:manual.values.tau,actual:manual.values.h1});
near(tau.values.cf,.004);near(tau.values.actualY,1);
near(M.wall(M.flow({L:.1412,Re:3e6}),{target:1,useL:true}).values.h1,w.values.h1);
near(M.wall(M.flow({rho:1.2,mu:1.8e-5}),{target:1,tau:1.2}).values.y,1.5e-5);
has(M.wall(f,{target:1,x:1,ReX:3e6}),'RE_X_CONFLICT');
has(M.wall(f,{target:1,useL:true,tau:1,cf:.01}),'SHEAR_CONFLICT');
for(const k of ['x','fraction','target','cf','tau','actual','H','ReX'])yes(!M.wall(f,{target:1,x:.1412,[k]:0}).ok,'zero '+k);
yes(!M.wall(f,{target:1,x:.1412,fraction:1}).ok,'centre must be inside');
for(const [N,H,r] of [[18,.0012,1.34523297988],[27,.00265,1.23757014263]]){
 const p=M.prism({solve:'r',h1:2e-6,H,N});near(p.values.r,r);near(p.rows.at(-1).cumulative,H);
 const d=M.prism({solve:'h1',H,N,r:p.values.r});near(d.values.h1,2e-6);
}
const cap=M.prism({solve:'limit',rMax:1.2,h1:2e-6,H:.00265});
yes(cap.values.N===31&&cap.values.previousH<.00265&&cap.values.ceilingH>=.00265,'minimal count');
near(cap.values.r,1.1967153986355363);near(cap.rows.at(-1).cumulative,.00265);
const round=M.prism({solve:'N',r:1.2,h1:2e-6,H:.00265});near(round.values.rAdjusted,cap.values.r);
near(round.values.H,.002838515765597234);yes(round.values.N===31,'fixed rounding');near(M.growth(2e-6,20,1.2),.00037337599924474734);
for(const r of [1,1-1e-12,1+1e-12,1+1e-8,.98,1.2,1.0005]){
 for(const N of [2,3,8,16,32,80]){
   const h1=2e-6;let h=h1,H=0;
   for(let k=0;k<N;k++){H+=h;h*=r}
   const p=M.prism({solve:'H',r,N,h1});
   yes(p.complete&&p.rows.length===N,'series size');
   near(p.values.H,H);near(p.values.hn,h/r);near(p.rows[0].center,h1*.5);near(p.rows.at(-1).center,H-h/(2*r));
   near(M.prism({solve:'h1',H,r,N}).values.h1,h1);
   near(M.prism({solve:'r',H,h1,N}).values.r,r);
   const count=M.prism({solve:'N',H,h1,r});yes(count.values.N===N,'near integer '+N+' r='+r);near(count.values.rAdjusted,r);
 }
}
const maxN=M.prism({solve:'H',N:M.limit,r:1+1e-12,h1:1e-8});
yes(maxN.rows.length===M.limit,'large row count');near(maxN.rows.at(-1).cumulative,maxN.values.H,1e-10);
for(const x of [{N:-2},{r:0},{N:1.5},{N:M.limit+1},{h1:0},{N:50000,r:4}])yes(!M.prism({solve:'H',N:15,r:1.2,h1:2e-6,...x}).ok,'guard '+JSON.stringify(x));
has(M.prism({solve:'limit',rMax:1,H:2.4,h1:1}),'LIMIT_INFEASIBLE');
has(M.prism({solve:'N',H:2,h1:1,r:.5}),'NO_LAYERS');
has(M.prism({solve:'check',N:3,r:1,H:4,h1:1}),'CLOSURE');
has(M.prism({solve:'H',N:3,r:1,H:4,h1:1}),'OVERDEFINED');
has(M.prism({model:'tanh',solve:'H',N:3,r:1,h1:.1}),'NON_GEOMETRIC');
const one=M.prism({solve:'limit',H:1,h1:1,rMax:1.2});has(one,'NON_UNIQUE');near(one.rows[0].center,.5);
yes(one.complete&&one.values.r==null,'single layer has no rate');
const nonunique=M.prism({solve:'r',N:1,H:1,h1:1});
yes(!nonunique.complete&&nonunique.values.r==null,'inverting the rate still requires a second layer');
has(M.prism({solve:'N',r:.8,h1:2e-6,H:1e-5}),'NO_LAYERS');
const design=D.example();design.resources={faces:20000,core:.001,bytes:4096};
const d=D.evaluate(design),p=d.plans[0];near(p.cells,360000);near(p.memoryMiB,1406.25);near(p.transition,.001/p.hn);
yes(p.issues.some(i=>i.code==='GROWTH')&&p.issues.some(i=>i.code==='COVERAGE')&&p.issues.some(i=>i.code==='JUMP'),'advisory risks');
design.policy={...design.policy,growth:1.4,coverage:.4,transition:4};const relaxed=D.evaluate(design);
yes(!relaxed.plans[0].issues.length,'user-defined limits');
const text=D.copyText(d);yes(text.includes('Wall Thickness')&&text.includes('0.002 mm')&&text.includes('18'),'copy text');
const bad=D.example();bad.plans[0].model='tanh';yes(!D.copyText(D.evaluate(bad)),'no settings for tanh');
const invalid=D.example();invalid.flow.V=1;yes(!D.copyText(D.evaluate(invalid)),'no transfer when contradictory');
const csv=B.csv(d);yes(csv.includes('signed')||csv.includes('137')||csv.includes('1.34523297988'),'export values');
const snapshot=JSON.parse(B.json(d));snapshot.plans[0].h1=2;snapshot.inputs.archive={name:'<b>'};
const restored=D.evaluate(B.restore(snapshot));near(restored.plans[0].h1,2e-6);yes(!restored.inputs.archive,'ignore supplied provenance');
for(const lang of ['zh','en']){
 const ar=D.example();ar.plans[0].name='=HYPERLINK("<script>")';
 const doc=D.evaluate(ar,lang);const page=B.report(doc);
 yes(!/<script/i.test(page)&&page.includes('&lt;script&gt;')&&(page.match(/<svg\b/g)||[]).length===6,'static charts and escaping');
 yes(B.csv(doc).includes("'=HYPERLINK"),'formula-safe export');
}
console.log('PASS',checks,'mesh computations, input checks, layer limits, goals, reports and worksheet consistency.');
