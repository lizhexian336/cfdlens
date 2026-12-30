/* Arc-independent section analysis. Only physical Cp is used; graph orientation has no role. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const Data=node?require('./engineering-data.js'):root.CFDEngineeringData;
 const {median,valid,synchrony}=node?require('./engineering-signals.js'):root.CFDSignals;
 const {finite,norm,dot}=Data;
 const pos=v=>finite(v)&&v>0;
 const defaults=Object.freeze({rise:.14,span:.055,edge:.075,minSlope:2.5,merge:.042,maxGap:.07,
    displacement:.01,trackingRadius:.14,normalRelative:.08,noise:.15,coincidence:.055});
 function policy(raw={}){
   const p={};
   for(const k of Object.keys(defaults))p[k]=pos(raw?.[k])?raw[k]:defaults[k];
   return p;
 }
 function profile(row){
   if(!row||!['upper','lower'].includes(row.side)||row.station==null)return null;
   const coords=row.x_m??row.x;
   if(!valid(coords)||coords.length<7||coords.length>20000||!valid(row.cp)||coords.length!==row.cp.length)return null;
   const n=coords.length;
   let le=null,chord=null;
   if(row.x_m){
     le=row.le_m;chord=row.te_m-le;
     if(!finite(le)||!finite(row.te_m)||!pos(chord))return null;
   }
   const list=coords.map((x,i)=>({x:row.x_m?(x-le)/chord:x,i,cp:row.cp[i]})).sort((a,b)=>a.x-b.x);
   if(list.some((p,i)=>p.x< -1e-8||p.x>1+1e-8||i&&p.x-list[i-1].x<=1e-12))return null;
   const usesOuter=['outer','freestream_sample','off_wall'].includes(row.machSource);
   for(const k of ['mach','pressure','density','cf','normalMach','soundSpeed']){
     const arr=row[k];
     if(!valid(arr)||arr.length!==n)continue;
     if(['mach','normalMach'].includes(k)&&(!usesOuter||arr.some(v=>v<0)))continue;
     if(['density','soundSpeed'].includes(k)&&!arr.every(pos))continue;
     for(const t of list)t[k]=arr[t.i];
   }
   if(usesOuter&&norm(row.normal)&&row.velocity?.length===n&&row.velocity.every(v=>Array.isArray(v)&&v.length===3&&v.every(finite))){
     const normal=norm(row.normal);
     for(const t of list)if(pos(t.soundSpeed))t.normalMach=Math.abs(dot(row.velocity[t.i],normal))/t.soundSpeed;
   }
   if(row.faceIds?.length===n&&row.faceIds.every(Number.isSafeInteger))for(const t of list)t.id=row.faceIds[t.i];
   return {list,le,chord,station:String(row.station),side:row.side,outer:usesOuter,raw:row};
 }
 function jumps(left,right,profile,p){
   const out={possible:false,confirmed:false};
   const upstream=left.normalMach,downstream=right.normalMach,g=profile.raw.gamma;
   if(!(upstream>1&&finite(g)&&g>1&&g<=2))return out;
   const m2=upstream**2;
   const pressure=1+2*g*(m2-1)/(g+1),density=(g+1)*m2/((g-1)*m2+2);
   const normalMach=Math.sqrt((1+(g-1)*m2/2)/(g*m2-(g-1)/2));
   const raw={};
   if(profile.raw.pressureKind==='absolute'&&pos(left.pressure)&&pos(right.pressure))raw.pressure=right.pressure/left.pressure;
   if(pos(left.density)&&pos(right.density))raw.density=right.density/left.density;
   if(pos(downstream))raw.normalMach=downstream;
   const expected={pressure,density,normalMach};
   const errors=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,Math.abs(v-expected[k])/expected[k]]));
   const enough=Object.keys(errors).length===3;
   return {...out,possible:true,complete:enough,model:'perfect-gas normal component',upstream,gamma:g,
     expected,observed:raw,errors,consistent:enough?Object.values(errors).every(t=>t<=p.normalRelative):null};
 }
 function band(a,i,dir,mid,p){
   const rows=[];
   for(let j=i;j>=0&&j<a.length&&rows.length<40;j+=dir){
     if(Math.abs(a[j].x-mid)>p.span)break;
     rows.push(a[j]);
   }
   if(rows.length<2)return null;
   const result={n:rows.length};
   for(const k of ['cp','mach','pressure','density','normalMach']){
     const v=rows.map(t=>t[k]);if(valid(v))result[k]=median(v);
   }
   return result;
 }
 function transition(points,threshold,begin,end,near){
    const values=[];
    for(let i=Math.max(0,begin);i<Math.min(points.length-1,end);i++){
      const a=points[i],b=points[i+1];if(b.cp<=a.cp||a.cp>threshold||b.cp<threshold)continue;
      values.push(a.x+(threshold-a.cp)*(b.x-a.x)/(b.cp-a.cp));
    }
    if(!values.length)return null;
    return values.reduce((a,b)=>Math.abs(a-near)<=Math.abs(b-near)?a:b);
 }
 function section(raw,options){
    const p=policy(options),z=profile(raw);
    if(!z)return {valid:false,reason:'Need side, station and at least seven distinct finite x/c, Cp pairs.',candidates:[]};
    const a=z.list,proposals=[],noise=[],front=[],rejected=[],gaps=[];
    const sonic=a.every(x=>finite(x.mach))&&z.outer;
    const allSubsonic=sonic&&a.every(t=>t.mach<1);
    const cpSpan=Math.max(...a.map(v=>v.cp))-Math.min(...a.map(v=>v.cp));
    for(let i=1;i<a.length-1;i++){
      const l=a[i-1],c=a[i],r=a[i+1];
      if(Math.max(c.x-l.x,r.x-c.x)<=p.maxGap&&Math.abs(c.cp-l.cp)>p.noise&&Math.abs(c.cp-r.cp)>p.noise&&
            (c.cp-l.cp)*(c.cp-r.cp)>0&&Math.abs(l.cp-r.cp)<=.3*Math.min(Math.abs(c.cp-l.cp),Math.abs(c.cp-r.cp)))
        noise.push({index:c.i,x:c.x,value:c.cp,neighbours:[l.cp,r.cp]});
    }
    const impulses=new Set(noise.map(u=>u.index));
    for(let i=0;i<a.length-1;i++){
      const l=a[i],r=a[i+1],dx=r.x-l.x,x=(r.x+l.x)/2;
      if(dx>p.maxGap){gaps.push([l.x,r.x]);continue}
      const gradient=(r.cp-l.cp)/dx;
      if(gradient<p.minSlope||impulses.has(l.i)||impulses.has(r.i))continue;
      const before=band(a,i,-1,x,p),after=band(a,i+1,1,x,p);
      if(!before||!after)continue;
      const rise=after.cp-before.cp;
      if(rise<p.rise)continue;
      const level=.5*(before.cp+after.cp);
      if(l.cp>level+1e-12||r.cp<level-1e-12)continue;
      const loc=l.x+(level-l.cp)/gradient;
      const h10=transition(a,before.cp+.1*rise,i-before.n,i+after.n,loc);
      const h90=transition(a,before.cp+.9*rise,i-before.n,i+after.n,loc);
      const q={station:z.station,side:z.side,x:loc,x_m:z.le==null?null:z.le+loc*z.chord,bracket:[l.x,r.x],rise,gradient,
        width:h10!=null&&h90!=null&&h90>=h10?h90-h10:null,sampleBounds:[l.i,r.i],before,after,
        originalFaces:l.id!=null&&r.id!=null?[l.id,r.id]:null,confirmed:false};
      if(loc<p.edge){front.push(q);continue}
      if(allSubsonic||sonic&&before.mach<=1){rejected.push({...q,reason:'subsonic recovery'});continue}
      const compression=finite(before.pressure)&&finite(after.pressure)&&after.pressure>before.pressure&&
          pos(before.density)&&pos(after.density)&&after.density>before.density;
      if(finite(before.pressure)&&finite(after.pressure)&&after.pressure<=before.pressure){rejected.push({...q,reason:'pressure conflict'});continue}
      q.support=sonic&&before.mach>1?'outer-Mach':compression?'pressure-density':'pressure-only';
      q.obliqueCompatible=q.support==='outer-Mach'&&after.mach>1;
      q.normal=jumps(before,after,z,p);
      q.reverseShear=a.some(t=>finite(t.cf)&&t.cf<0&&Math.abs(t.x-loc)<=p.coincidence);
      proposals.push(q);
    }
    const merged=[];
    for(const q of proposals.sort((x,y)=>x.x-y.x)){
      const h=merged.at(-1);
      if(!h||Math.abs(q.x-h.x)>p.merge)merged.push(q);
      else if(q.rise>h.rise)merged[merged.length-1]=q;
    }
    const weak=merged.filter(q=>q.support==='pressure-only'),supported=merged.filter(q=>q.support!=='pressure-only');
    const third=Math.max(2,Math.floor(a.length/4));
    const recovery=allSubsonic&&median(a.slice(-third).map(t=>t.cp))-median(a.slice(0,third).map(t=>t.cp))>p.rise&&
      !noise.length&&!front.length&&!supported.length;
    return {valid:true,station:z.station,side:z.side,samples:a.length,xRange:[a[0].x,a.at(-1).x],cpSpan,
      outerMach:sonic,ignoredWallMach:!!raw.mach&&!z.outer,shearKnown:a.every(t=>finite(t.cf)),recovery,
      leading:front,noise,rejected,gaps,weak,candidates:supported,confirmed:false,policy:p};
 }
 const identity=x=>x.station+'|'+x.side;
 function sections(rows,options){
    const all=rows.map(x=>section(x,options)),ids=all.filter(t=>t.valid).map(identity);
    const repeated=new Set(ids.filter((v,j)=>ids.indexOf(v)!==j));
    for(const t of all)if(t.valid&&repeated.has(identity(t))){t.valid=false;t.reason='Repeated station and side';t.candidates=[]}
    const valid=all.filter(t=>t.valid);
    const consistency=[];
    for(const side of ['upper','lower']){
      const list=valid.filter(t=>t.side===side&&t.candidates.length);
      for(let i=1;i<list.length;i++){
         const a=list[i-1],b=list[i];
         for(const record of a.candidates){
            const nearest=b.candidates.reduce((x,y)=>Math.abs(y.x-record.x)<Math.abs(x.x-record.x)?y:x);
            consistency.push({side,first:a.station,next:b.station,from:record.x,to:nearest.x,delta:nearest.x-record.x,
              multiple:a.candidates.length!==1||b.candidates.length!==1});
         }
      }
    }
    return {rows:all,consistentPairs:consistency,confirmed:false};
 }
 function track(snapshots,regime,options){
   const p=policy(options);
   const fail=reason=>({eligible:false,reason,events:[],pairs:[],confirmed:false});
   if(!Array.isArray(snapshots)||snapshots.length<2)return fail('At least two saved fields are required.');
   const key=snapshots[0]?.identity;
   if(['geometry','mesh','coordinateSystem','model','caseGroup'].some(k=>snapshots.some(t=>t?.[k]!==snapshots[0]?.[k])))
     return fail('Changed geometry, mesh, coordinate system, model or case.');
   if(!key||!snapshots.every(s=>s.identity===key&&Array.isArray(s.signals)&&s.signals.length<=64))return fail('Unmatched geometry, sampling line or mesh.');
   const rows=[],events=[],pairs=[];
   let signature;
   const physical=regime==='unsteady';
   for(const raw of snapshots){
     const t=physical?raw.time:raw.step;
     if(!finite(t)||rows.length&&t<=rows.at(-1).t)return fail('Invalid or nonmonotone step labels.');
     const lines=sections(raw.signals,p).rows;
     if(!lines.length||lines.some(v=>!v.valid))return fail('Invalid saved section.');
     const alignment=lines.map(identity).sort().join('/');
     if(signature&&signature!==alignment)return fail('Unmatched station or side.');
     signature=alignment;
     rows.push({t,segments:lines,count:lines.reduce((n,t)=>n+t.candidates.length,0),cd:finite(raw.cd)?raw.cd:null,cl:finite(raw.cl)?raw.cl:null});
   }
   let hasOuter=false,drift=0;
   for(let n=1;n<rows.length;n++){
     const a=rows[n-1],b=rows[n];
     for(const u of a.segments){
       const v=b.segments.find(t=>identity(t)===identity(u));
       if(!v)continue;
       hasOuter=hasOuter||u.outerMach&&v.outerMach||!!u.candidates.length&&!!v.candidates.length;
       const header={from:a.t,to:b.t,station:u.station,side:u.side};
       const left=u.candidates,right=v.candidates;
       const near=(c,d)=>Math.abs(c.x-d.x)<=p.trackingRadius;
       const children=left.map(c=>right.filter(t=>near(t,c))),parents=right.map(c=>left.filter(t=>near(t,c)));
       for(let i=0;i<left.length;i++){
          const c=left[i],matches=children[i];
          if(!matches.length)events.push({...header,event:'disappeared',x:c.x});
          else if(matches.length>1)events.push({...header,event:'split-candidate',x:c.x,other:matches.map(x=>x.x)});
          else if(parents[right.indexOf(matches[0])].length===1){
             const d=matches[0];
             pairs.push({...header,x0:c.x,x1:d.x,delta:d.x-c.x,rise0:c.rise,rise1:d.rise,
               deltaRise:d.rise-c.rise,deltaCD:a.cd!=null&&b.cd!=null?b.cd-a.cd:null,deltaCL:a.cl!=null&&b.cl!=null?b.cl-a.cl:null});
             drift=Math.max(drift,Math.abs(d.x-c.x));
          }
       }
       for(let j=0;j<right.length;j++){
          if(!parents[j].length)events.push({...header,event:'appeared',x:right[j].x});
          else if(parents[j].length>1)events.push({...header,event:'merge-candidate',x:right[j].x,other:parents[j].map(t=>t.x)});
       }
     }
   }
   if(!hasOuter)return fail('Pressure markers alone cannot establish a shock track.');
   const same=rows.every(r=>r.count===1)&&pairs.length===rows.length-1&&!events.length;
   let sync=null;
   if(same&&rows.length>=4&&rows.every(r=>r.cd!=null)){
     const pos=rows.map(q=>q.segments.flatMap(t=>t.candidates)[0].x);
     sync=synchrony(pos,rows.map(q=>q.cd),rows.map(()=>1/rows.length));
   }
   return {eligible:true,axis:physical?'physical-time':'saved-iteration',physical,identity:key,frames:rows.map(t=>({t:t.t,count:t.count,cd:t.cd,cl:t.cl})),
      pairs,events,maxChange:drift,threshold:p.displacement,moving:drift>p.displacement,correlation:sync?.correlation??null,
      hasMatchedPair:pairs.length>0,confirmed:false};
 }
 const api={section,sections,track,policy,defaults};
 if(node)module.exports=api;else root.CFDShock=api;
})(globalThis);
