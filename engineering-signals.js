/* Evidence transforms. Never infer physical time from an iteration label. */
'use strict';
(function(root){
 const D=typeof module!=='undefined'&&module.exports?require('./engineering-data.js'):root.CFDEngineeringData;
 const {finite,near,norm,dot,at,object}=D;
 const avg=v=>v.length?v.reduce((a,x)=>a+(x-v[0]),0)/v.length+v[0]:null;
 const median=a=>{const v=a.slice().sort((a,b)=>a-b);return v.length?(v[(v.length-1)>>1]+v[v.length>>1])*.5:null};
 const span=v=>{let low=Infinity,high=-Infinity;for(const x of v){if(x<low)low=x;if(x>high)high=x}return high-low};
 const valid=a=>Array.isArray(a)&&a.length>0&&a.every(finite);
 const pct=(a,b)=>b>0?a/b:null;
 function bounds(h){
   if(!h)return null;
   const index=h.index==='time'?'time':'iteration',s=h[index];
   if(!valid(s))return null;
   const badStep=s.some(t=>index==='iteration'&&!Number.isSafeInteger(t)||t<0);
   const parts=h.segments??[0];
   const ok=Array.isArray(parts)&&parts.length<=s.length&&parts[0]===0&&parts.every((t,i)=>Number.isSafeInteger(t)&&t>=0&&t<s.length&&(i===0||t>parts[i-1]));
   if(!ok)return {error:'segment definitions',index};
   const cuts=new Set(parts);
   let backward=null,duplicate=null,breaks=0,gaps=0,seen=new Set();
   const breakpoints=[];
   for(let i=0;i<s.length;i++){
     const step=s[i],previous=i?s[i-1]:null;
     if(cuts.has(i)){
       if(i&&(step<=previous||index==='iteration'&&step!==previous+1)){breaks++;breakpoints.push(i)}
       seen=new Set();
     }else{
       if(i&&step<previous&&backward==null)backward=i;
       if(i&&index==='iteration'&&step>previous+1)gaps++;
     }
     if(seen.has(step)&&duplicate==null)duplicate=i;
     seen.add(step);
   }
   const start=parts.at(-1),tail=s.slice(start),allChanges=tail.slice(1).map((x,i)=>x-tail[i]);
   const continuous=allChanges.every(x=>index==='iteration'?x===1:x>0);
   return {index,start,s,backward,duplicate,badStep,breaks,gaps,breakpoints,continuous,segments:parts.length,
     eligible:!badStep&&backward==null&&duplicate==null&&continuous,count:tail.length};
 }
 function lastSeries(h,options={}){
   const b=bounds(h);if(!b?.eligible)return null;
   const s=b.s;let lo=b.start,hi=s.length;
   if(options.from!=null){if(!finite(options.from))return null;while(lo<hi&&s[lo]<options.from)lo++}
   if(options.to!=null){if(!finite(options.to))return null;while(lo<hi&&s[hi-1]>options.to)hi--}
   const count=options.count??(options.from==null&&options.to==null?50:hi-lo);
   if(!Number.isInteger(count)||count<1||count>100000||lo>=hi)return null;
   lo=Math.max(lo,hi-count);
   const t=s.slice(lo,hi),w=t.map((x,i)=>{
     if(t.length<2||b.index!=='time')return 1;
     return ((i+1<t.length?t[i+1]:x)-(i>0?t[i-1]:x))/2;
   });
   const sum=w.reduce((a,x)=>a+x,0);
   if(!(finite(sum)&&sum>0))return null;
   for(let j=0;j<w.length;j++)w[j]/=sum;
   function column(v){return Array.isArray(v)&&v.length===s.length&&valid(v.slice(lo,hi))?v.slice(lo,hi):null}
   return {lo,hi,t,w,cursor:b,column,index:b.index,count:t.length,start:t[0],end:t.at(-1),duration:t.at(-1)-t[0],
      aggregation:b.index==='time'?'trapezoid over observed physical times':'equal saved iterations'};
 }
 function moment(v,w){
   if(!valid(v)||v.length!==w.length)return null;
   const base=v[0];let m=0;
   for(let i=0;i<v.length;i++)m+=(v[i]-base)*w[i];
   return base+m;
 }
 function splitStats(a,x){
   if(!a||a.length!==x.count)return null;
   const mean=moment(a,x.w),sq=a.map(z=>(z-mean)**2);
   let mi=0,ma=0;
   for(let i=1;i<a.length;i++){if(a[i]<a[mi])mi=i;if(a[i]>a[ma])ma=i}
   let split=Math.floor(a.length/2);
   if(x.index==='time'&&x.count>1)split=x.t.findIndex(t=>t>=x.start+x.duration/2);
   function half(l,r){
      const w=x.w.slice(l,r),s=w.reduce((u,v)=>u+v,0);
      return s>0?moment(a.slice(l,r),w.map(t=>t/s)):null;
   }
   let first=half(0,split),last=half(split,a.length);
   if(x.index==='time'&&a.length>=2){
      // Split a crossing segment at its physical midpoint. Reusing full-
      // window sample weights on both sides biases irregular time histories.
      const mid=x.start+x.duration*.5;let area0=0,area1=0;
      for(let j=1;j<a.length;j++){
        const t0=x.t[j-1],t1=x.t[j],v0=a[j-1],v1=a[j],dt=t1-t0;
        if(t1<=mid)area0+=dt*.5*(v0+v1);
        else if(t0>=mid)area1+=dt*.5*(v0+v1);
        else{
           const m=v0+(v1-v0)*(mid-t0)/dt;
           area0+=(mid-t0)*.5*(v0+m);area1+=(t1-mid)*.5*(m+v1);
        }
      }
      first=2*area0/x.duration;last=2*area1/x.duration;
   }
   const mt=moment(x.t,x.w),den=moment(x.t.map(t=>(t-mt)**2),x.w);
   const slope=den>0?moment(x.t.map((t,i)=>(t-mt)*(a[i]-mean)),x.w)/den:null;
   return {mean,min:a[mi],minAt:x.t[mi],max:a[ma],maxAt:x.t[ma],last:a.at(-1),range:a[ma]-a[mi],
           sigma:Math.sqrt(Math.max(0,moment(sq,x.w))),drift:first==null||last==null?null:last-first,slope};
 }
 function synchrony(a,b,w){
    if(!a||!b||a.length<3)return null;
    const m=moment(a,w),n=moment(b,w);
    let cov=0,x=0,y=0;
    for(let i=0;i<w.length;i++){
      const u=a[i]-m,v=b[i]-n;
      cov+=u*v*w[i];x+=u*u*w[i];y+=v*v*w[i];
    }
    return {covariance:cov,correlation:x>1e-28&&y>1e-28?Math.max(-1,Math.min(1,cov/Math.sqrt(x*y))):null,
       contribution:y>1e-28?cov/y:null};
 }
 function referenceRisks(d){
    const type={},names=['area','rho','speed'],seen={};
    for(const k of names){
       const base=D.val(d,k);const rows=[];
       for(const [role,values]of Object.entries(d.reference?.components||{})){
         if(!values?.[k])continue;
         const x=D.quantity(k,values[k]);
         rows.push({role,si:x.si,base,from:x.from,valid:x.si>0&&base>0,unit:x.unit});
       }
       type[k]=rows;seen[k]=rows.some(t=>t.valid&&!near(t.si,t.base,1e-6));
    }
    const a=d.axes||{},flow=norm(a.flow),lift=norm(a.lift),drag=norm(a.drag),spanAxis=norm(a.span);
    const alignment=flow&&drag?dot(flow,drag):null;
    const orthogonal=flow&&lift?dot(flow,lift):null;
    const orientation=lift&&flow&&spanAxis?dot(D.cross(flow,spanAxis),lift):null;
    const direction=alignment!=null&&alignment<1-1e-7||orthogonal!=null&&Math.abs(orthogonal)>1e-5||
                    orientation!=null&&orientation<1-1e-5;
    const basis=d.reference?.basis,extent=d.geometry?.extent,scale=d.reference?.loadMultiplier;
    const known=['full','half'].includes(extent)&&['full','half'].includes(basis)&&finite(scale);
    const ratio=known?(extent===basis?1:extent==='half'?2:.5):null;
    const scopeMismatch=known&&!near(scale,ratio);
    const angle=D.val(d,'alpha');
    const axisAngle=flow&&(a.convention==='flow_xz'||a.convention==='flow_xy')?Math.atan2(flow[a.convention==='flow_xy'?1:2],flow[0]):null;
    const angleError=angle==null||axisAngle==null?null:Math.abs(Math.atan2(Math.sin(angle-axisAngle),Math.cos(angle-axisAngle)));
    return {components:type,seen,alignment,orthogonal,orientation,direction,angle,axisAngle,angleError,scale,ratio,basis,extent,scopeMismatch,
      mismatch:Object.values(seen).some(Boolean)||direction||scopeMismatch||angleError!=null&&angleError>1e-4};
 }
 function drag(d,options={}){
   const h=d.history,x=lastSeries(h,options);
   const threshold=d.review?.drag||{};
   const tolerance={absolute:finite(threshold.absolute)&&threshold.absolute>=0?threshold.absolute:1e-7,
       relative:finite(threshold.relative)&&threshold.relative>=0?threshold.relative:1e-5,
       signal:finite(threshold.signal)&&threshold.signal>0?threshold.signal:1e-5,
       dominance:finite(threshold.dominance)&&threshold.dominance>=1.1?threshold.dominance:2,
       cancellation:finite(threshold.cancellation)&&threshold.cancellation>0&&threshold.cancellation<1?threshold.cancellation:.65};
   const refs=referenceRisks(d);
   const result={classification:'INSUFFICIENT_EVIDENCE',tolerance,refs,missing:[],statistics:{},closed:null,
      scope:'algebraic contribution to the supplied history; no causal attribution'};
   if(!x){result.missing.push('continuous index / selected window');return result}
   const cols={};
   for(const k of ['cd','cdp','cdf']){
      const a=cols[k]=x.column(h[k]);if(!a)result.missing.push(k);
      else result.statistics[k]=splitStats(a,x);
   }
   result.window={index:x.index,start:x.start,end:x.end,count:x.count,aggregation:x.aggregation};
   if(result.missing.length)return result;
   const {cd,cdp,cdf}=cols,s=result.statistics;
   const rows=x.t.map((t,i)=>{
      const residual=cd[i]-cdp[i]-cdf[i],limit=tolerance.absolute+tolerance.relative*Math.max(Math.abs(cd[i]),Math.abs(cdp[i]),Math.abs(cdf[i]));
      return {t,cd:cd[i],cdp:cdp[i],cdf:cdf[i],residual,limit};
   });
   result.rows=rows;
   result.violations=rows.filter(z=>Math.abs(z.residual)>z.limit+Number.EPSILON*Math.max(Math.abs(z.cd),Math.abs(z.cdp),Math.abs(z.cdf))).length;
   result.worst=rows.reduce((u,t)=>Math.abs(u.residual)>=Math.abs(t.residual)?u:t);
   result.closed=!result.violations;
   if(!result.closed||refs.mismatch){result.classification='INCONSISTENT_DEFINITION';return result}
   // Synchronous arithmetic closure does not need a physical clock.
   // Time-weighted attribution, on the other hand, must have one.
   if(x.index==='time'&&d.model?.regime!=='unsteady')result.missing.push('physical time definition');
   if(x.index!=='time'&&d.model?.regime==='unsteady')result.missing.push('time');
   if(result.missing.length)return result;
   if(x.count<6){result.missing.push('at least six synchronized samples for fluctuation analysis');return result}
   const p=s.cdp.sigma,f=s.cdf.sigma,c=s.cd.sigma;
   result.sync={p:synchrony(cdp,cd,x.w),f:synchrony(cdf,cd,x.w),pf:synchrony(cdp,cdf,x.w)};
   result.cancelFraction=p+f>1e-15?Math.min(1,Math.max(0,1-c/(p+f))):null;
   const active=Math.max(s.cdp.range,s.cdf.range)>tolerance.signal;
   if(!active){result.classification='QUIET';return result}
   if(result.cancelFraction>=tolerance.cancellation&&result.sync.pf.covariance<0&&Math.min(s.cdp.range,s.cdf.range)>tolerance.signal)
     result.classification='CANCELLATION';
   else if(p>tolerance.dominance*f&&result.sync.p.covariance>0)result.classification='PRESSURE_DOMINANT';
   else if(f>tolerance.dominance*p&&result.sync.f.covariance>0)result.classification='FRICTION_DOMINANT';
   else result.classification='JOINT';
   return result;
 }
 function oscillation(y){
   if(!valid(y)||y.length<40)return null;
   const v=y.slice(-128),n=v.length,m=avg(v),dy=v.map(t=>t-m),amp=span(v);
   if(amp<Math.max(1e-13,Math.abs(m)*.02))return {repeated:false,range:amp};
   function corr(l){
      let xy=0,a=0,b=0;
      for(let i=l;i<n;i++){const c=dy[i],d=dy[i-l];a+=c*c;b+=d*d;xy+=c*d}
      return a>0&&b>0?xy/Math.sqrt(a*b):0;
   }
   for(let lag=4;lag<=Math.min(40,Math.floor(n/3));lag++){
     const c=corr(lag),half=corr(Math.round(lag/2));
     if(c>=.76&&half<=-.28&&corr(lag*2)>.56&&Math.min(span(v.slice(0,n>>1)),span(v.slice(n>>1)))>.25*amp)
       return {repeated:true,lag,correlation:c,half,range:amp,cycles:Math.floor(n/lag)};
   }
   return {repeated:false,range:amp};
 }
 function convergence(d){
   const review=d.review||{},h=d.history||{},b=bounds(h);
   const x=lastSeries(h),limit=finite(review.residualLimit)&&review.residualLimit>0?review.residualLimit:null;
   const result={index:b?{index:b.index,count:b.count,continuous:b.continuous,eligible:b.eligible}:null,
     limit,equations:[],scales:[],dropped:[],thresholds:{count:150,n:50,clRange:.002,cdRange:.0005,clDrift:.0005,cdDrift:.00015}};
   const slots=h.equations||[],names=new Set();
   for(const eq of slots){
     result.scales.push(eq.kind);
     if(names.has(eq.name)){result.dropped.push(eq.name);continue}
     names.add(eq.name);
     const vals=x?.column(eq.values);
     if(!vals||vals.length<10||vals.some(n=>n<0)){result.dropped.push(eq.name);continue}
     const rawOK=eq.kind!=='automatic'||(finite(eq.factor)&&eq.factor>0&&
         (!eq.raw||eq.raw.length===eq.values.length&&eq.raw.every((n,i)=>finite(n)&&near(n/eq.factor,eq.values[i],1e-7,1e-14))));
     const normalized=['normalized','automatic'].includes(eq.kind)&&rawOK;
     if(!rawOK)result.dropped.push(eq.name);
     const series=eq.values.slice(b.start,x.hi),n=vals.length,first=avg(vals.slice(0,Math.max(3,Math.floor(n/4)))),
           last=avg(vals.slice(-Math.max(3,Math.floor(n/4)))),peak=Math.max(...vals);
     const growing=last>Math.max(1e-12,first*25)&&median(vals.slice(-5))>Math.max(1e-12,median(vals.slice(-15,-10))*2)&&
        vals.slice(-8).filter((v,i)=>v>vals[n-9+i]).length>=6;
     result.equations.push({name:eq.name,kind:eq.kind,normalized,rawOK,first,last,peak,peakAt:x.t[vals.indexOf(peak)],
       high:normalized&&limit!=null&&n===50?peak>limit:null,decay:first>1e-16&&last<first*.35,growing,
       stalled:normalized&&limit!=null&&last>limit&&n===50&&span(vals)/last<.02,oscillation:oscillation(series)});
   }
   if(x){
     const cl=x.column(h.cl),cd=x.column(h.cd);
     if(cl&&cd&&x.count===50&&b.count>=150&&b.index==='iteration'&&d.model.regime==='steady'){
        result.cl=splitStats(cl,x);result.cd=splitStats(cd,x);
        const L=result.thresholds;
        result.drifting=Math.abs(result.cl.drift)>L.clDrift+1e-14||Math.abs(result.cd.drift)>L.cdDrift+1e-14;
        result.stable=!result.drifting&&result.cl.range<=L.clRange+1e-14&&result.cd.range<=L.cdRange+1e-14;
     }
   }
   return result;
 }

 const api={bounds,lastSeries,moment,splitStats,valid,median,avg,span,synchrony,convergence,oscillation,referenceRisks,drag};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDSignals=api;
})(globalThis);
