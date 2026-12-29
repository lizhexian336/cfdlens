/* CFDLens: local file adapter. A digest checks internal consistency, never authorship. */
'use strict';
(function(root){
  const {history,parseCSV,check,summarize}=root.CFDReview;
  const obs=typeof module!=='undefined'&&module.exports?require('./observations.js'):root.CFDObservations;
  const number=v=>Number.isFinite(v)&&Math.abs(v)<1e60;
  const index=v=>Number.isSafeInteger(v)&&v>=0;
  const hex=(v,n=64)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
  const vec=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(number);
  const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',v)),n=>n.toString(16).padStart(2,'0')).join('');
  const parse=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
  async function inflate(t,n,sha){
    check(index(n)&&n>0&&n<=70*1048576&&typeof t==='string'&&t.length<=94*1048576,'size');
    check(typeof DecompressionStream==='function'&&typeof crypto?.subtle?.digest==='function','browser');
    const s=atob(t),b=new Uint8Array(s.length);
    for(let i=0;i<b.length;i++)b[i]=s.charCodeAt(i);
    if(sha!==undefined)check(hex(sha)&&await hash(b)===sha,'digest');
    const out=new Uint8Array(n),reader=new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    let pos=0;
    try{
      while(true){
        const {value,done}=await reader.read();if(done)break;
        check(pos+value.length<=n,'size');out.set(value,pos);pos+=value.length;
      }
    }finally{reader.cancel().catch(()=>{});}
    check(pos===n,'digest');return out;
  }
  const fieldKeys=['cp','pressure','lift_density','drag_density','yplus','speed','mach','shear','density','temperature','p_kinematic','u','v','w','p_abs','wall_distance','stream_velocity'];
  const unit={cp:'',pressure:'Pa',lift_density:'N/m²',drag_density:'N/m²',yplus:'',speed:'m/s',mach:'',shear:'Pa',
      density:'kg/m³',temperature:'K',p_kinematic:'m²/s²',u:'m/s',v:'m/s',w:'m/s',p_abs:'Pa',wall_distance:'m',stream_velocity:'m/s'};
  // Area of the polygon vector, using the first vertex as a local origin.
  function wallAreas(v,p){
    return p.map(face=>{
      const o=v[face[0]];let x=0,y=0,z=0;
      for(let i=2;i<face.length;i++){
        const a=v[face[i-1]],b=v[face[i]];
        const ax=a[0]-o[0],ay=a[1]-o[1],az=a[2]-o[2],bx=b[0]-o[0],by=b[1]-o[1],bz=b[2]-o[2];
        x+=ay*bz-az*by;y+=az*bx-ax*bz;z+=ax*by-ay*bx;
      }
      const area=Math.hypot(x,y,z)*.5;check(number(area)&&area>0,'mesh');return area;
    });
  }
  function integrate(a,key,start=0,stop=a.p.length){
    check(['lift_density','drag_density'].includes(key)&&a.area&&a.f[key]&&index(start)&&index(stop)&&start<stop&&stop<=a.area.length,'mesh');
    let sum=0,c=0;
    for(let i=start;i<stop;i++){
      const x=a.area[i]*a.f[key][i]-c,t=sum+x;
      c=(t-sum)-x;sum=t;
    }
    check(number(sum),'mesh');
    return sum;
  }
  function validate(a,wall){
    const n=a.p?.length,d=wall?3:2;
    check(Array.isArray(a.p)&&n&&n<=60000&&Array.isArray(a.v)&&a.v.length>2&&a.v.length<=235000&&
      a.v.every(p=>vec(p,d))&&Array.isArray(a.ids)&&a.ids.length===n&&a.ids.every(index),'mesh');
    let nodes=0;
    for(const p of a.p){
      check(Array.isArray(p)&&p.length>=3&&p.length<=256&&p.every(k=>index(k)&&k<a.v.length),'mesh');
      nodes+=p.length;check(nodes<=1200000,'size');
    }
    const keys=Object.keys(a.f);
    check(keys.length&&keys.every(k=>fieldKeys.includes(k)&&vec(a.f[k],n)),'mesh');
    check(typeof a.kind==='string'&&a.kind.length<=72,'mesh');
    if(wall){
      check(Array.isArray(a.groups)&&a.groups.length<=160,'mesh');
      let cursor=0;
      for(const g of a.groups){
        check(Array.isArray(g)&&typeof g[0]==='string'&&g[0].length<260&&g[1]===cursor&&index(g[2])&&g[2]>0,'mesh');cursor+=g[2];
      }
      check(cursor===n,'mesh');
      a.area=wallAreas(a.v,a.p);
      for(const k of ['lift_density','drag_density']){
        if(a.f[k]&&a.loads?.[k]!=null){
          const force=integrate(a,k);
          check(number(a.loads[k])&&Math.abs(force-a.loads[k])<1e-7*Math.max(1,Math.abs(force)),'history');
        }
      }
    }else{
      check(['x','y','z','n'].includes(a.axis)&&number(a.pos)&&Array.isArray(a.axes)&&a.axes.length===2&&
        a.axes.every(s=>typeof s==='string'&&s.length<50)&&[a.origin,a.u,a.w,a.normal].every(v=>vec(v,3)),'mesh');
      if(!(vec(a.focus,4)&&a.focus[0]<a.focus[2]&&a.focus[1]<a.focus[3]))a.focus=null;
    }
    return a;
  }
  function pairGeometry(a,b,wall){
    const keys=wall?['kind','ids','v','p','groups']:['kind','ids','v','p','axis','pos','normal','origin','u','w','axes'];
    for(const k of keys)check(JSON.stringify(a[k])===JSON.stringify(b[k]),'pair');
    const f={};
    for(const k of Object.keys(a.f))if(Object.hasOwn(b.f,k))f[k]=b.f[k].map((x,i)=>x-a.f[k][i]);
    return validate({...a,f,loads:null,delta:true},wall);
  }
  async function sample(record,section){
    const x=record.maps[section];
    if(!x.bytes&&x.file){
      check(/^(?:car|a40m20|a60m20)-(?:wall|cut)\.js$/.test(x.file),'mesh');
      if(!x.loading)x.loading=new Promise((ok,no)=>{
        const script=document.createElement('script');
        script.onload=()=>ok();script.onerror=()=>{x.loading=null;no(Error('offline'))};
        script.src=x.file+'?v=030';document.head.append(script);
      });
      await x.loading;
    }
    const b=await inflate(x.bytes,x.size);
    check(hex(x.hash)&&await hash(b)===x.hash,'digest');
    return validate(parse(b),section==='wall');
  }
  function adapt(plane,wall){
    const g=plane,fields={};
    for(const k of fieldKeys)if(g.fields[k]){
      const unitText=g.fields[k].unit;
      check(unitText===(unit[k]||'1')||k==='p_kinematic'&&unitText==='m²/s²','mesh');
      fields[k]=g.fields[k].values;
    }
    const data={p:wall?g.faces:g.cells,v:g.vertices,ids:wall?g.face_ids:g.cell_ids,f:fields,kind:wall?g.face_id_kind:g.cell_id_kind};
    check(g.interpolated===false&&data.p?.length===(wall?g.face_count:g.cell_count)&&g.vertex_count===g.vertices?.length&&g.coordinate_unit==='m','mesh');
    if(wall){
      data.groups=g.groups.map(k=>[k.name,k.start,k.count]);
      data.loads={};
      for(const k of ['lift_density','drag_density'])if(number(g.fields[k]?.area_integral_N))data.loads[k]=g.fields[k].area_integral_N;
    }else Object.assign(data,{axis:g.axis,axes:g.axes,pos:g.coord_m,normal:g.plane_normal,origin:g.plane_origin,u:g.basis_u,w:g.basis_v,focus:g.focus_bounds});
    return validate(data,wall);
  }
  function signals(d,r){
    if(!r)return null;
    check(typeof r.cl?.series==='string'&&r.cl.series&&typeof r.cd?.series==='string'&&r.cd.series,'history');
    check(Array.isArray(r.residuals)&&r.residuals.length<=24&&Array.isArray(d.curves)&&d.curves.length<=4096,'history');
    const curves=[r.cl.series,r.cd.series,...r.residuals.map(v=>v.key)].map(key=>{
      const c=d.curves.filter(v=>v.key===key);
      check(c.length===1&&c[0].unit===''&&Array.isArray(c[0].points),'history');return c[0].points;
    });
    check(curves[0].length<=100000&&curves.every(c=>c.length===curves[0].length)&&new Set(curves).size===curves.length,'history');
    const rows=curves[0].map((p,i)=>{
      check(curves.every(c=>vec(c[i],2)&&c[i][0]===p[0]),'steps');
      return [p[0],...curves.map(c=>c[i][1])];
    });
    const h=history(r.residuals.map(v=>v.label),rows),s=summarize(h);
    const near=(a,b)=>number(a)&&number(b)&&Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(a),Math.abs(b));
    check(s.end===r.step&&near(s.cl.mean,r.cl.mean)&&near(s.cd.mean,r.cd.mean)&&
      r.residuals.every((z,i)=>near(z.window?.peak,s.residuals[i].peak)),'history');
    return h;
  }
  // Optional STAR settings use their own digest and the raw archive identity.
  // Filter before giving any field to the engineering worksheet.
  async function meshSettings(d,id){
    const m=d.mesh_controls,wire=d.mesh_controls_wire;
    check(m?.schema==='CFDLens.MeshArchive/1'&&hex(m.source)&&m.source===d.desktop_source&&(!id||id===m.source)&&
      Array.isArray(d.evidence)&&d.evidence.some(v=>v?.sha256===m.source&&/\.sim$/i.test(v.path)),'source');
    check(typeof wire==='string'&&wire.length<65536&&hex(d.mesh_controls_sha256)&&
      await hash(new TextEncoder().encode(wire))===d.mesh_controls_sha256,'digest');
    const equal=(x,y,n=0)=>n<12&&(x===y||x&&y&&typeof x==='object'&&typeof y==='object'&&
      Array.isArray(x)===Array.isArray(y)&&Object.keys(x).length===Object.keys(y).length&&
      Object.keys(x).every(k=>Object.hasOwn(y,k)&&equal(x[k],y[k],n+1)));
    check(equal(JSON.parse(wire),m),'digest');
    const units={base:'m',h1:'m',H:'m',N:'1',mode:'',control:'',r:'1',ratio:'1',stretch:'1',surfaceGrowth:'1',volumeGrowth:'1',
      L:'m',V:'m/s',Ma:'1',rho:'kg/m³',mu:'Pa·s',T:'K',Tt:'K',P:'Pa',Pg:'Pa',Pref:'Pa',cells:'1',R:'J/(kg·K)',gamma:'1',Re:'1',muRef:'Pa·s',TRef:'K',S:'K'};
    const values={};
    check(['ok','missing','partial','ambiguous','unsupported'].includes(m.state)&&index(m.operations)&&
      (m.operation===null||index(m.operation))&&[m.dirty,m.custom].every(v=>v===null||typeof v==='boolean')&&
      Array.isArray(m.notes)&&m.notes.length<100,'mesh');
    for(const [k,v]of Object.entries(m.values)){
      if(!Object.hasOwn(units,k))continue;
      check(v.unit===units[k]&&index(v.record)&&v.record>0&&typeof v.field==='string'&&/^[A-Za-z0-9._]{1,140}$/.test(v.field),'mesh');
      const x=v.value;
      if(k==='mode')check(['geometric','tanh'].includes(x),'mesh');
      else if(k==='control')check(['wall','stretch','ratio'].includes(x),'mesh');
      else check(number(x)&&(x>0||k==='Pg'||k==='Pref'&&x===0)&&(!['N','cells'].includes(k)||index(x)),'mesh');
      const row={value:x,unit:v.unit,record:v.record,field:v.field,origin:v.derived?'derived':'native'};
      if(v.derived&&v.inputs)row.inputs=Object.fromEntries(Object.entries(v.inputs).filter(([k,x])=>/^[a-zA-Z0-9_]{1,26}$/.test(k)&&number(x)));
      values[k]=row;
    }
    if(values.h1)check(values.control?.value==='wall'&&values.h1.field==='PrismWallThickness.Value','mesh');
    if(values.r)check(values.control?.value==='stretch'&&values.mode?.value==='geometric'&&values.r.field==='PrismLayerStretching.Stretching','mesh');
    if(values.stretch)check(values.control?.value==='stretch'&&values.mode?.value==='tanh','mesh');
    if(values.ratio)check(values.control?.value==='ratio','mesh');
    if(values.Pg&&values.Pref&&values.P)check(Math.abs(values.Pg.value+values.Pref.value-values.P.value)<1e-6*Math.max(1,values.P.value),'mesh');
    return {state:m.state,digest:d.mesh_controls_sha256,source:m.source,operation:m.operation,operations:m.operations,
      dirty:m.dirty,custom:m.custom,values,notes:m.notes.filter(x=>typeof x==='string'&&/^[a-z_]{1,55}$/.test(x))};
  }
  function linkFlow(doc,ar,g){
    if(!ar&&!doc.mesh)return;
    const m=doc.mesh??={state:'legacy',source:doc.identity,values:{},notes:[]},v=m.values;
    function link(k,x,unit,field,origin='archive'){
      if(!number(x)||x<=0)return;
      if(v[k]){
        if(Math.abs(x-v[k].value)>1e-4*Math.max(x,v[k].value))m.notes.push('conflicting_'+k);
      }else v[k]={value:x,unit,field,origin};
    }
    if(ar){
      link('cells',ar.cells,'1','aero_review.cells');
      link('V',ar.speed,'m/s','aero_review.speed');
      link('Ma',ar.mach,'1','aero_review.mach');
      link('rho',ar.rho,'kg/m³','aero_review.rho');
      link('P',ar.pressure,'Pa','aero_review.pressure');
      link('T',ar.T,'K','aero_review.T');
      link('R',ar.gas?.R_J_kg_K,'J/(kg·K)','aero_review.gas.R');
      link('gamma',ar.gas?.gamma,'1','aero_review.gas.gamma');
      if(ar.mu?.method==='constant')link('mu',ar.mu.mu_Pas,'Pa·s','aero_review.mu');
      if(ar.mu?.method==='sutherland'){
        link('muRef',ar.mu.mu_ref_Pas,'Pa·s','aero_review.mu.mu_ref_Pas');
        link('TRef',ar.mu.T0_K,'K','aero_review.mu.T0_K');
        link('S',ar.mu.S_K,'K','aero_review.mu.S_K');
      }
    }
    m.fixed=doc.ref?.mode==='fixed_density'||!!(v.rho&&v.V&&!v.Ma&&!v.T&&!v.R);
    if(g?.ids?.length)m.faces=g.ids.length;
    if(g?.f.yplus&&doc.wallY){
      const ys=Float64Array.from(g.f.yplus).sort(),bins=[0,0,0,0,0];
      for(const y of ys)bins[y<=1?0:y<=5?1:y<=30?2:y<=100?3:4]++;
      const quant=p=>ys[Math.max(0,Math.ceil(p*ys.length)-1)];
      if(ys[0]>=0)m.wall={count:ys.length,areaMean:doc.wallY.areaMean,min:ys[0],max:ys.at(-1),median:quant(.5),p95:quant(.95),
        bins,step:doc.step,fieldDigest:doc.fieldDigest,face:doc.wallY.face,index:doc.wallY.index};
      else m.notes.push('invalid_yplus');
    }
    // Surface groups have already been checked for contiguous, nonoverlapping
    // coverage. Keep the original face IDs for inspection in the field viewer.
    if(g?.groups?.length){
      m.groups=g.groups.map(([raw,start,count],index)=>{
        const name=String(raw).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,100);
        const group={name,count,start,index};
        if(!m.wall||count<1)return group;
        const field=g.f.yplus,ordered=new Float64Array(count);
        let peak=start,area=0,weighted=0;
        for(let i=start;i<start+count;i++){
          const y=field[i];ordered[i-start]=y;
          if(y>field[peak])peak=i;
          const a=g.area?.[i];
          if(a>0){area+=a;weighted+=y*a}
        }
        ordered.sort();
        group.wall={min:ordered[0],max:ordered.at(-1),median:ordered[Math.ceil(count*.5)-1],p95:ordered[Math.ceil(count*.95)-1],
          areaMean:area?weighted/area:null,index:peak,face:g.ids[peak]};
        return group;
      });
    }
  }
  async function report(d){
    check(d?.schema==='FoamLab.Result/1'&&d.version==='0.10.0'&&hex(d.run_id,32)&&hex(d.project_id,32)&&hex(d.build,16),'report');
    if(d.first_review)check(d.first_review.run_id===d.run_id&&d.first_review.project_id===d.project_id,'source');
    const surf=d.surface?.available===true,rc=d.volume_frame?.receipt,ar=d.aero_review;
    const provider={'STAR-CCM+':'star','OpenFOAM':'foam','VTK 体网格':'vtk'}[d.kind];
    check(typeof provider==='string'&&(!ar||provider==='star'&&ar.schema==='FoamLab.ExternalFlow/2'),'report');
    const id=rc?.source??d.surface?.sha256??ar?.source,step=rc?.step??d.surface?.step??ar?.step;
    const noFrame=!surf&&!rc&&!ar&&d.volume_frame==null&&d.volume_frame_blob==null&&d.surface_blob==null&&Array.isArray(d.evidence);
    const catalogOnly=noFrame&&d.first_review?.run_id===d.run_id&&d.volume?.schema==='FoamLab.VolumeCatalog/1'&&
      d.volume.provider===provider&&Array.isArray(d.volume.sets)&&d.volume.sets.length<=512;
    const checkPath=path=>d.evidence.some(v=>v?.path===path&&hex(v.sha256));
    const partialFoam=catalogOnly&&provider==='foam'&&checkPath('system/controlDict')&&
      ['system/fvSolution','system/fvSchemes','constant/polyMesh/boundary'].some(checkPath)&&
      (!!d.first_review.snapshot_note||!!d.field_rejection||!!d.plane_reason);
    const partialVtk=catalogOnly&&provider==='vtk'&&hex(d.desktop_source)&&d.evidence.some(v=>v?.sha256===d.desktop_source)&&
      d.volume.sets.some(v=>v.sha256===d.desktop_source&&index(v.volume_cell_count)&&v.volume_cell_count>0);
    const evidenceOnly=noFrame&&(d.kind==='STAR-CCM+'||partialFoam||partialVtk);
    check(evidenceOnly||hex(id)&&(!ar||(ar.source===id&&ar.step===step))&&(!d.scene_source_sha256||id===d.scene_source_sha256),'source');
    const doc={family:'JSON',name:String(d.name||'FoamLab').slice(0,105),step,identity:id,
      alpha:number(ar?.alpha_deg)?ar.alpha_deg:null,mach:number(ar?.mach)?ar.mach:null,speed:number(ar?.speed)?ar.speed:null,
      cells:index(ar?.cells)?ar.cells:null,matched:null,mass:number(ar?.mass_fraction)&&ar.mass_fraction>=0?ar.mass_fraction:null,cache:{}};
    let verifiedPlane=null,verifiedWall=null;
    if(partialFoam||partialVtk){
      doc.noFrame={canRetry:d.volume.sets.length>0,kind:provider};
      // File evidence remains useful even if the optional plane could not
      // be registered. Never treat a missing capture as a verified cut.
      const counts=(d.metrics||[]).filter(r=>r?.key==='indexed_cells');
      if(partialFoam&&counts.length===1&&index(counts[0].value))doc.cells=counts[0].value;
      if(partialVtk)doc.identity=d.desktop_source;
    }
    if(provider==='star'&&d.mesh_controls!=null){
      try{
        doc.mesh=await meshSettings(d,id);
        if(evidenceOnly){
          check(Object.keys(doc.mesh.values).length>0&&d.evidence.length&&d.evidence.every(v=>!/^star-(?:run|export)\.json$/.test(v.path)),'source');
          doc.meshOnly=true;doc.identity=doc.mesh.source;
          doc.cells=doc.mesh.values.cells?.value??null;
          doc.mach=doc.mesh.values.Ma?.value??null;
        }
      }catch(e){
        if(evidenceOnly)throw e;
        doc.mesh={state:'unverified',source:id,values:{},notes:['mesh_unverified']};
      }
    }
    const h=signals(d,ar);if(h)Object.assign(doc,h);
    if(rc){
      const fr=d.volume_frame;
      const m=d.volume?.sets?.find(x=>x.id===rc.selection);
      check(m&&m.region===rc.region&&(m.step??null)===(rc.step??null)&&provider===d.volume.provider&&provider===rc.provider&&rc.source===m.sha256&&rc.source===id&&fr.run_id===d.run_id&&fr.project_id===d.project_id&&
        index(rc.plane_bytes)&&index(rc.skin_bytes)&&hex(fr.packed_sha256),'source');
      const raw=await inflate(d.volume_frame_blob,rc.plane_bytes+rc.skin_bytes,fr.packed_sha256);
      const section=raw.subarray(0,rc.plane_bytes);
      check(await hash(section)===rc.plane_sha256&&(!rc.skin_bytes||await hash(raw.subarray(rc.plane_bytes))===rc.skin_sha256),'digest');
      const p=parse(section);
      check((p.time_name??null)===(rc.time_name??null)&&(m.time_name??null)===(rc.time_name??null),'source');
      if(rc.axis==='n'){
        const v=rc.normal;
        check(vec(v,3)&&Math.hypot(...v)>0&&vec(p.plane_normal,3)&&v.every((x,i)=>Math.abs(x/Math.hypot(...v)-p.plane_normal[i])<1e-7),'source');
      }else check(rc.normal==null,'source');
      check(p.volume_cell_count===m.volume_cell_count&&p.source_cell_count===fr.original_cells&&p.sha256===id&&p.step===rc.step&&p.axis===rc.axis&&p.coord_m===rc.coord&&p.region===m.region&&p.selection===rc.selection,'source');
      verifiedPlane=p;doc.cache.cut=adapt(p,false);if(!doc.cells&&index(p.volume_cell_count))doc.cells=p.volume_cell_count;
    }
    if(surf){
      const m=d.surface;
      check(m.sha256===id&&m.step===step&&hex(m.content_sha256),'source');
      const raw=await inflate(d.surface_blob,m.bytes);
      check(await hash(raw)===m.content_sha256,'digest');
      const s=parse(raw);
      check(s.sha256===id&&s.step===step&&s.face_count===m.face_count,'source');
      check(s.face_id_kind===m.face_id_kind,'source');
      verifiedWall=s;doc.cache.wall=adapt(s,true);
      const t=ar?.pressure_screen;
      if(t&&s.fields.cp&&number(t.gate)&&t.gate>0){
        const cp=s.fields.cp.values,peak=cp.reduce((a,b)=>Math.max(a,b),-Infinity),i=cp.indexOf(peak);
        const point=t.locations?.find(p=>p.index===i&&p.face===s.face_ids[i]);
        check(t.source===id&&t.step===step&&t.faces===s.face_count&&number(t.maximum)&&Math.abs(peak-t.maximum)<1e-8&&
          t.above_gate===cp.filter(v=>v>t.gate).length,'history');
        doc.pressure={maximum:peak,gate:t.gate,above_gate:t.above_gate,faces:cp.length,face:s.face_ids[i],owner:index(point?.owner?.cell)?point.owner.cell:null};
      }
    }
    check(evidenceOnly||h||doc.cache.cut||doc.cache.wall,'report');
    if(Array.isArray(ar?.items)&&ar.items.length===20&&ar.items.every(t=>t&&typeof t.id==='string'&&['PASS','FAIL','MISSING'].includes(t.status))&&new Set(ar.items.map(t=>t.id)).size===20)
      doc.checks=Object.fromEntries(ar.items.map(t=>[t.id,t.status]));
    let profileOk=false;
    if(d.wall_profiles&&typeof d.wall_profile_wire==='string'&&d.wall_profile_wire.length<=2097152&&
       hex(d.wall_profile_status?.sha256)&&await hash(new TextEncoder().encode(d.wall_profile_wire))===d.wall_profile_status.sha256){
      const same=(x,y,n=0)=>n<32&&(x===y||!!x&&!!y&&typeof x==='object'&&typeof y==='object'&&
        Array.isArray(x)===Array.isArray(y)&&Object.keys(x).length===Object.keys(y).length&&
        Object.keys(x).every(k=>Object.hasOwn(y,k)&&same(x[k],y[k],n+1)));
      try{profileOk=same(JSON.parse(d.wall_profile_wire),d.wall_profiles)}catch{}
    }
    const verified=obs.audit(d,ar,doc,verifiedPlane,verifiedWall,integrate);
    linkFlow(verified,ar,verified.cache.wall);
    if(!profileOk&&d.wall_profiles&&verified.pressure){
      delete verified.pressure.local;verified.probeIncomplete=true;
    }
    return verified;
  }
  const LOG_LIMIT=12*1048576;
  function isLog(name){
    return !/\.(csv|json)$/i.test(name)&&/^(log(?:\..+)?|.+\.(?:log|txt)(?:\.gz)?)$/i.test(name);
  }
  async function readLog(bytes){
    check(bytes?.length&&bytes.length<=LOG_LIMIT,'size');
    if(bytes[0]===0x1f&&bytes[1]===0x8b){
      check(typeof DecompressionStream==='function','browser');
      const decoder=new TextDecoder('utf-8',{fatal:true});
      const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
      const chunks=[];let total=0;
      try{
        while(true){
          const {done,value}=await reader.read();if(done)break;
          total+=value.byteLength;check(total<=LOG_LIMIT,'size');
          chunks.push(decoder.decode(value,{stream:true}));
        }
        chunks.push(decoder.decode());
      }catch(e){if(e.message==='size')throw e;throw Error('foamFormat')}
      finally{reader.cancel().catch(()=>{})}
      return chunks.join('');
    }
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  }
  async function logInput(bytes){
    const parser=typeof module!=='undefined'&&module.exports?require('./foam-log.js'):root.CFDFoamLog;
    const text=await readLog(bytes);
    return parser.parse(text);
  }
  async function open(file){
    check(file&&file.size>0&&file.size<=96*1048576,'size');
    if(isLog(file.name)){
      check(file.size<=12*1048576,'size');
      const logData=new Uint8Array(await file.arrayBuffer());
      return {name:file.name.slice(0,105),family:'OpenFOAM',fileDigest:await hash(logData),foamLog:await logInput(logData)};
    }
    const isCSV=/\.csv$/i.test(file.name);
    check(isCSV||/\.json$/i.test(file.name),'format');
    if(isCSV){
      check(file.size<=12*1048576,'size');
      const buf=new Uint8Array(await file.arrayBuffer()),h=parseCSV(new TextDecoder('utf-8',{fatal:true}).decode(buf));
      return {...h,fileDigest:await hash(buf),family:'CSV',name:file.name.slice(0,105),matched:null,step:h.values.at(-1)[0]};
    }
    const buf=new Uint8Array(await file.arrayBuffer()),fileDigest=await hash(buf);
    const obj=parse(buf);
    if(obj?.schema==='CFDLens.MeshDesign/1'&&root.CFDMeshReport)
      return {family:'worksheet',worksheet:root.CFDMeshReport.restore(obj)};
    const data=await report(obj);data.fileDigest=fileDigest;return data;
  }
  root.CFDInput=Object.freeze({sample,open,report,pairGeometry,unit,validate,integrate,logInput,isLog});
})(globalThis);

