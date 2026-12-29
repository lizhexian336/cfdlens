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
  async function report(d){
    check(d?.schema==='FoamLab.Result/1'&&d.version==='0.10.0'&&hex(d.run_id,32)&&hex(d.project_id,32)&&hex(d.build,16),'report');
    if(d.first_review)check(d.first_review.run_id===d.run_id&&d.first_review.project_id===d.project_id,'source');
    const surf=d.surface?.available===true,rc=d.volume_frame?.receipt,ar=d.aero_review;
    const provider={'STAR-CCM+':'star','OpenFOAM':'foam','VTK 体网格':'vtk'}[d.kind];
    check(typeof provider==='string'&&(!ar||provider==='star'&&ar.schema==='FoamLab.ExternalFlow/2'),'report');
    const id=rc?.source??d.surface?.sha256??ar?.source,step=rc?.step??d.surface?.step??ar?.step;
    const evidenceOnly=!surf&&!rc&&!ar&&d.kind==='STAR-CCM+'&&d.schema==='FoamLab.Result/1'&&Array.isArray(d.evidence);
    check(evidenceOnly||hex(id)&&(!ar||(ar.source===id&&ar.step===step))&&(!d.scene_source_sha256||id===d.scene_source_sha256),'source');
    const doc={family:'JSON',name:String(d.name||'FoamLab').slice(0,105),step,identity:id,
      alpha:number(ar?.alpha_deg)?ar.alpha_deg:null,mach:number(ar?.mach)?ar.mach:null,speed:number(ar?.speed)?ar.speed:null,
      cells:index(ar?.cells)?ar.cells:null,matched:null,mass:number(ar?.mass_fraction)&&ar.mass_fraction>=0?ar.mass_fraction:null,cache:{}};
    let verifiedPlane=null,verifiedWall=null;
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
    const data=await report(parse(buf));data.fileDigest=fileDigest;return data;
  }
  root.CFDInput=Object.freeze({sample,open,report,pairGeometry,unit,validate,integrate,logInput,isLog});
})(globalThis);

