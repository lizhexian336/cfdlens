/* Duct sections are measured on saved intersections, never on graphics.
 * Positive vectors on both stations point in the through-flow direction. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const M=node?require('./post-math.js'):root.PostMath;
 const A=node?require('./aero-core.js'):root.CFDAeroCore;
 const {sub,add,plus,mul,unit,mag,dot}=M;
 const ok=(yes,m)=>{if(!yes)throw Error(m)};
 const finite=Number.isFinite,pos=n=>finite(n)&&n>0;
 const sum=x=>x.reduce((a,b)=>a+b,0);
 const positiveRatio=(a,b)=>pos(a)&&pos(b)?a/b:null;
 const split=new WeakMap();
 function wallMap(wall){
   const map=new Map();
   for(let i=0;i<(wall?.extra?.owners?.length||0);i++){
      const owner=wall.extra.owners[i];
      if(!map.has(owner))map.set(owner,[]);map.get(owner).push(i);
   }
   return map;
 }
 const maps=new WeakMap();
 function connected(g,w){
    ok(g&&!g.lazy&&!g.wall&&g.pieceAreas?.length===g.p.length,'缺少原始截面拓扑和面积。');
    const checked=w&&w.source===g.source&&w.step===g.step&&w.regionId===g.regionId&&w.extra?.owners;
    if(split.get(g)?.wall===w&&split.has(g))return split.get(g).regions;
    if(checked&&!maps.has(w))maps.set(w,wallMap(w));
    const owners=checked?maps.get(w):null;
    const comp=A.components(g,()=>true),base=g.v.length+1;
    // Only exposed boundary coordinates are needed. Avoid triangulating or
    // retaining a full rendering mesh just to integrate a section.
    const at=i=>M.world(g,g.v[i]);
    const eps=Math.max(1e-10,Math.abs(g.pos)*1e-9);
    for(const c of comp){
      const edges=new Map(),degree=new Map();let x=0,y=0,z=0;
      for(const i of c.indices){
        const pt=M.center(g,i),a=g.pieceAreas[i];ok(pt&&pos(a),'截面存在退化片元。');
        x+=pt[0]*a;y+=pt[1]*a;z+=pt[2]*a;
        const p=g.p[i];
        for(let j=0;j<p.length;j++){
          const u=p[j],v=p[(j+1)%p.length],key=Math.min(u,v)*base+Math.max(u,v);
          const link=edges.get(key);
          if(link){link.n++;ok(link.n<=2,'存在非流形截面边，无法自动分区。')}
          else edges.set(key,{i,u,v,n:1});
        }
      }
      let perimeter=0,supported=0,edgeCount=0,matched=0;const tags=new Map();
      for(const {i,u,v,n} of edges.values()){
        if(n!==1)continue;
        edgeCount++;
        const A=at(u),B=at(v),length=M.dist(A,B);perimeter+=length;
        for(const k of [u,v])degree.set(k,(degree.get(k)||0)+1);
        const links=owners?.get(g.ids[i])||[];
        for(const face of links){
          const p=w.p[face];
          const center=p.reduce((m,i)=>plus(m,mul(w.v[i],1/p.length)),[0,0,0]);
          let registered=false;
          for(let j=0;j<p.length;j++){
             const tri=[center,w.v[p[j]],w.v[p[(j+1)%p.length]]],hits=[];
             for(let k=0;k<3;k++){
               const a=tri[k],b=tri[(k+1)%3];
               const da=dot(sub(a,g.origin),g.normal),db=dot(sub(b,g.origin),g.normal);
               if(Math.abs(da)<eps)hits.push(a);
               if(da*db<0)hits.push(M.mix(a,b,da/(da-db)));
             }
             if(hits.length>=2&&[A,B].every(pt=>hits.some(q=>M.dist(q,pt)<=eps*4))){registered=true;break}
          }
          if(!registered)continue;
          const t=w.groups.find(t=>face>=t[1]&&face<t[1]+t[2]);
          if(!t)continue;
          matched++;supported+=length;tags.set(t[0],(tags.get(t[0])||0)+1);break;
        }
      }
      c.center=[x/c.area,y/c.area,z/c.area];c.edgeCount=edgeCount;c.matched=matched;
      c.ownerRatio=perimeter>0?supported/perimeter:null;
      c.sealed=!!checked&&!g.excluded&&edgeCount>=3&&matched===edgeCount&&[...degree.values()].every(i=>i===2);
      c.names=[...tags.keys()];
    }
    split.set(g,{wall:w,regions:comp});return comp;
 }
 function clipPolygon(points,axis,cut,side){
    const result=[],keep=a=>side*(a[axis]-cut)>=0;
    for(let i=0;i<points.length;i++){
       const a=points[i],b=points[(i+1)%points.length],fa=keep(a),fb=keep(b);
       if(fa)result.push(a);
       if(fa!==fb){const t=(cut-a[axis])/(b[axis]-a[axis]);result.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])])}
    }
    return result;
 }
 function local(g,indices,rect){
   if(rect)ok(rect.length===4&&rect.every(finite)&&rect[1]>rect[0]&&rect[3]>rect[2],'局部 U 和 V 范围无效。');
   const ids=[],p=[],v=[],rows=[],pieceAreas=[];
   function include(i,a,poly){ids.push(g.ids[i]);rows.push(i);p.push(poly);pieceAreas.push(a)}
   if(!rect)for(const i of indices)include(i,g.pieceAreas[i],g.p[i]);
   else{
     const s=M.prepare(g),where=new Set(indices);
     ok(!s.lost.some(i=>where.has(i)),'退化片元无法精确裁剪。');
     for(let j=0;j<s.owners.length;j++){
       const i=s.owners[j];if(!where.has(i))continue;
       let poly=Array.from(s.indices.subarray(j*3,j*3+3),k=>g.v[k]);
       for(let a=0;a<4;a++)poly=clipPolygon(poly,a>>1,rect[a],a%2?-1:1);
       if(poly.length<3)continue;
       let twice=0;for(let l=1;l<poly.length-1;l++){
         const a=poly[0],b=poly[l],c=poly[l+1];
         twice+=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
       }
       if(Math.abs(twice)>1e-24)include(i,.5*Math.abs(twice),poly.map(q=>v.push(q)-1));
     }
   }
   ok(p.length>0,'选区没有有效流体，未计算。');
   const f={};
   for(const k of ['u','v','w','pressure','p_abs','pt','tt','temperature','density','speed','mach','dynamic']){
     if(g.f[k])f[k]=rows.map(i=>g.f[k][i]);
   }
   return {p,v:rect?v:g.v,ids,f,pieceAreas,sourceIndices:rows,origin:g.origin,normal:g.normal,u:g.u,w:g.w,wall:false,excluded:g.excluded};
 }
 const average=(a,weights)=>{
   const den=sum(weights);
   if(!a||den<=0||a.length!==weights.length||!a.every(finite))return null;
   return a.reduce((f,x,i)=>f+weights[i]*x,0)/den;
 };
 function distributions(slice,flux,c,bands=8,sectors=12){
   ok(Number.isInteger(bands)&&bands>0&&bands<=100&&Number.isInteger(sectors)&&sectors>=6&&sectors<=360,'过多或过少的分区');
   const rows=slice.p.map((_,i)=>{
      const xyz=M.center(slice,i),r=sub(xyz,c),a=dot(r,slice.u),b=dot(r,slice.w);
      return {i,xyz,r:Math.hypot(a,b),theta:(Math.atan2(b,a)*180/Math.PI+360)%360};
   });
   let radius=0;for(const row of rows)radius=Math.max(radius,row.r);
   const group=(n,key)=>{
       const bins=Array.from({length:n},()=>[]);
       for(const row of rows)bins[Math.min(n-1,Math.floor(n*key(row)))].push(row.i);
       return bins.map((ids,i)=>{
         const g=ids.map(j=>flux.values.massflow[j]),w=g.map(t=>Math.max(0,t)),a=ids.map(j=>flux.areas[j]);
         const mean=(k,b)=>average(slice.f[k]?ids.map(j=>slice.f[k][j]):null,b);
         return {i,from:i/n,to:(i+1)/n,count:ids.length,area:sum(a),mass:sum(g),forward:sum(w),pt:mean('pt',w),
             pta:mean('pt',a),Mach:mean('mach',a),tt:mean('tt',w),speed:mean('speed',w)};
       });
   };
   const radial=radius>0?group(bands,x=>x.r/radius):[];
   const angular=group(sectors,x=>x.theta/360);
   const q=average(slice.f.dynamic,flux.areas),pt=flux.stats.pt.area;
   // Six contiguous 10-degree bins, sector phase sampled every ten degrees.
   const fine=group(36,x=>x.theta/360);
   let distortion=null;
   if(pos(q)&&pos(pt)&&fine.every(t=>t.count>=2&&pos(t.pta))){
      const options=fine.map((_,i)=>{
         const sector=Array.from({length:6},(_,j)=>fine[(i+j)%36]);
         return {startDeg:10*i,mean:average(sector.map(t=>t.pta),sector.map(t=>t.area))};
      });
      const worst=options.reduce((a,b)=>a.mean<b.mean?a:b);
      distortion={...worst,value:(pt-worst.mean)/q,q,delta:pt-worst.mean,method:'area · 60° sector · 10° phase · centroid allocation'};
   }
   return {center:c,radius,radial,angular,distortion,rows};
 }
 function station(g,wall,opts={}){
    const parts=connected(g,wall);
    const total=opts.component==='all';
    const pick=total?null:parts[opts.component];
    ok(total||pick,'请选择已确认的局部通道。');
    const indices=total?g.p.map((_,i)=>i):pick.indices;
    const a=local(g,indices,opts.rect);
    const flux=A.flux(a,opts.sign??1,opts.referencePt);
    const pts=a.p.map((_,i)=>M.center(a,i)),centroid=[0,1,2].map(i=>average(pts.map(p=>p[i]),flux.areas));
    const c=opts.center||centroid;
    ok(Array.isArray(c)&&c.length===3&&c.every(finite),'周向中心无效');
    const normal=flux.normal;
    const q=average(a.f.dynamic,flux.areas);
    const positive=flux.values.massflow.map(v=>Math.max(0,v)),tt=flux.stats.tt.forward,pt=flux.stats.pt.forward;
    const pRef=opts.correctP,tRef=opts.correctT;
    const corrected=pos(tRef)&&pos(pRef)&&pos(tt)&&pos(pt)?flux.positive*Math.sqrt(tt/tRef)*pRef/pt:null;
    const rpm=pos(opts.rpm)&&pos(tRef)&&pos(tt)?opts.rpm/Math.sqrt(tt/tRef):null;
    const zones=distributions(a,flux,c,opts.bands??8,opts.sectors??12);
    const momentum=['u','v','w'].map(k=>sum(a.f[k].map((v,j)=>v*flux.values.massflow[j])));
    const pressure=pos(opts.ambient)&&pos(flux.stats.p_abs.area)?mul(normal,(flux.stats.p_abs.area-opts.ambient)*flux.area):null;
    const hash=g.hash||g.key;
    return {label:g.label,hash,source:g.source,step:g.step,location:g.pos,axis:g.axis,role:opts.role||'section',
      registration:g.regionId,scope:total?'all':pick.names.join(' / '),component:opts.component,fields:a.f,
      count:a.p.length,ids:a.ids,complete:!g.excluded,rect:opts.rect||null,closed:!!pick?.sealed&&!opts.rect,
      topology:pick?{edges:pick.edgeCount,matched:pick.matched,ownerRatio:pick.ownerRatio}:null,normal,centroid,q,flux,
      positive,pt,tt,corrected,rpm,zones,momentum,pressure,speedUniformity:flux.stats.speed.uniformity,ptVariation:pos(flux.stats.pt.area)?flux.stats.pt.rms/flux.stats.pt.area:null};
 }
 function compare(a,b,opts={}){
    ok(a&&b&&a.source&&a.source===b.source&&a.step===b.step&&a.registration===b.registration,'两个截面须来自同一原件、区域和保存步。');
    ok(a.hash!==b.hash,'入口和出口必须是两个不同截面。');
    const through=unit(sub(b.centroid,a.centroid));
    ok(through.every(finite)&&[a,b].every(t=>dot(t.normal,through)>1e-6),'请核实站序与法向。以入口流向出口为正，弯管须单独确认局部方向。');
    const closed=a.closed&&b.closed&&!!a.scope&&a.scope===b.scope;
    const verified=closed&&a.complete&&b.complete;
    const good=verified&&pos(a.flux.net)&&pos(b.flux.net);
    const ratio=good?positiveRatio(b.pt,a.pt):null;
    const tempRatio=good?positiveRatio(b.tt,a.tt):null;
    const imbalance=verified&&(Math.abs(a.flux.net)+Math.abs(b.flux.net)>0)?2*Math.abs(a.flux.net-b.flux.net)/(Math.abs(a.flux.net)+Math.abs(b.flux.net)):null;
    const delta=ratio!=null?a.pt-b.pt:null;
    const qloss=delta!=null&&pos(a.q)?delta/a.q:null;
    const dp=good?sub(b.momentum,a.momentum):null;
    const fluxDelta=dp&&a.pressure&&b.pressure?plus(dp,sub(b.pressure,a.pressure)):null;
    const cause=[];
    if(!verified)cause.push('站位暴露边未闭合至同一原始壁面组，或含裁剪和遗漏。仅给局部积分。');
    if(verified&&!good)cause.push('净流量非正。请检查站位朝向和严重回流。');
    if(!ratio||!tempRatio)cause.push('总压或总温的正向质量加权证据不足。');
    const g=opts.gamma;
    let compressor=null,turbine=null,thrust=null;
    const model=opts.machine;
    if(good&&model?.verified===true&&model.source===a.source&&model.step===a.step&&
       model.inlet===a.hash&&model.outlet===b.hash&&model.powered===true&&model.flowThrough!==true){
        if(pos(ratio)&&pos(tempRatio)&&g>1&&g<=2&&model.adiabatic===true&&model.constantCp===true){
            const ttIs=Math.pow(ratio,(g-1)/g);
            if(model.component==='compressor'&&ratio>1&&tempRatio>1)compressor=(ttIs-1)/(tempRatio-1);
            if(model.component==='turbine'&&ratio<1&&tempRatio<1)turbine=(1-tempRatio)/(1-ttIs);
        }
        if(fluxDelta&&model.completeControlVolume===true&&model.externalLoadsAccounted===true)thrust=dot(fluxDelta,through);
    }else cause.push('没有经独立核实的动力、部件功与完整控制体证据。贯通短舱不输出发动机推力或等熵效率。');
    return {verified,good,ratio,tempRatio,imbalance,delta,qloss,kineticDifference:dp,
       netMomentumPressure:fluxDelta,through,axialFlux:fluxDelta?dot(fluxDelta,through):null,compressor,turbine,thrust,cause};
 }
 const api={connected,local,station,compare,distributions};
 if(node)module.exports=api;else root.CFDDuct=api;
})(globalThis);
