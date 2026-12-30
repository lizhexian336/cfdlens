/* Preregistered constructed scenarios. The verifier never derives a label from an application response. */
'use strict';
const {author,index,expectations}=require('./library.cjs');
const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i)),swing=i=>Math.sin(2*Math.PI*i/10);
const q=(value,unit='1',from='specified fixture')=>({value,unit,from});
function history(n=180){
 return {index:'iteration',iteration:seq(n,i=>1+i),cl:seq(n,()=>.5),cd:seq(n,()=>.03),
  cdp:seq(n,()=>.021),cdf:seq(n,()=>.009),
  equations:[{name:'continuity',kind:'normalized',values:seq(n,i=>.0002+.0001*(1-i/n))}]};
}
function base(id,category){
 return {schema:'CFDLens.EngineeringData/1',source:{solver:'Analytical input',version:null,kind:'synthetic',id},
  geometry:{id:'illustration-'+category.toLowerCase(),extent:'half',frame:'lab'},model:{id:'manufactured',regime:'steady',compressible:true},
  quantities:{},mesh:{id:'illustrative-'+category.toLowerCase(),dimension:3},boundaries:[],trace:['Constructed signal; no solver run.']};
}
function step(d,x,w=.012){return Math.max(0,Math.min(1,.5+(x-d)/(2*w)))}
function shock({kind='normal',pos=.52,high=1.32,reverse=false,motion=0}={}){
 const xs=seq(181,i=>i/180+(i===0||i===180?0:.0008*Math.sin(i)));
 const strength=x=>kind==='multi'?.34*step(.32+motion,x)+.31*step(.7+motion,x):
    kind==='noise'?(Math.abs(x-.5)<.003?.6:0):kind==='flat'?0:
    kind==='broad'?.45*x:kind==='leading'?.54*step(.037,x,.009):.46*step(pos+motion,x);
 const row={station:'A',side:'upper',x:xs,cp:xs.map(x=>-.78+.012*x+strength(x)),machSource:'outer',
   mach:xs.map(x=>kind==='oblique'?1.85-.6*step(pos+motion,x):kind==='multi'?1.6-.42*step(.32+motion,x)-.38*step(.7+motion,x):
     high<1?high-.15*x:high-.55*step(pos+motion,x)),
   pressure:xs.map(x=>71000+strength(x)*24000),density:xs.map(x=>1.03+.22*strength(x))};
 if(reverse!==false)row.cf=xs.map(x=>Math.abs(x-reverse)<.024?-.001:.003);
 return row;
}
function grid(mode='good'){
 const cells=[1000,8000,64000],drag=mode==='bad'?[.08,.03,.05]:[.08,.05,.0425];
 return {required:true,dimension:3,observable:'CD',systematic:true,levels:cells.map((n,i)=>({
  cells:n,id:'g-'+n,geometry:'common',family:'global',global:true,value:drag[i],caseKey:'same',model:'A',converged:true}))};
}
function sample(s,t){
 const n=s.n,fault=t==='fault',low=t==='boundary',trap=t==='counterexample',missing=t==='missing';
 const d=base('lab-'+s.category+'-'+s.n+'-'+t,s.category),v=d.quantities;
 const review=d.review={},add=Object.assign;
 let label=fault?'positive':missing?'abstain':'negative';
 if(missing){
  if(n===8)review.requiredEquations=['p'];
  if(n===44)delete d.review;
  return {d,label,note:'移除判断所需的证据，其他信息不得代替。'};
 }
 if(n<=14||n===19){
  const h=d.history=history(n===6?(fault?99:low?150:180):180);
  const l=h.cd.length;
  const eq=h.equations[0];
  review.windowKind='steady';review.residualLimit=.001;
  if(n===1){
   eq.values=seq(l,i=>low?.001:fault?.00135+.00003*swing(i):trap?.31:.0002);
   if(trap){eq.kind='absolute';label='abstain'}
  }
  if(n===2){
   eq.values=seq(l,i=>Math.exp(-.065*i));
   h.cl=seq(l,i=>fault?.5+i*.00004:trap?.5+.002*swing(i):low?.5+.000019*i:.5);
  }
  if(n===3)eq.values=seq(l,i=>fault?.01*(1+.5*swing(i)):trap?(i===161?.03:.0001):low?.0001*(1+1e-8*swing(i)):.0002/(1+i));
  if(n===4)eq.values=seq(l,i=>fault?1e-5*Math.exp(.23*Math.max(0,i-129)):trap?(i===160?.5:.0002):low?.0002+1e-7*i:.0002);
  if(n===5)eq.values=seq(l,i=>fault?.01+1e-7*swing(i):low?.001:trap?.00005:.02*Math.exp(-.03*i));
  if(n===6&&trap){d.model.regime='unsteady';review.windowKind='time';h.time=h.iteration.map(i=>i*.01);label='inapplicable'}
  if(n===7){
    h.segments=fault||low?[0,90]:[0];if(fault)h.iteration=h.iteration.map(x=>x>90?x-20:x);
    if(trap)[h.iteration[9],h.iteration[10]]=[11,10];
  }
  if(n===8)review.requiredEquations=fault?['continuity','energy']:trap?[]:['continuity'];
  if(n===9){
    review.compareResiduals=!trap;
    h.equations.push({name:'momentum',kind:fault||trap?'linear':'normalized',values:seq(l,()=>.0002)});
    if(trap)label='inapplicable';
  }
  if(n===10){
    d.model.regime=fault||low?'unsteady':trap?'pseudo':'steady';
    review.windowKind=low?'time':'steady';
    if(d.model.regime==='unsteady'){h.time=h.iteration.map(i=>i*.003);h.index='time'}
  }
  if(n>=11&&n<=14){
    const pair=fault?[[.002,.00008],[.00009,.0019],[.0018,-.00179],[.00009,.00004]][n-11]:
      low?[0,0]:trap?[[0,.0018],[.001,.001],[.001,.001],[.0016,-.0016]][n-11]:[.000003,.000002];
    h.cdp=seq(l,i=>(n===11&&trap?.12:.021)+pair[0]*swing(i));
    h.cdf=seq(l,i=>(n===14&&trap?-.003:.009)+pair[1]*swing(i));
    h.cd=h.cdf.map((x,i)=>x+h.cdp[i]+(n===14&&fault&&i===153?.003:0));
  }
  if(n===19){
    if(trap)h.cl=h.cl.map(x=>-x);
    if(low)h.cl.fill(0);
    h.ld=h.cl.map((x,i)=>x/h.cd[i]+(fault?.6:0));
  }
 }
 if([15,16,17,18,20].includes(n)){
  const ang=trap?32:low?0:3,r=ang*Math.PI/180;
  d.axes={flow:[Math.cos(r),0,Math.sin(r)],drag:[Math.cos(r),0,Math.sin(r)],lift:[-Math.sin(r),0,Math.cos(r)],span:[0,1,0],convention:'flow_xz'};
  if(n===15&&fault)d.axes.drag=[1,0,0];
  v.alpha=q(n===20&&fault?ang+4:trap?r:ang,trap?'rad':'deg');
  add(v,{area:q(.5,'m²'),speed:q(50,'m/s'),rho:q(1.25,'kg/m³')});
  d.reference={basis:fault&&n===17||trap&&n===17?'full':'half',loadMultiplier:trap&&n===17?2:1,
    components:{cdp:{area:trap?q(5000,'cm²'):q(n===16&&fault?1:.5,'m²'),
               speed:q(n===18&&fault?40:50,'m/s'),rho:q(1.25,'kg/m³')}}};
 }
 if(n===21||n===25){
   const region={name:'body',min:0,max:1.2,mode:'solved',values:[.3,.55,1.0]};
   d.mesh.walls=[region];d.mesh.commonControl=!trap;
   if(n===21){
     region.values[1]=fault?2.9:low?1.2:trap?3:.8;
     if(trap){region.mode='design';label='abstain'}
   }
   if(n===25)d.mesh.walls.push({name:'duct',min:fault||trap?30:low?1.2:0,max:60,mode:'solved',values:[45]});
 }
 if(n===22)d.mesh.firstLayer={center:q(2,'μm'),full:q(fault?2:trap?5:4,'μm'),ratio:trap?.4:.5,definition:'full'};
 if(n===23||n===24){
   d.mesh.prism={mode:n===24&&trap?'tanh':'geometric',rate:n===24&&fault?1.45:low||trap?1.25:1.16,maxRate:1.25,
      height:q(n===23&&fault?.4:low?1:1.2,'mm'),delta:q(1000,'μm'),minCoverage:1,applicable:!(n===23&&trap)};
   if(trap)label='inapplicable';
 }
 if(n===26)d.mesh.quality={tested:true,failedChecks:fault?2:0,warningCount:0,source:trap?'failed-last-week.log':'checkMesh'};
 if(n===27||n===28){
   d.gridStudy=grid(n===27&&fault?'bad':'good');
   if(n===27&&trap){d.gridStudy.levels[2].global=false;label='abstain'}
   if(n===28&&fault)d.gridStudy.levels.pop();
   if(n===28&&trap){d.gridStudy.required=false;label='inapplicable'}
 }
 if(n>=29&&n<=36){
   let options={kind:fault?({29:'normal',30:'multi',31:'broad',32:'oblique',33:'noise',34:'normal',35:'normal',36:'leading'})[n]:'flat'};
   if(fault&&n===31)options.high=.65;
   if(trap)options=({29:{kind:'broad',high:.68},30:{kind:'normal'},31:{kind:'normal'},32:{kind:'normal'},33:{kind:'normal'},
      34:{kind:'normal'},35:{kind:'normal',reverse:.89},36:{kind:'normal'}})[n];
   if(n===35&&fault)options.reverse=.54;
   const signal=shock(options);
   if(low&&n===29){signal.machSource='wall';signal.mach.fill(0)}
   if(n===35&&!signal.cf)signal.cf=signal.x.map(()=>.002);
   d.signals=[signal];
   if(n===34){
     d.snapshots=(trap?[100]:[100,200,300]).map((step,i)=>({step,identity:'a',signals:[shock({motion:fault?.047*i:0})]}));
     if(trap)label='abstain';
   }
 }
 if(n===37)v.temperature=q(fault?-1:low?.0001:trap?-35:295,trap?'℃':'K');
 if(n===38){
   v.pressure=q(fault?0:low?.01:101300,'Pa');v.rho=q(1.2,'kg/m³');
   if(trap){v.gauge=q(-25,'Pa');v.datum=q(101325,'Pa')}
 }
 if(n===39){
    d.thermal={maximum:q(fault?870:low?355:300,'K'),limit:q(355,'K'),basis:trap?'unreviewed':'declared'};
    if(trap){d.thermal.maximum=q(560,'K');label='abstain'}
 }
 if(n===40||n===41){
   const m=n===40,name=m?'mass':'energy';
   d.balance={[name]:{unit:m?'kg/s':'W',outward:[-100,97],storage:3,source:0,limit:.001,complete:true}};
   const a=d.balance[name];
   if(fault)a.storage=0;
   if(low){a.outward=[-100,100];a.storage=.1}
   if(trap){a.source=4;a.storage=7;if(!m){delete a.source;label='abstain'}}
 }
 if(n===42){
   d.model.caloricallyPerfect=true;d.thermal={sameStation:!trap};
   add(v,{temperature:q(300,'K'),mach:q(1),gamma:q(1.4),totalTemperature:q(fault||trap?300:360,'K')});
   if(trap)label='inapplicable';
 }
 if(n===43){
   add(v,{gauge:q(-25,'Pa'),datum:q(101.325,'kPa'),pressure:q(fault?101325:101300,'Pa')});
   d.reference={pressureDatum:trap?'total':'static'};
   if(trap)label='inapplicable';
 }
 if(n===44){review.requiredFields=['quantities.alpha'];if(!fault)v.alpha=q(trap?0:2,'deg')}
 if(n===45)v.length=q(2000,fault?'kg':trap?'mm':'m');
 if(n>=46&&n<=48){
   d.history=history(6);d.history.segments=[0];
   if(n===46&&fault)d.history.iteration=[1,3,2,4,5,6];
   if(n===46&&trap){d.history.iteration=[1,2,3,1,2,3];d.history.segments=[0,3]}
   if(n===47&&fault)d.history.iteration=[1,2,3,3,4,5];
   if(n===47&&trap){d.history.iteration=[1,2,3,3,4,5];d.history.segments=[0,3]}
   if(n===48)d.history.cd[4]=fault?'NaN':low?1e-14:trap?-1e-8:.03;
 }
 if(n===49||n===50){
    d.comparison={purpose:n===50&&!trap?'cell':'functional',other:{geometry:{...d.geometry},mesh:{...d.mesh}}};
    if(n===49&&fault)d.comparison.other.geometry.id='different-part';
    if(n===50&&(fault||trap))d.comparison.other.mesh.id='different-grid';
    if(n===50&&trap)label='inapplicable';
 }
 if(n===51)d.integrity={fieldStep:100,monitorStep:fault?102:100};
 if(n===52){d.integrity={complete:true,expectedDigest:'2'.repeat(64),computedDigest:(fault?'3':'2').repeat(64)};
  if(trap){delete d.integrity.computedDigest;label='abstain'}}
 return {d,label,note:fault?s.fact:trap?s.against:low?'阈值等号或低幅静态边界条件。':'使用具有一致定义和足够目标证据的参考输入。'};
}
function run(){
 const items=[];
 for(const s of expectations){
  for(const role of ['fault','control','boundary','missing','counterexample']){
   const {d,label,note}=sample(s,role);
   items.push(author(s.n,'E-'+role.toUpperCase(),d,{label,role,note,group:'dev-'+s.category+'-constructed'}));
  }
 }
 console.log('Frozen development fixtures',items.length,'labels fixed without executing diagnosis.');
}
if(require.main===module)run();
module.exports={base,history,q,shock,grid,sample};
