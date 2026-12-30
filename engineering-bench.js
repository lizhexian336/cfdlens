/* Evidence-limited numerical and physical checks. No limit is evidence of physical accuracy. */
'use strict';
(function(root){
 const D=typeof module!=='undefined'&&module.exports?require('./engineering-data.js'):root.CFDEngineeringData;
 const {finite,object,near}=D;
 const positive=v=>finite(v)&&v>0;
 const mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
 function massOrEnergy(input,kind){
   const result={kind,eligible:false,balance:null,relative:null,unit:kind==='mass'?'kg/s':'W'};
   const p=input;
   if(!p||!Array.isArray(p.outward)||p.outward.length<2||!p.outward.every(finite))return {...result,reason:'Insufficient boundary terms'};
   const conversion=D.quantity(kind==='mass'?'massFlow':'power',{unit:p.unit,from:'balance header',value:1});
   if(!positive(conversion.si))return {...result,reason:'Unit mismatch'};
   const factor=conversion.si;
   const forward=p.outward.reduce((s,x)=>s+Math.max(0,x),0)*factor;
   const inward=p.outward.reduce((s,x)=>s+Math.max(0,-x),0)*factor;
   const gross=.5*(forward+inward);
   Object.assign(result,{outflow:forward,inflow:inward,gross,net:forward-inward});
   if(p.complete!==true||!finite(p.source)||!finite(p.storage))return {...result,reason:'Storage, sources or control-volume coverage not established.'};
   if(!positive(gross)||!finite(p.limit)||p.limit<0)return {...result,reason:'Missing positive flow scale or explicit limit.'};
   const residual=(forward-inward)+factor*(p.storage-p.source);
   const relative=Math.abs(residual)/gross;
   return {...result,eligible:true,balance:residual,relative,limit:p.limit,source:factor*p.source,storage:factor*p.storage,
      exceeded:relative>p.limit+1e-14};
 }
 function meshStudy(s){
   const out={available:false,eligible:false,gci:null,independenceEstablished:false,trend:null,levels:s?.levels?.length??0};
   if(!s||!Array.isArray(s.levels)||s.levels.length<3)return {...out,reason:'three comparable levels required'};
   if(s.levels.length>16||![1,2,3].includes(s.dimension)||s.systematic!==true||!s.observable)return {...out,reason:'dimension, observable or refinement evidence absent'};
   const all=s.levels;
   if(!all.every(row=>object(row)&&validIdentifier(row.id)&&finite(row.value)&&row.global===true))return {...out,reason:'incomplete level or local refinement'};
   if(new Set(all.map(t=>t.id)).size!==all.length)return {...out,reason:'duplicate level'};
   for(const k of ['family','geometry','model','caseKey']){
      if(!all.every(t=>validIdentifier(t[k])&&t[k]===all[0][k]))return {...out,reason:'unmatched '+k};
   }
   const byH=all.every(x=>positive(x.h)),byN=all.every(x=>Number.isSafeInteger(x.cells)&&x.cells>0);
   if(!byH&&!byN)return {...out,reason:'no single basis for grid spacing'};
   const levels=all.map(t=>({...t,scale:byH?t.h:t.cells**(-1/s.dimension)})).sort((a,b)=>b.scale-a.scale);
   const ratios=levels.slice(1).map((t,i)=>levels[i].scale/t.scale);
   if(!ratios.every(r=>r>=1.1-1e-12)||byN&&levels.some((t,i)=>i&&t.cells<=levels[i-1].cells))
      return {...out,reason:'insufficient or conflicting refinement ratio',ratios};
   const [c,m,f]=levels.slice(-3),r21=m.scale/f.scale,r32=c.scale/m.scale;
   const e32=c.value-m.value,e21=m.value-f.value;
   const stable=all.every(t=>t.converged===true);
   const sign=e32*e21;
   const errorRatio=e21===0?null:e32/e21;
   const limit=Math.max(1,Math.abs(c.value),Math.abs(m.value),Math.abs(f.value))*1e-13;
   const trend=Math.min(Math.abs(e32),Math.abs(e21))<=limit?'flat_or_roundoff':
      sign<0?'oscillatory':Math.abs(e21)>=Math.abs(e32)&&near(r21,r32,.05)?'growing':'monotone';
   Object.assign(out,{available:true,ratios,trend,iterationAccepted:stable,observable:s.observable,spacingBasis:byH?'supplied-h':'cells^(-1/d)',
        selected:[f,m,c].map(t=>({id:t.id,h:t.scale,value:t.value})),e32,e21,ratio:errorRatio});
   if(!stable)return {...out,reason:'iteration uncertainty or convergence not bounded on all levels'};
   if(trend!=='monotone'||!finite(errorRatio)||Math.abs(f.value)<=limit||Math.abs(m.value)<=limit)
      return {...out,reason:'non-asymptotic trend or unsuitable denominator'};
   const quotient=p=>Math.exp(p*Math.log(r21))*Math.expm1(p*Math.log(r32))/Math.expm1(p*Math.log(r21));
   let lo=1e-5,hi=16;
   if(!(quotient(lo)<errorRatio&&errorRatio<quotient(hi)))return {...out,reason:'no positive order in bounded search'};
   for(let i=0;i<90;i++){
     const half=(lo+hi)*.5;
     if(quotient(half)>errorRatio)hi=half;else lo=half;
   }
   const order=(lo+hi)*.5,d21=Math.expm1(order*Math.log(r21)),d32=Math.expm1(order*Math.log(r32));
   const fine=1.25*Math.abs(e21/f.value)/d21,coarse=1.25*Math.abs(e32/m.value)/d32;
   const exact=f.value-e21/d21,asymptotic=coarse/(fine*(d21+1));
   if(![fine,coarse,exact,asymptotic].every(finite))return {...out,reason:'ill-conditioned extrapolation'};
   if(Math.abs(asymptotic-1)>.1)return {...out,order,asymptotic,reason:'asymptotic check outside 0.9–1.1'};
   return {...out,eligible:true,gci:{order,estimate:exact,fine,finePercent:100*fine,coarse,asymptotic,safety:1.25,r21,r32},
      reason:'nominal three-level estimate only'};
 }
 function validIdentifier(t){return typeof t==='string'&&t.trim().length>0}
 function errorStats(rows){
    const kept=rows.filter(t=>finite(t.error));
    const max=kept.length?kept.reduce((a,b)=>Math.abs(b.error)>Math.abs(a.error)?b:a):null;
    const out={total:rows.length,valid:kept.length,missing:rows.length-kept.length,bias:null,mae:null,rmse:null,max:null,worst:null};
    if(max)Object.assign(out,{bias:mean(kept.map(x=>x.error)),mae:mean(kept.map(x=>Math.abs(x.error))),
       rmse:Math.sqrt(mean(kept.map(x=>x.error**2))),max:Math.abs(max.error),worst:max});
    return out;
 }
 function compareTaps(rows){
    if(!Array.isArray(rows)||!rows.length||rows.length>40000)return null;
    const groups=new Map(),seen=new Set();
    const points=rows.map(t=>{
       const key=JSON.stringify([t.station,t.tap,t.side]);
       const duplicate=seen.has(key);seen.add(key);
       if(duplicate||!validIdentifier(t.station)||t.tap==null||!validIdentifier(t.side)||!finite(t.x))throw Error('Unresolvable tap identity');
       const group=t.station+' · '+t.side;
       if(!groups.has(group))groups.set(group,[]);
       const valid=finite(t.observed)&&finite(t.cfd);
       const p={station:t.station,side:t.side,tap:String(t.tap),x:t.x,observed:finite(t.observed)?t.observed:null,
         cfd:finite(t.cfd)?t.cfd:null,error:valid?t.cfd-t.observed:null};
       groups.get(group).push(p);return p;
    });
    return {...errorStats(points),groups:[...groups.entries()].map(([name,p])=>({name,...errorStats(p)})),points};
 }
 function benchmark(d){
   const a=d.benchmark||{},delta={};
   for(const [name,control]of [['cl','referenceCL'],['cd','referenceCD'],['shockX','shockReference']]){
     const v=a[name],r=a[control];
     if(finite(v)&&finite(r)){
       const e=v-r;delta[name]={value:v,reference:r,signed:e,absolute:Math.abs(e),relative:Math.abs(r)>1e-15?e/r:null};
       if(name==='cd')delta[name].counts=10000*e;
     }
   }
   if(a.analytic?.kind==='parallel-plates'&&Array.isArray(a.analytic.samples)&&a.analytic.samples.length<=50000){
      const {halfGap:h,mu,gradient,samples}=a.analytic;
      if(positive(h)&&positive(mu)&&finite(gradient)&&samples.every(t=>finite(t.y)&&Math.abs(t.y)<=h&&finite(t.u))){
         const rows=samples.map(t=>({y:t.y,error:t.u+gradient*(h*h-t.y*t.y)/(2*mu)}));
         delta.analytic=errorStats(rows);
      }
   }
   let taps=null,error=null;
   try{taps=compareTaps(d.taps)}catch(e){error=e.message}
   return {grid:meshStudy(d.gridStudy),mass:massOrEnergy(d.balance?.mass,'mass'),energy:massOrEnergy(d.balance?.energy,'energy'),
      taps,tapError:error,deltas:delta,descriptiveOnly:true,physicalApproval:false};
 }
 const api={meshStudy,massOrEnergy,compareTaps,errorStats,benchmark};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDBenchmarks=api;
})(globalThis);
