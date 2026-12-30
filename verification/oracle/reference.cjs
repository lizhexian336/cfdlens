'use strict';
/* This module consumes the input bytes and the candidate report. It never
 * imports, invokes or samples a production implementation for ground truth. */
const finite=Number.isFinite;
const count=v=>Array.isArray(v)?v.length:0;
function audit(c,input,response){
 const tests=[];
 const check=(title,pass,observed,reference,level=2)=>tests.push({level,title,pass:Boolean(pass),observed,reference});
 function numeric(name,x,y,abs=1e-11,rel=2e-9,level=2){
   check(name,finite(x)&&finite(y)&&Math.abs(x-y)<=abs+rel*Math.abs(y),x,y,level);
 }
 const target=response.checks.find(x=>x.id===c.target);
 const yes=target&&['WARNING','FAIL'].includes(target.status);
 const decision=!target?'absent':target.status==='PASS'?'negative':yes?'positive':target.status==='NOT_APPLICABLE'?'inapplicable':'abstain';
 const emitted=new Set(response.issues.map(t=>t.id));
 check('unique decisions',!!target&&response.checks.length===new Set(response.checks.map(t=>t.id)).size,
        response.checks.length,'one decision per rule',4);
 if(c.label!=='unlabelled')check('predeclared outcome',c.label===decision,decision,c.label,4);
 for(const id of c.expected_findings)check('expected '+id,emitted.has(id),emitted.has(id),true,4);
 for(const id of c.forbidden_findings)check('forbidden '+id,!emitted.has(id),emitted.has(id),false,4);
 check('no invented cause',response.issues.every(r=>!r.confirmedCause)&&!response.physicalValidation&&!response.designApproval,
    response.issues.filter(r=>r.confirmedCause).length,0,3);
 if(yes)check('actionable evidence',response.issues.filter(r=>r.id===c.target).every(r=>r.observation?.kind==='OBSERVATION'&&r.criterion&&r.basis&&r.impact&&
        r.recommendation?.kind==='RECOMMENDATION'&&r.recommendation.text&&r.limitation&&r.hypotheses.every(x=>x.kind==='HYPOTHESIS')),c.target,'observable, basis, limitation and action',4);
 const h=input.history;
 if(h){
   const time=h[h.index==='time'?'time':'iteration'];
   const increasing=Array.isArray(time)&&time.every((t,i)=>!i||t>time[i-1]);
   const ready=increasing&&time.length>=50&&!h.segments?.some(v=>v>time.length-50)&&
     ['cd','cdp','cdf'].every(k=>count(h[k])===time.length&&h[k].every(finite));
   if(ready&&h.index==='iteration'&&(!h.segments||h.segments.length<=1)){
     const p=h.cdp.slice(-50),f=h.cdf.slice(-50),total=h.cd.slice(-50);
     const sum=arr=>arr.reduce((x,y)=>x+y,0);
     const current=response.drag;
     for(const [key,v]of Object.entries({cd:total,cdp:p,cdf:f})){
       const a=current.statistics[key],s=v.slice().sort((x,y)=>x-y);
       const mean=sum(v)/50;
       const refSigma=Math.hypot(...v.map(t=>t-mean))/Math.sqrt(50);
       numeric(key+' mean',a?.mean,mean);
       numeric(key+' range',a?.range,s[49]-s[0]);
       numeric(key+' population sigma',a?.sigma,refSigma);
       numeric(key+' signed change',a?.drift,(sum(v.slice(25))-sum(v.slice(0,25)))/25);
     }
     const leftovers=total.map((v,i)=>Math.abs(v-(p[i]+f[i])));
     numeric('max closure',Math.abs(current.worst?.residual),Math.max(...leftovers));
     check('closure bound',current.closed===leftovers.every((err,i)=>err<=1e-7+1e-5*Math.max(Math.abs(p[i]),Math.abs(f[i]),Math.abs(total[i]))),
       current.closed,'signed sum independently evaluated',3);
     if(current.closed&&current.sync?.p.contribution!=null)
       numeric('covariance shares sum',current.sync.p.contribution+current.sync.f.contribution,1,1e-5,1e-6,3);
   }
   if(h.equations?.length){
     for(const v of h.equations){
       if(!v.raw||!v.factor||v.kind!=='automatic')continue;
       const a=v.raw.slice(-50).map(q=>Math.abs(q/v.factor));
       check('raw values recover '+v.name,v.raw.length===v.values.length&&v.raw.every((x,i)=>Math.abs(x-v.values[i]*v.factor)<=Math.max(1e-15,Math.abs(x)*1e-11)),
          v.raw.length,v.values.length,2);
       if(a.length===50&&increasing&&!h.segments?.length){
         const measured=response.convergence.equations.find(t=>t.name===v.name)?.peak;
         if(finite(measured))numeric('normalization '+v.name,measured,Math.max(...a),1e-12);
       }
     }
   }
 }
 for(const key of ['mass','energy']){
   const a=input.balance?.[key];
   if(!a?.complete||!Array.isArray(a.outward)||!finite(a.source)||!finite(a.storage))continue;
   const gross=a.outward.reduce((s,v)=>s+Math.abs(v),0)/2;
   const value=Math.abs(a.outward.reduce((s,v)=>s+v,a.storage-a.source))/gross;
   if(gross>0&&finite(a.limit)&&['kg/s','W'].includes(a.unit))numeric('outward control-volume residual',response.bench[key]?.relative,value,1e-12,1e-9,3);
 }
 if(c.source_type==='A'&&input.taps){
   const observed=input.taps.filter(t=>finite(t.observed)&&finite(t.cfd));
   const errors=observed.map(t=>Math.abs(t.observed-t.cfd));
   const stats=response.bench?.taps;
   numeric('all registered taps',stats?.total,input.taps.length,0,0,6);
   numeric('paired support',stats?.valid,errors.length,0,0,6);
   if(errors.length){
     numeric('tap RMSE',stats?.rmse,Math.hypot(...errors)/Math.sqrt(errors.length),1e-12,1e-10,6);
     numeric('tap MAE',stats?.mae,errors.reduce((u,v)=>u+v,0)/errors.length,1e-12,1e-10,6);
     numeric('tap max error',stats?.max,Math.max(...errors),1e-12,1e-10,6);
   }
   check('unmatched points not extrapolated',stats?.missing===input.taps.length-errors.length,stats?.missing,input.taps.length-errors.length,6);
   if(input.benchmark?.referenceCD!=null)numeric('signed drag counts',response.bench.deltas.cd?.counts,
        10000*(input.benchmark.cd-input.benchmark.referenceCD),1e-9,1e-9,6);
 }
 if(c.source_type==='C'&&input.gridStudy?.published_example){
   const gr=response.bench.grid.gci;
   // Values rounded as published by NASA Glenn, not recomputed by the application.
   numeric('NPARC observed order',gr?.order,1.78617,.000005,0,6);
   numeric('NPARC extrapolation',gr?.estimate,.97130,.000005,0,6);
   numeric('NPARC fine GCI percent',gr?.finePercent,.103083,.000005,0,6);
   check('no design claim',response.bench.grid.independenceEstablished===false,false,false,6);
 }
 if(input.forceRegions?.length&&input.history?.cd?.length){
    numeric('integrated regional coefficients',input.forceRegions.reduce((s,t)=>s+t.value,0),input.history.cd.at(-1),1e-7,0,6);
 }
 if(input.snapshots?.length===1)check('single frame has no track',response.tracking.pairs.length===0&&!response.tracking.eligible,response.tracking.pairs.length,0,3);
 if(input.model?.regime!=='unsteady')check('no physical-time attribution',!response.tracking.physical,!!response.tracking.physical,false,3);
 if(response.signals?.rows)check('no confirmed shock from scalar rises',response.signals.rows.every(r=>!r.confirmed&&r.candidates.every(x=>!x.confirmed)),
       'candidate only','candidate only',3);
 return {decision,check:target,tests};
}
module.exports={audit};
