/* Independently bound auxiliary volumes. No case can supply a file path,
 * arbitrary DOM or a geometry link by a display name. */
'use strict';
(function(root){
 const requireThat=(ok,msg='三维缓存身份、数量或坐标核验失败')=>{if(!ok)throw Error(msg)};
 const finite=n=>Number.isFinite(n)&&Math.abs(n)<1e100;
 const idx=n=>Number.isSafeInteger(n)&&n>=0;
 const v3=v=>Array.isArray(v)&&v.length===3&&v.every(finite);
 const sha=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
 const meta={
    cell_volume:['几何体积','Polyhedron volume','m³','体网格原始面环 → 有向四面体矩法'],
    signed_volume:['有向体积','Signed volume','m³','Σ (面心 − 体心) · 外法向面积向量 / 3 · 负值单独标记'],
    orthogonal:['正交质量 · 几何','Orthogonality quality','1','所有面上的最小 cos θ，有向体心连线与面法向夹角。不同于 STAR Cell Quality'],
    skew_angle:['偏斜角 · 几何','Skewness angle','°','max acos(n · d / |d|)。内部面取指向相邻体心的方向，边界面取体心到面心'],
    face_validity:['面有效性 · 几何','Face validity','1','朝外面面积占比 · 以单元几何心和有向面矢量判定'],
    volume_change:['体积变化率 · 几何','Volume change','1','min(1, min V本单元/V相邻单元) · 仅内部共享面'],
    elongation:['长宽比 · 几何','Aspect ratio proxy','1','最大体心到面心距离 / 最小法向高度。与求解器原生长宽比定义分开'],
    prism_n:['实际可追踪层数','Traced prism count','1','自壁面沿共面拓扑跟踪唯一棱柱柱列至核心单元。拓扑中断处留空'],
    prism_h:['几何首层高度','Geometric first layer','m','第一对端面的顶点平均位置之差在起始面法向的投影'],
    prism_H:['几何总厚度','Geometric prism thickness','m','最外端面至壁面沿初始内法向的投影距离'],
    prism_r:['最大相邻层比','Maximum adjacent ratio','1','唯一柱列中相邻投影厚度比的最大值'],
    prism_stop:['柱列核验状态','Prism path state','1','0 完整，1 首单元未标记，2 无唯一对面，3 引至边界，4 缺标识。非零不推断层数'],
    prism_reduction:['层数减少候选','Potential layer reduction','1','完整柱列的实际层数小于默认设置时标 1。须检查局部控制'],
    cp_jump:['压升梯度候选','Compression candidate','1','沿速度压升，密度同步增大，散度为负且达到指定压梯度。仅为压缩候选，不能确认激波'],
    streamline_dp:['沿速度压力梯度','Pressure gradient along V','Pa/m','∇p · V / |V| · 三维邻接重构，在速度近零处留空'],
    cf_transition:['摩擦换向候选','Separation / reattachment cues','1','同一壁面沿来流近似方向，Cf 由正变负记 −1，由负变正记 +1。弯曲和横流也会导致换号'],
    mu_check:['黏度闭合差','Viscosity difference','Pa·s','μeff − μt − μ，保留两个独立存储量']
 };
 const qualityKeys=['cell_volume','orthogonal','skew_angle','face_validity','volume_change','elongation','signed_volume'];
 function put(g,key,values){
    g.f[key]=values;g.metadata[key]={derived:true,definition:meta[key][3]};
 }
 function onPlane(g,study){
   if(g.f.p_x&&g.f.rho_z&&g.f.divergence)compression(g);
   if(g.f.mu_t&&g.f.mu_eff&&g.f.mu){
      put(g,'mu_check',g.f.mu_t.map((x,i)=>x==null||g.f.mu[i]==null?null:g.f.mu_eff[i]-x-g.f.mu[i]));
   }
   const layer=study?.payload?.planes?.find(t=>t.hash===g.hash);
   if(!layer)return;
   requireThat(layer.count===g.p.length);
   for(const k of qualityKeys)requireThat(layer.fields?.[k]?.length===g.p.length&&layer.fields[k].every(y=>y===null||finite(y)));
   for(const k of qualityKeys)put(g,k,layer.fields[k]);
 }
 function compression(g,cut=null,minMach=.75){
   const a=g.f;
   if(!['p_x','p_y','p_z','rho_x','rho_y','rho_z','u','v','w','mach','divergence'].every(k=>a[k]?.length===g.p.length))return null;
   const dp=[],dr=[],sample=[],unique=new Set();
   for(let i=0;i<g.p.length;i++){
      const n=[a.u[i],a.v[i],a.w[i]],grad=[a.p_x[i],a.p_y[i],a.p_z[i]],rho=[a.rho_x[i],a.rho_y[i],a.rho_z[i]];
      const h=Math.hypot(...n);
      if(!(h>1e-9)||!n.concat(grad,rho,a.divergence[i],a.mach[i]).every(finite)){dp.push(null);dr.push(null);continue}
      const proj=v=>(v[0]*n[0]+v[1]*n[1]+v[2]*n[2])/h;
      const x=proj(grad);dp.push(x);dr.push(proj(rho));
      if(!unique.has(g.ids[i])&&x>0&&a.mach[i]>=minMach){sample.push(x);unique.add(g.ids[i])}
   }
   put(g,'streamline_dp',dp);
   if(!sample.length)return null;
   sample.sort((a,b)=>a-b);
   const limit=finite(cut)&&cut>0?cut:sample[Math.floor(.985*(sample.length-1))],hits=new Set();
   const result=dp.map((x,i)=>{
      if(x==null)return null;
      const yes=x>=limit&&a.divergence[i]<0&&dr[i]>0&&a.mach[i]>=minMach;
      if(yes)hits.add(g.ids[i]);return +yes;
   });
   put(g,'cp_jump',result);
   g.compression={minMach,limit,points:hits.size,mode:finite(cut)&&cut>0?'specified':'positive-p98.5'};
   g.metadata.cp_jump.definition+=' · Ma ≥ '+minMach+' · ∇p·eV ≥ '+limit.toPrecision(6)+' Pa/m';
   g.smooth=null;
   return g.compression;
 }
 function shearChanges(g,refs){
   if(!g?.extra?.forceVerified||!v3(refs.direction)||!g.f.cf||!g.extra?.centers)return;
   const y=new Array(g.p.length).fill(0),links=new Map(),centers=g.extra.centers;
   for(const [name,first,count]of g.groups){
     links.clear();
     for(let i=first;i<first+count;i++){
       const face=g.p[i];
       for(let j=0;j<face.length;j++){
         const a=face[j],b=face[(j+1)%face.length],key=Math.min(a,b)*g.v.length+Math.max(a,b);
         const q=links.get(key);if(q==null){links.set(key,i);continue}
         if(!(g.f.cf[i]*g.f.cf[q]<0))continue;
         const v=centers[i].map((t,k)=>t-centers[q][k]),dx=v.reduce((s,t,k)=>s+t*refs.direction[k],0);
         if(Math.abs(dx)<.5*Math.hypot(...v))continue;
         const down=dx>0?i:q;
         y[down]=Math.sign(g.f.cf[down]);
       }
     }
   }
   put(g,'cf_transition',y);
 }
 function onWall(g,study,stamp){
   const q=study?.payload;
   if(!q?.wall?.length||!g?.extra)return;
   requireThat(q.wallHash===stamp&&q.wall.length===g.p.length&&q.wall.every((x,i)=>Array.isArray(x)&&
      x.length===9&&x[1]===g.extra.owners[i]&&idx(x[7])&&x[7]<=4&&idx(x[8])&&
      (x[7]!==0?x[2]===null&&x[3]===null&&x[4]===null:idx(x[2])&&x[2]>0&&x[3]>0&&x[4]>=x[3]&&x[5]>0)));
   for(const t of g.extra.groups){
     for(let i=t.start;i<t.start+t.count;i++)requireThat(q.wall[i][0]===t.boundary);
   }
   for(const [k,i]of [['prism_n',2],['prism_h',3],['prism_H',4],['prism_r',6],['prism_stop',7]]){
     if(q.wall.some(x=>finite(x[i])))put(g,k,q.wall.map(x=>x[i]));
   }
   if(idx(q.target)&&q.wall.some(x=>x[7]===0))put(g,'prism_reduction',q.wall.map(x=>x[7]===0?+(x[2]<q.target):null));
 }
 async function bind(d,doc,z,{unwrap,inflate,hash}){
    z.spatial={};
    shearChanges(z.wall,z.references);
    const records=d.flow_studies||{};
    let total=0;
    for(const kind of ['quality','inspect','iso','traces']){
      const rec=records[kind];if(!rec)continue;
      try{
        requireThat(idx(rec.bytes)&&rec.bytes>0&&(total+=rec.bytes)<=90*1048576);
        const unit=await unwrap(rec),q=unit.payload,x=unit.registration;
        requireThat(unit.schema==='CFDLens.Spatial/1'&&q.kind===kind&&unit.request.task===kind&&
          x.source===doc.identity&&x.step===doc.step&&x.cellKind==='volume_storage_zero_based'&&
          idx(x.cells)&&x.cells>0&&x.cells<=2200000&&x.cells===doc.cells&&
          [z.wall,z.planes[0]].some(g=>g&&g.regionId===x.region)&&sha(x.registration));
        if(kind==='quality'){
          requireThat(Array.isArray(q.planes)&&q.planes.length<=8&&qualityKeys.every(k=>{
            const t=q.stats[k];return t&&idx(t.count)&&t.count<=x.cells&&idx(t.flagged)&&t.flagged<=t.count&&Array.isArray(t.worst);
          })&&q.cellSamples.length<=900&&q.cellSamples.every(v=>idx(v.cell)&&v.cell<x.cells&&v3(v.xyz)&&v.values.length===7&&v.values.every(u=>u===null||finite(u))));
          onWall(z.wall,unit,d.surface?.content_sha256);
          for(const g of z.planes)if(!g.lazy)onPlane(g,unit);
        }
        if(kind==='inspect'){
          requireThat(idx(q.target)&&q.target<x.cells&&q.target===unit.request.cell&&Array.isArray(q.cells)&&q.cells.length===q.adjacent+1&&q.cells.length<=1025&&q.cells[0].cell===q.target);
          const cells=new Set(q.cells.map(c=>c.cell));
          requireThat(cells.size===q.cells.length&&q.cells.every(c=>idx(c.cell)&&c.cell<x.cells&&v3(c.center)&&c.volume>0&&c.faces.length>=4&&c.faces.length<=1024&&
            c.faces.every(f=>idx(f.offset)&&f.vertices.length>=3&&f.vertices.length<=128&&f.vertices.every(v3))));
          for(const f of q.cells[0].faces)if(f.neighbour>=0){
            const b=q.cells.find(c=>c.cell===f.neighbour);
            requireThat(b&&b.faces.some(v=>v.offset===f.offset&&v.neighbour===q.target));
          }
        }
        if(kind==='traces'){
          let points=0;
          requireThat(Array.isArray(q.paths)&&q.paths.length<=384&&q.step>0&&q.maxSteps<=10000);
          for(const t of q.paths){
            requireThat(idx(t.count)&&t.count<=q.maxSteps+1&&(points+=t.count)<=91000&&t.points.length===t.count&&
             v3(t.seed)&&[1,-1].includes(t.sign)&&typeof t.reason==='string'&&t.reason.length<=64);
            let distance=0;
            for(let i=0;i<t.points.length;i++){
               const v=t.points[i],w=i?t.points[i-1]:t.seed;
               requireThat(v.length===8&&v.slice(0,5).every(finite)&&v.slice(5).every(t=>t===null||finite(t))&&idx(v[3])&&v[3]<x.cells&&v[4]>=0);
               const h=Math.hypot(v[0]-w[0],v[1]-w[1],v[2]-w[2]);
               requireThat(h<=(i?q.step:0)+1e-9);distance+=h;
            }
            requireThat(Math.abs(distance-t.length)<=1e-8*Math.max(distance,1));
          }
        }
        if(kind==='iso'){
          requireThat(idx(q.fullCount)&&idx(q.shown)&&q.shown<=775000&&q.shown<=q.fullCount&&q.field===unit.request.field&&
            finite(q.level)&&Math.abs(unit.request.iso-q.level)<=1e-12&&q.subset===(q.shown<q.fullCount)&&finite(q.area)&&q.area>=0);
          if(q.shown){
             const b=q.geometry;requireThat(b.encoding==='zlib+base64'&&b.bytes===40*q.shown&&sha(b.sha256));
             let pending=null,stamp=0;
             unit.loadMesh=async()=>{
                if(unit.mesh)return unit.mesh;
                if(pending)return pending;
                const ticket=stamp;
                pending=(async()=>{
                   const bytes=await inflate(b.data,b.bytes);requireThat(await hash(bytes)===b.sha256);
                   const f=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4),ids=new Uint32Array(f.buffer,f.byteOffset,f.length);
                   for(let i=0;i<f.length;i+=10){requireThat(ids[i]<x.cells);for(let k=1;k<=9;k++)requireThat(finite(f[i+k]))}
                   if(ticket===stamp)unit.mesh=f;
                   return f;
                })();
                try{return await pending}finally{if(ticket===stamp)pending=null}
             };
             unit.dispose=()=>{stamp++;pending=null;unit.mesh=null};
             delete q.geometry;
          }
        }
        z.spatial[kind]=unit;
      }catch(e){z.errors.push(kind+' · '+String(e.message).slice(0,145))}
    }
    const deferred=new Map();
    for(let i=0;i<z.planes.length;i++){
       const g=z.planes[i];if(!g.lazy){if(!z.spatial.quality)onPlane(g,null);continue}
       const load=g.load;
       g.load=async()=>{const saved=await load();onPlane(saved,z.spatial?.quality);return saved};
       deferred.set(g.key,g);
    }
    z.dropDerived=(use=new Set())=>{
       for(let i=0;i<z.planes.length;i++){
          const g=z.planes[i];if(use.has(g.key)||g.lazy)continue;
          g.smooth=null;g.mesh=null;
          const old=deferred.get(g.key);
          if(old&&!Object.keys(g.f).some(k=>k.startsWith('external_')))z.planes[i]=old;
       }
       if(!use.size){z.spatial.iso?.dispose?.();if(z.wall){z.wall.mesh=null;z.wall.smooth=null}}
    };
    if(d.spatial_parent)z.operation=d.spatial_operation||null;
 }
 const api={meta,qualityKeys,bind,onPlane,onWall,compression,shearChanges};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDFlightData=api;
})(globalThis);
