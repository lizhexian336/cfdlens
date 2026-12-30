'use strict';
const E=require('../../engineering.js'),S=require('../../engineering-signals.js'),D=require('../../engineering-data.js');
const A=require('../../engineering-import.js'),Shock=require('../../engineering-shock.js'),B=require('../../engineering-bench.js');
const R=require('../../engineering-report.js'),O=require('../oracle/analytic.cjs');
function run(){
 const results=[];
 function test(level,title,fn,expected=true,close=0){
    try{
     const actual=fn();
     const pass=typeof actual==='number'&&typeof expected==='number'?Number.isFinite(actual)&&Math.abs(actual-expected)<=close:actual===expected;
     results.push({level,title,pass,observed:actual??null,reference:expected});
    }catch(e){results.push({level,title,pass:false,observed:e.message.slice(0,140),reference:expected})}
 }
 const throws=fn=>{try{fn();return false}catch{return true}};
 for(const [name,units]of Object.entries({length:[['m',.025],['cm',2.5],['mm',25],['μm',25000]],pressure:[['Pa',155000],['kPa',155],['MPa',.155]],
    temperature:[['K',253.15],['℃',-20]],speed:[['m/s',80],['km/h',288]],area:[['m²',.5],['cm²',5000]],rho:[['kg/m³',12],['g/cm³',.012]]})){
   for(const [unit,value]of units)test(2,'conversion '+name+' '+unit,()=>D.quantity(name,{value,unit,from:'synthetic'}).si,units[0][1],1e-11);
 }
 test(1,'null is not zero',()=>D.quantity('speed',{value:null,unit:'m/s',from:'blank'}).si,null);
 test(1,'unknown reference units block conversion',()=>D.quantity('area',{value:4,unit:'ft',from:'malformed'}).si,null);
 test(1,'independent SI value contradiction',()=>D.quantity('area',{value:400,unit:'cm²',si:4,from:'conflict'}).problem,'contradiction');
 test(1,'invalid tree',()=>throws(()=>D.checkTree(JSON.parse('{"__proto__":{"x":1}}'))));
 test(1,'excess nesting',()=>throws(()=>D.checkTree(JSON.parse('['.repeat(40)+'0'+']'.repeat(40)))));
 test(1,'overlarge column',()=>throws(()=>D.checkTree(new Array(150001))));
 test(1,'no unknown header',()=>throws(()=>A.csv('iteration,CD,forceThing\n1,.1,5')));
 test(1,'empty raw field stays empty',()=>A.csv('iteration,CL,CD\n1,0,').history.cd[0],null);
 test(1,'infinity retained as invalid input',()=>E.evaluate(A.csv('iteration,CD\n1,infinity')).issues.some(x=>x.id==='DATA.NONFINITE'));
 test(1,'a repeated row cannot be sorted away',()=>throws(()=>A.csv('iteration,CD\n1,.03\n1,.02','fixture.csv',null,{sort:true})));
 test(1,'formula token rejected',()=>throws(()=>A.csv('iteration,CD\n1,=SUM(2)')));
 test(1,'quoted injected cell protected',()=>R.csv([[' =1+1']]).includes("' =1+1"));
 const raw=O.nominal();
 const clone=(d=raw)=>structuredClone(d);
 const timer={...raw,model:{regime:'unsteady'},history:{index:'time',time:O.time.t,cdp:O.time.cdp,cdf:O.time.cdf,cd:O.time.t.map(t=>3+2*t)}};
 const window=S.drag(timer);
 test(2,'irregular physical-time mean',()=>window.statistics.cd.mean,O.time.totalMean,1e-12);
 test(2,'irregular physical-time half-window change',()=>window.statistics.cd.drift,O.time.drift,1e-12);
 test(2,'physical-time regression slope',()=>window.statistics.cd.slope,O.time.slope,1e-12);
 test(2,'exact selected physical interval',()=>S.drag(timer,{from:1.1,to:5.9}).statistics.cd.mean,10,1e-12);
 test(3,'steady screen excluded on unsteady signal',()=>E.evaluate(timer).checks.find(q=>q.id==='CONV.SHORT').status,'NOT_APPLICABLE');
 const synchronized=O.nominal();synchronized.history={index:'iteration',iteration:[],cd:[],cdp:[],cdf:[],cl:[]};
 for(let i=1;i<=200;i++){
   synchronized.history.iteration.push(i);synchronized.history.cl.push(.41);
   const x=Math.sin(i*.3)*.001;
   synchronized.history.cdp.push(.02+x);synchronized.history.cdf.push(.01-x);synchronized.history.cd.push(.03);
 }
 test(3,'anti-phase cancellation survives a flat total',()=>E.evaluate(synchronized).drag.classification,'CANCELLATION');
 test(3,'constant total has undefined correlation',()=>E.evaluate(synchronized).drag.sync.p.correlation,null);
 const noF=clone(synchronized);delete noF.history.cdf;
 test(3,'removing friction must withhold attribution',()=>E.evaluate(noF).drag.classification,'INSUFFICIENT_EVIDENCE');
 const invalid=clone(synchronized);invalid.history.iteration[75]=76.5;
 test(3,'invalid index bars numerical attribution',()=>E.evaluate(invalid).drag.classification,'INSUFFICIENT_EVIDENCE');
 test(2,'missing physical time labels stay missing',()=>S.drag({...timer,history:{...timer.history,time:[]}}).classification,'INSUFFICIENT_EVIDENCE');
 test(3,'nonzero known energy source',()=>B.massOrEnergy({unit:'kW',outward:[-2,4],source:3,storage:1,complete:true,limit:.01},'energy').balance,0);
 test(3,'incomplete storage terms withhold energy verdict',()=>B.massOrEnergy({unit:'W',outward:[1,-1],complete:true,limit:.001},'energy').eligible,false);
 test(3,'zero flow has no normalization scale',()=>B.massOrEnergy({unit:'kg/s',outward:[0,0],source:0,storage:0,complete:true,limit:.01},'mass').eligible,false);
 test(3,'negative inlet sign retained',()=>B.massOrEnergy({unit:'g/s',outward:[-1000,950],source:0,storage:0,complete:true,limit:.01},'mass').relative,.05/.975,1e-14);
 const ramp=O.waveform(false,[.5]);const shock=Shock.section(ramp).candidates[0];
 test(3,'normal compression ratios',()=>shock?.normal.consistent);
 test(3,'M1n 2 pressure ratio',()=>shock?.normal.expected.pressure,O.normal.pRatio,1e-9);
 test(3,'M1n 2 density ratio',()=>shock?.normal.expected.density,O.normal.rhoRatio,1e-9);
 test(3,'M2n perfect gas',()=>shock?.normal.expected.normalMach,O.normal.downstream,1e-9);
 test(3,'supersonic downstream, no forced Mach crossing',()=>shock?.obliqueCompatible);
 test(3,'no automatic confirmation of a shock',()=>shock?.confirmed,false);
 const c1=clone(ramp);c1.mach.fill(0);c1.machSource='wall';delete c1.pressure;delete c1.density;
 test(3,'wall no-slip Mach not accepted',()=>Shock.section(c1).candidates.length,0);
 test(3,'pressure-only bracket retained',()=>Shock.section(c1).weak.length,1);
 const t1=clone(ramp);t1.x_m=t1.x.map(x=>3.25+.33*x);t1.le_m=3.25;t1.te_m=3.58;delete t1.x;
 test(3,'local chord after sweep translation and scaling',()=>Shock.section(t1).candidates[0]?.x,shock?.x,1e-9);
 const trace=[O.waveform(true,[.5],100),O.waveform(true,[.425,.575],200),O.waveform(true,[.5],300),O.waveform(true,[],400),O.waveform(true,[.4],500)];
 const tracked=Shock.track(trace,'steady');
 for(const event of ['appeared','disappeared','split-candidate','merge-candidate'])test(4,'branch event '+event,()=>tracked.events.some(x=>x.event===event));
 test(4,'iteration tracking never called physical',()=>tracked.physical,false);
 test(4,'one frame no track',()=>Shock.track([trace[0]],'steady').eligible,false);
 test(4,'mixed mesh identity prevents tracking',()=>Shock.track([trace[0],{...trace[1],identity:'other'}],'steady').eligible,false);
 const partial=clone(raw);partial.gridStudy={required:true,dimension:3,systematic:true,observable:'mass',levels:[{},{},{}]};
 test(3,'no empty grid GCI',()=>E.evaluate(partial).bench.grid.gci,null);
 const plate={...clone(),benchmark:{analytic:{kind:'parallel-plates',halfGap:.5,mu:.002,gradient:-.08,
     samples:[{y:-.5,u:0},{y:-.25,u:3.75},{y:0,u:5},{y:.25,u:3.75},{y:.5,u:0}]}}};
 test(6,'independent plane Poiseuille analytic solution',()=>E.evaluate(plate).bench.deltas.analytic.max,0,1e-12);
 const c=clone();c.source.solver='Other';c.model.id='SST';
 test(5,'model change is conditional',()=>D.compare(raw,c).status,'CONDITIONALLY_COMPARABLE');
 const m=clone();m.mesh.id='new';
 test(5,'different grid cell IDs blocked',()=>D.compare(raw,m,'cell').status,'NOT_COMPARABLE');
 const h=clone();h.geometry.extent='full';delete h.reference.basis;
 test(5,'unresolved half-model references blocked',()=>D.compare(raw,h).status,'NOT_COMPARABLE');
 const both=clone();both.quantities.alpha.value=6;both.quantities.mach.value=.75;
 test(5,'no single-variable attribution for simultaneous changes',()=>D.compare(raw,both).attributionAllowed,false);
 const missing=clone();delete missing.quantities.area;
 test(5,'missing coefficient scale',()=>D.compare(raw,missing).status,'INSUFFICIENT_EVIDENCE');
 test(5,'unknown residual definition',()=>D.compare(raw,raw,'residual').status,'INSUFFICIENT_EVIDENCE');
 test(5,'unit-equivalent area',()=>{const b=clone();b.quantities.area={value:20000,unit:'cm²',from:'conversion'};return D.compare(raw,b).status},'COMPARABLE');
 const csv='iteration,CL,CD,CDp,CDf\n2,.5,.03,.02,.01\n1,.5,.04,.025,.015\n3,.6,.03,.02,.01';
 const ordered=A.csv(csv,'fixture',null,{sort:true});
 test(3,'stable explicit sort retains paired samples',()=>JSON.stringify(ordered.history.cdp),JSON.stringify([.025,.02,.02]));
 test(1,'unsorted retained for diagnosis by default',()=>E.evaluate(A.csv(csv)).issues.some(x=>x.id==='DATA.ORDER'));
 const attack=clone();attack.source.id='</title><script>unsafe()</script><img src=x onerror=attack>';
 test(1,'report HTML escapes foreign input',()=>{const s=R.html(R.pack(attack,E.evaluate(attack)));return !/<script|<img /i.test(s)&&s.includes('&lt;script&gt;')});
 test(3,'display precision does not mutate input',()=>{const s=JSON.stringify(synchronized);R.force(E.evaluate(synchronized));return JSON.stringify(synchronized)===s});
 test(3,'determinism',()=>JSON.stringify(E.evaluate(synchronized))===JSON.stringify(E.evaluate(synchronized)));
 return results;
}
if(require.main===module){const t=run();console.log(t.length,t.filter(x=>!x.pass));if(t.some(x=>!x.pass))process.exitCode=1}
module.exports={run};
