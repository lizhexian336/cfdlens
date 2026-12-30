'use strict';
/* A separate family of load/time trajectories, dimensions and mesh scales.
 * The sign of the label follows the stated construction and not the code
 * under test. Edition and membership are locked by the holdout manifest.
 */
const {author,writeOnce}=require('./library.cjs');
const size=257;
const line=f=>Array.from({length:size},(_,i)=>f(i));
const q=(value,unit)=>({value,unit,from:'Reserved analytical specification H1'});
const ids=[1,2,3,4,5,6,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52];
const cohort=[];
function input(n,hit){
 const group=n<11?'duct-cycle':n<21?'race-body':n<29?'cascade':n<37?'swept-span':n<44?'compressor':'replay';
 const h={index:'iteration',iteration:line(i=>451+i),cl:line(i=>.18+.00001*Math.cos(.2*i)),cd:line(i=>.064),
    equations:[{name:'r1',kind:'normalized',values:line(i=>6e-5*(1+.05*Math.cos(i)))}]};
 const x={schema:'CFDLens.EngineeringData/1',source:{id:'H1-'+group+'-'+n+'-'+Number(hit),kind:'synthetic',solver:'Manufactured profiles H1',version:null},
   geometry:{id:'H1-'+group,extent:'full',frame:'lab'},model:{id:'H1-model',regime:'steady',compressible:true},quantities:{},
   mesh:{id:'H1-'+group+'-coarse',dimension:3},review:{},boundaries:[],trace:['Analytical reserved group H1']};
 const z=x.quantities,review=x.review;
 if(n<=14||n===19){x.history=h;review.residualLimit=1e-3;review.windowKind='steady'}
 if(n===1&&hit)h.equations[0].values=line(i=>i===233?.0022:2.1e-4);
 if(n===2){h.equations[0].values=line(i=>.17*Math.exp(-i/21));if(hit)h.cl=line(i=>.18-.000061*i)}
 if(n===3)h.equations[0].values=line(i=>hit?.005+.002*Math.cos(i*2*Math.PI/8):.03*Math.exp(-i/45));
 if(n===4&&hit)h.equations[0].values=line(i=>.000002*1.21**Math.max(0,i-180));
 if(n===5&&hit)h.equations[0].values=line(()=>.0021);
 if(n===6&&hit){for(const k of ['iteration','cl','cd'])h[k]=h[k].slice(0,115);h.equations[0].values=h.equations[0].values.slice(0,115)}
 if(n===8)review.requiredEquations=hit?['r1','r2']:['r1'];
 if(n===9){review.compareResiduals=true;h.equations.push({name:'r2',kind:hit?'absolute':'normalized',values:line(()=>2e-4)})}
 if(n===10)review.windowKind=hit?'time':'steady';
 if(n>=11&&n<=14){
   const f=i=>Math.sin(.473*i+.1)+.12*Math.cos(.9*i);
   h.cdp=line(i=>.045+(hit&&[11,13].includes(n)?.00131:.000001)*f(i));
   h.cdf=line(i=>.019+(hit&&n===12?.00136:hit&&n===13?-.0012:.000001)*f(i));
   h.cd=line(i=>h.cdp[i]+h.cdf[i]+(n===14&&hit&&i===252?-.0008:0));
 }
 if(n===15||n===20){
   x.axes={convention:'flow_xz',flow:[1,0,0],drag:[1,0,0],lift:n===15&&hit?[.02,0,.99979998]:[0,0,1],span:[0,1,0]};
   z.alpha=q(n===20&&hit?-1.45:0,'deg');
 }
 if(n===16||n===18){
    z.area=q(1.4,'m²');z.rho=q(.81,'kg/m³');z.speed=q(43,'m/s');
    x.reference={components:{cdf:{area:q(n===16&&hit?12800:14000,'cm²'),speed:q(43,'m/s'),rho:q(n===18&&hit?.83:.81,'kg/m³')}}};
 }
 if(n===17)x.reference={basis:hit?'half':'full',loadMultiplier:1};
 if(n===19)h.ld=line(i=>h.cl[i]/h.cd[i]*(hit?.96:1));
 if(n===21)x.mesh.walls=[{name:'rotor',mode:'solved',min:20,max:80,values:[34.01,hit?7:36,43]}];
 if(n===22)x.mesh.firstLayer={center:q(.011,'mm'),ratio:.42,full:q(hit?.011:.011/.42,'mm'),definition:'full'};
 if(n===23)x.mesh.prism={height:q(1,'cm'),delta:q(hit?21:8,'mm'),minCoverage:.97,applicable:true};
 if(n===24)x.mesh.prism={mode:'geometric',rate:hit?1.22:1.09,maxRate:1.16};
 if(n===25)x.mesh={...x.mesh,commonControl:true,walls:[{min:4,max:6},{min:hit?8:5,max:10}]};
 if(n===26)x.mesh.quality={tested:true,failedChecks:0,warningCount:hit?2:0};
 if(n===27||n===28){
    const values=hit&&n===27?[5,4,4.4]:[5,4,3.75];
    x.gridStudy={required:true,dimension:2,systematic:true,observable:'loss',levels:values.map((v,i)=>({id:'r'+i,geometry:'D',family:'structured',model:'X',caseKey:'K',converged:true,global:true,cells:6400*4**i,value:v}))};
    if(hit&&n===28)x.gridStudy.levels[1].converged=false;
 }
 function profile(offset=0){
    const xx=Array.from({length:165},(_,i)=>(i/164)**1.3);
    const jump=(x,location)=>.5*(1+Math.tanh((x-location)*210));
    return {station:'H',side:'lower',x:xx,machSource:'outer',cp:xx.map((a,j)=>-.94+(hit?
         n===30?.36*jump(a,.38)+.44*jump(a,.62):n===31?.62*a:n===33?(j===122?.7:0):
         .49*jump(a,n===36?.04:.63+offset):.01*a)),
         mach:xx.map(a=>n===31?.56:n===32?2.1-.36*jump(a,.63):1.44-.65*jump(a,.63+offset)),
         cf:xx.map(a=>hit&&n===35&&Math.abs(a-.64)<.024?-.004:.001)};
 }
 if(n>=29&&n<=36)x.signals=[profile()];
 if(n===34)x.snapshots=[10,21,44].map((step,j)=>({step,identity:'h1-grid',signals:[profile(-j*.066)]}));
 if(n===37)z.temperature=q(hit?-275:-20,'℃');
 if(n===38){z.pressure=q(114,'kPa');z.rho=q(hit?-.2:1.21,'kg/m³')}
 if(n===39)x.thermal={maximum:q(hit?740:300,'℃'),limit:q(810,'K'),basis:'declared'};
 if(n===40||n===41)x.balance={[n===40?'mass':'energy']:{unit:n===40?'kg/s':'W',complete:true,limit:.004,
    outward:[-21,-9,15,14],storage:hit?2:4,source:3}};
 if(n===42){
   x.thermal={sameStation:true};x.model.caloricallyPerfect=true;
   Object.assign(z,{temperature:q(250,'K'),totalTemperature:q(hit?250:262.5,'K'),mach:q(.5,'1'),gamma:q(1.4,'1')});
 }
 if(n===43){x.reference={pressureDatum:'static'};Object.assign(z,{gauge:q(4200,'Pa'),datum:q(.1,'MPa'),pressure:q(hit?4.2:104.2,'kPa')})}
 if(n===44){review.requiredFields=['quantities.speed'];if(!hit)z.speed=q(0,'m/s')}
 if(n===45)z.pressure=q(24,hit?'K':'MPa');
 if(n>=46&&n<=48){
    x.history=h;h.segments=[0];
    if(n===46&&hit)[h.iteration[12],h.iteration[13]]=[h.iteration[13],h.iteration[12]];
    if(n===47&&hit)h.iteration[26]=h.iteration[25];
    if(n===48&&hit)h.cd[32]='Infinity';
 }
 if(n===49||n===50)x.comparison={purpose:n===49?'functional':'cell',
     other:{geometry:{...x.geometry,id:n===49&&hit?'B':x.geometry.id},mesh:{id:n===50&&hit?'unrelated':x.mesh.id}}};
 if(n===51)x.integrity={fieldStep:112,monitorStep:hit?101:112};
 if(n===52)x.integrity={complete:!hit,expectedDigest:'e'.repeat(64),computedDigest:'e'.repeat(64)};
 return {x,group};
}
for(const n of ids)for(const hit of [true,false]){
 const {x,group}=input(n,hit);
 cohort.push(author(n,hit?'E-H1A':'E-H1B',x,{role:hit?'fault':'control',label:hit?'positive':'negative',
  family:'reserve-'+group,group:'holdout-'+group,partition:'holdout',source:'verification/fixtures/reserved.cjs · H1',
  note:hit?'独立解析输入中有预先指定的特征。':'独立对照输入中无指定特征。'}));
}
writeOnce('manifests/holdout-v1.json',{version:'H1',policy:'Unseen evaluation cohort. Do not use to select thresholds.',cohort});
console.log('H1 frozen',cohort.length);
