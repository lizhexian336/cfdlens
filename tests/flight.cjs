/* Independent small analytical and refusal tests. No synthetic input is
 * advertised in the interface or counted as a physical case. */
'use strict';
const assert=require('node:assert/strict'),D=require('../duct-core'),A=require('../aero-core'),P=require('../polar-core'),
 F=require('../field-geometry'),R=require('../report-files'),V=require('../flight-data');
let passed=0;
function ok(cond,label){assert.ok(cond,label);passed++}
function near(a,b,tol=1e-10){ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' != '+b)}
function reject(fn){assert.throws(fn);passed++}
function section(x=0){
 const g={wall:false,source:'a'.repeat(64),regionId:1,normal:[1,0,0],u:[0,1,0],w:[0,0,1],origin:[x,0,0],pos:x,hash:'slice'+x,step:100,
    axis:'x',label:'x='+x,v:[[0,0],[1,0],[1,1],[0,1],[3,0],[4,0],[4,1],[3,1]],ids:[1,2,3],p:[[0,1,2],[0,2,3],[4,5,6,7]],pieceAreas:[.5,.5,1],
    f:{u:[4,-2,9],v:[0,0,0],w:[0,0,0],density:[3,1,1],speed:[4,2,9],pt:[101000,201000,140000],tt:[299,355,400],
      p_abs:[100000,200000,130000],mach:[.01,.02,.03],dynamic:[24,2,40.5]}};
 return g;
}
const g=section(),b=section(.5),parts=D.connected(g,null),i=parts.findIndex(x=>x.count===2);
ok(parts.length===2&&i>=0&&!parts[i].sealed,'shared edges, no inferred seal');
let a=D.station(g,null,{component:i,sign:1,correctP:101000,correctT:299,rpm:17,ambient:100000});
near(a.flux.area,1);near(a.flux.net,5);near(a.flux.positive,6);near(a.flux.negative,1);
near(a.flux.reverseAreaFraction,.5);near(a.flux.stats.p_abs.area,150000);near(a.pt,101000);near(a.tt,299);
near(a.flux.stats.pt.reverse,201000);near(a.momentum[0],26);near(a.pressure[0],50000);near(a.corrected,6);near(a.rpm,17);
near(a.q,13);ok(a.zones.distortion===null,'no distortion from empty sectors');
const rev=D.station(g,null,{component:i,sign:-1});near(rev.flux.net,-5);near(rev.pt,201000);
near(D.station(g,null,{component:i,sign:1,rect:[.2,.6,.25,.75]}).flux.area,.2);
reject(()=>D.station(g,null,{component:i,rect:[1,0,2,1]}));
reject(()=>D.station(g,null,{component:i,rect:[7,9,0,1]}));
reject(()=>D.station(g,null,{component:i,sign:0}));
const empty=section();delete empty.f.density;reject(()=>D.station(empty,null,{component:i}));
const y=D.station(b,null,{component:i,sign:1,ambient:100000});
ok(!D.compare(a,y).verified&&D.compare(a,y).ratio===null,'unverified opening');
reject(()=>D.compare(a,a));reject(()=>D.compare(a,{...y,source:'b'}));
reject(()=>D.compare(a,{...y,step:101}));reject(()=>D.compare(a,{...y,normal:[-1,0,0]}));
const sa={...a,closed:true,scope:'duct'},sb={...y,closed:true,scope:'duct'};
const pair=D.compare(sa,sb);near(pair.ratio,1);near(pair.imbalance,0);
ok(pair.compressor===null&&pair.turbine===null&&pair.thrust===null,'through-flow excluded');
const machine={component:'compressor',verified:true,inlet:sa.hash,outlet:sb.hash,source:sa.source,step:100,constantCp:true,powered:true,adiabatic:true};
near(D.compare(sa,{...sb,pt:sa.pt*1.5,tt:sa.tt*1.2},{machine,gamma:1.4}).compressor,(Math.pow(1.5,2/7)-1)/.2);
near(D.compare(sa,{...sb,pt:sa.pt*.7,tt:sa.tt*.93},{machine:{...machine,component:'turbine'},gamma:1.4}).turbine,.07/(1-Math.pow(.7,2/7)));
ok(D.compare(sa,sb,{machine:{...machine,flowThrough:true}}).thrust===null,'through-flow denial');
const base={config:'WB',type:'CFD',turbulence:['SA'],models:['IdealGas','SA'],cl:.44,cd:.031,mach:.75,angle:0,extent:'half_candidate',
  pressure:0,absolute:130000,reference:130000,area:.07,chord:.14,speed:260,rho:1.5,mesh:'m0',layout:'L',re:3e6,
  pivot:[0,0,0],loads:'pass',residuals:'pass',orientation:true,eligible:true};
const alt={...base,cl:.56,angle:1.2,cd:.04};
const pred=P.secant(base,alt,.5);near(pred.prediction,.6);ok(pred.bracket,'secant bracket');
reject(()=>P.secant(base,{...alt,mach:.74},.5));reject(()=>P.secant(base,{...alt,cl:base.cl},.5));
reject(()=>P.secant(base,{...alt,turbulence:['SST']},.5));reject(()=>P.secant(base,{...alt,mesh:'m1',layout:'R'},.5));
ok(P.comparison(base,alt,'alpha').status==='NOT_COMPARABLE','equal angle gate');
ok(P.comparison(base,alt,'lift').status==='NOT_COMPARABLE','equal lift gate');
near(P.comparison(base,{...base,config:'WBNP',cd:.032}).rawInstallationCounts,10);
ok(P.comparison(base,{...base,area:null}).status==='INSUFFICIENT_EVIDENCE','reference absent');
ok(P.comparison(base,{...base,angleConflict:true}).status==='NOT_COMPARABLE','cached angle conflict');
near(A.measures([{e:.1},{e:-.03},{e:null}]).bias,.035);
ok(A.interpolate([{xc:.1,cp:.2},{xc:.6,cp:.3}],.3)===null,'unsupported Cp gap');
near(A.tunnel('section side x_c -Cp Y_CFD_m\n01 upper 0.2 0.3 -0.5').rows[0].cp,-.3);
reject(()=>A.tunnel('x,y,Cp\n0.3,1,2'));
for(const shape of ['point','line','circle','disk','rect','plane']){
 const t=F.seeds(shape,[0,1,1],[1,0,0],17,.25);
 ok(t.length===(shape==='point'?1:17)&&t.every(x=>x.every(Number.isFinite)),shape);
 if(shape==='circle')for(const q of t)near(Math.hypot(q[1]-1,q[2]-1),.25);
}
reject(()=>F.seeds('disk',[0,0,0],[0,0,0],3,1));reject(()=>F.seeds('line',[1,2,3],[1,2,3],1,4));
const field={p:[[0],[1]],ids:[7,9],metadata:{},f:{u:[1,1],v:[0,0],w:[0,0],p_x:[100,100],p_y:[0,0],p_z:[0,0],rho_x:[1,-1],rho_y:[0,0],rho_z:[0,0],mach:[1.2,1.2],divergence:[-1,-1]}};
near(V.compression(field,90,.75).points,1);near(V.compression(field,101,.7).points,0);
const injection='<script>abc()</script>';
ok(!R.html({title:injection,sections:[],lang:'zh'}).includes(injection),'HTML text escaped');
console.log('PASS',passed,'analytical flow, masks, sign, registration, polars, tunnel gaps, seeds and report tests');
