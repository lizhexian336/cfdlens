/* CFDLens: local file adapter. A digest checks internal consistency, never authorship. */
'use strict';
(function(root){
  const {history,parseCSV,check,summarize}=root.CFDReview;
  const obs=typeof module!=='undefined'&&module.exports?require('./observations.js'):root.CFDObservations;
  const feedback=typeof module!=='undefined'&&module.exports?require('./wall-feedback.js'):root.CFDWallFeedback;
  const postData=typeof module!=='undefined'&&module.exports?require('./post-data.js'):root.CFDPostData;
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
  // Recheck the native monitor inventory even on records without a resolved
  // surface. A valid archive window does not certify an integrated load.
  async function monitorHistory(d,id,step){
    const m=d.monitor_review,wire=d.monitor_review_wire,proof=d.monitor_review_sha256;
    const ok=v=>check(v,'history'),pos=v=>index(v)&&v>0;
    const same=(x,y,n=0)=>n<16&&(x===y||!!x&&!!y&&typeof x==='object'&&typeof y==='object'&&
      Array.isArray(x)===Array.isArray(y)&&Object.keys(x).length===Object.keys(y).length&&
      Object.keys(x).every(k=>Object.hasOwn(y,k)&&same(x[k],y[k],n+1)));
    const text=(x,n)=>typeof x==='string'&&x.length<=n;
    check(m?.schema==='CFDLens.MonitorAudit/1'&&hex(m.source)&&m.source===d.desktop_source&&
      (!id||id===m.source)&&index(m.step)&&(step==null||m.step===step)&&Array.isArray(d.evidence)&&
      d.evidence.some(v=>v?.sha256===m.source&&/\.sim$/i.test(v.path)),'source');
    check(text(wire,2097152)&&hex(proof)&&await hash(new TextEncoder().encode(wire))===proof&&same(JSON.parse(wire),m),'digest');
    const iter=d.metrics.filter(t=>t.key==='iteration');
    ok(iter.length===1&&iter[0].value===m.step);
    const states=['absent','excluded','representation_unverified','unpaired','paired'];
    ok(states.includes(m.state)&&index(m.count)&&Array.isArray(m.inventory)&&m.inventory.length<=32&&
      m.inventory.length<=m.count&&index(m.available)&&index(m.max_samples)&&Array.isArray(m.rows)&&
      m.rows.length<=6000&&text(m.reason,300)&&text(m.recovery,400)&&same(m.columns,['step','cl','cd','cm','cdp','cdf']));
    const reg=new Map();
    for(const t of m.inventory){
      ok(t&&pos(t.id)&&!reg.has(t.id)&&index(t.report)&&text(t.name,160)&&text(t.report_name,160)&&
        index(t.samples)&&t.samples<=6000&&[...states,'component','observed','projection'].includes(t.status)&&
        (!t.samples||index(t.start)&&index(t.end)&&t.end>=t.start&&t.total>=t.samples&&number(t.last))&&
        (!t.reason||text(t.reason,350))&&(!t.recovery||text(t.recovery,400)));
      if(states.slice(0,4).includes(t.status))ok(t.reason&&t.recovery);
      reg.set(t.id,t);
    }
    const summary={state:m.state,time:m.time==='steady'?'steady':'unknown',step:m.step,
      source:m.source,digest:proof,count:m.count,available:m.available,maxSamples:m.max_samples,
      paired:m.rows.length,reason:m.reason,recovery:m.recovery,inventory:m.inventory.map(t=>({
        id:t.id,report:t.report,name:t.name,reportName:t.report_name,status:t.status,
        samples:t.samples,total:t.total,start:t.start,end:t.end,last:t.last,reason:t.reason,recovery:t.recovery
      }))};
    if(m.state!=='paired'){
      ok(!m.rows.length&&m.reason&&m.recovery&&!m.inventory.some(t=>t.status==='paired'));
      return {summary};
    }
    const n=m.rows.length,roles=m.roles,entries=m.columns.slice(1).filter(k=>Object.hasOwn(roles,k)).map(k=>[k,roles[k]]);
    ok(entries.length===Object.keys(roles).length);
    ok(summary.time==='steady'&&pos(m.iterator)&&m.models?.length>0&&m.models.every(pos)&&m.count===reg.size&&
       pos(roles.cl)&&pos(roles.cd)&&entries.length===new Set(Object.values(roles)).size&&
       n>0&&m.rows[0][0]===m.start&&m.end===m.step&&m.rows.at(-1)[0]===m.step&&
       m.rows.every((r,i)=>Array.isArray(r)&&r.length===6&&index(r[0])&&r[0]===m.start+i&&
        r.slice(1).every((v,j)=>roles[m.columns[j+1]]?number(v):v===null)));
    const curves=d.curves;
    ok(Array.isArray(curves)&&curves.length<=4096);
    const byKey=new Map();
    for(const c of curves)byKey.set(c.key,byKey.has(c.key)?null:c);
    const axes={},parts=t=>t.mesh.sides.map(x=>x.boundary_id).sort((x,y)=>x-y);
    const anchor=reg.get(roles.cl),refs=anchor.reference_values;
    ok(vec(m.flow.direction,3)&&Math.abs(Math.hypot(...m.flow.direction)-1)<1e-8&&pos(m.flow.lab));
    for(const [k,i] of entries){
      const t=reg.get(i),p=t?.mesh,c=byKey.get(t?.curve),z=c?.projection,col=m.columns.indexOf(k);
      ok(col>0&&t?.role===k&&t.status==='paired'&&t.overall===true&&t.coefficient===true&&
        t.kind===(k==='cm'?'MomentCoefficientReport':'ForceCoefficientReport')&&t.samples===n&&
        t.start===m.start&&t.end===m.end&&t.last===m.rows.at(-1)[col]&&
        t.component===({cl:2,cd:2,cm:2,cdp:1,cdf:0})[k]&&t.lab===m.flow.lab&&
        vec(t.axis,3)&&Math.abs(Math.hypot(...t.axis)-1)<1e-8);
      ok(p&&p.kind===t.representation_type&&p.reference===t.reference&&pos(p.manager)&&pos(p.reference)&&
        pos(p.representation)&&pos(p.cells)&&text(p.name,160)&&text(p.target_name,160)&&
        (p.kind==='LatestMeshProxyRepresentation'?pos(p.source)&&p.reference!==p.representation:
         p.kind==='FvRepresentation'&&p.reference===p.representation)&&
        p.representation===anchor.mesh.representation&&p.cells===anchor.mesh.cells&&p.manager===anchor.mesh.manager&&
        p.sides.length>0&&p.sides.length<=4096&&new Set(parts(t)).size===p.sides.length&&
        same(parts(t),t.selected)&&same(t.selected,anchor.selected));
      for(const key of ['area_m2','velocity_m_s','density_kg_m3','pressure_Pa']){
        ok(number(refs[key])&&(key==='pressure_Pa'||refs[key]>0)&&t.reference_values[key]===refs[key]);
      }
      if(k==='cm')ok(number(t.reference_values.radius_m)&&t.reference_values.radius_m>0&&vec(t.reference_values.origin_m,3));
      ok(c?.group==='aero'&&c.unit===''&&z?.monitor_id===i&&z.report_id===t.report&&z.report_type===t.kind&&
         z.monitor_name===t.name&&z.report_name===t.report_name&&z.representation_id===p.representation&&
         z.save_sha256===m.source&&z.system==='LabCoordinateSystem'&&z.coordinate_system_id===t.lab&&
         z.force_option===t.component&&same(z.axis,t.axis)&&same(z.reference,t.reference_values)&&
         z.parts.length===p.sides.length&&z.samples===n&&z.iteration_first===t.start&&z.iteration_last===t.end&&
         c.points.length===n&&c.points.every((pt,j)=>vec(pt,2)&&pt[0]===m.rows[j][0]&&pt[1]===m.rows[j][col]));
      const sides=new Map(z.parts.map(x=>[x.boundary_id,x]));
      for(const b of p.sides){
        const side=sides.get(b.boundary_id);
        ok(side&&['boundary_id','region_id','fv_boundary_id','face_count'].every(f=>pos(b[f])&&side[f]===b[f])&&
          pos(b.fv_region_id)&&pos(b.continuum_id)&&text(b.name,160)&&side.name===b.name);
      }
      axes[k]=t.axis;
    }
    const f=m.flow.direction,close=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))<1e-6;
    ok(close(f,axes.cd)&&['cdp','cdf'].every(k=>!axes[k]||close(axes[k],axes.cd)));
    if(m.axis_check==='flow_cross_pitch'){
      const p=axes.cm;
      ok(p&&Math.abs(f.reduce((s,x,i)=>s+x*p[i],0))<1e-6&&close(axes.cl,
        f.map((x,i)=>f[(i+1)%3]*p[(i+2)%3]-f[(i+2)%3]*p[(i+1)%3])));
    }else ok(m.axis_check==='xy'&&Math.abs(f[2])<1e-6&&close(axes.cl,[-f[1],f[0],0]));
    summary.mesh=anchor.mesh;
    summary.series=entries.map(([k,i])=>({key:k,id:i,report:reg.get(i).report,name:reg.get(i).name,
      last:reg.get(i).last,curve:reg.get(i).curve,axis:axes[k]}));
    Object.assign(summary,{start:m.start,end:m.end,axisCheck:m.axis_check,reference:refs,flow:f});
    // Independent of projection checks, verify the raw residual arrays and
    // their own automatic normalization. Missing channels stay missing.
    const inv=d.residual_inventory,labels=new Set(),residuals=[],dropped=[];
    const valid=inv?.source===m.source&&inv.step===m.step&&Array.isArray(inv.rows)&&inv.rows.length<=32;
    if(!valid||inv.expected_count!==inv.rows.length||!inv.rows.length)dropped.push('inventory');
    for(const u of valid?inv.rows:[]){
      const key='residual_'+u.id,c=byKey.get(key),raw=byKey.get('raw_'+u.id);
      const name=[u.name,u.description].find(x=>typeof x==='string'&&/^[A-Za-z][A-Za-z_0-9.\- ]{0,54}$/.test(x))||'Equation_'+u.id;
      if(!pos(u.id)||u.source!==m.source||u.step!==m.step||!u.enabled||u.accepted!==true||u.kind!=='automatic'||
         u.option!==1||!number(u.factor)||u.factor<=0||u.samples!==n||c?.points?.length!==n||raw?.points?.length!==n||
         c.unit!==''||raw.unit!==''||labels.has(name.toLowerCase())||residuals.length>=24||
         !c.points.every((p,j)=>vec(p,2)&&p[0]===m.rows[j][0]&&vec(raw.points[j],2)&&raw.points[j][0]===p[0]&&
              Math.abs(p[1]-raw.points[j][1]/u.factor)<=Math.max(1e-15,1e-10*Math.abs(p[1])))){
        dropped.push(key);continue;
      }
      labels.add(name.toLowerCase());residuals.push({name,key,factor:u.factor});
    }
    const h=history(residuals.map(r=>r.name),m.rows.map((r,i)=>[...r.slice(0,3),...residuals.map(e=>byKey.get(e.key).points[i][1])]));
    h.monitorProof={confirmed:!dropped.length,missing:dropped,lift:anchor.curve,drag:reg.get(roles.cd).curve,equations:residuals};
    h.components={};h.componentKeys={};
    for(const [k,key]of [['cm','CM'],['cdp','CDp'],['cdf','CDf']])if(roles[k]){
      h.components[key]=m.rows.map(row=>row[m.columns.indexOf(k)]);
      h.componentKeys[key]=reg.get(roles[k]).curve;
    }
    return {summary,h};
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
  // A mesh control is a design input, never a wall distance. Authenticate
  // the optional archive addendum separately from the already checked field.
  async function bindWall(d,s,doc){
    const g=doc.cache.wall;
    if(!g?.f?.yplus||!feedback)return;
    const y=s.fields.yplus,method=y.method==='owner_cells'?'owner_cells':y.derived?'derived':'export';
    const meta={method,enhancement:['missing','unavailable','unsupported','budget'].includes(d.wall_geometry_status)?d.wall_geometry_status:'legacy'};
    if(typeof d.wall_geometry_reason==='string'&&/^[a-z_]{1,60}$/.test(d.wall_geometry_reason))meta.reason=d.wall_geometry_reason;
    const state=d.wall_geometry;
    if(!state){
      if(d.wall_geometry_wire!=null||d.wall_geometry_sha256!=null||['source','yplus_closure','viscosity','unit','step','region','review'].includes(meta.reason))meta.rejected=true;
      feedback.bind(doc,g,meta);
      return;
    }
    try{
      const same=(a,b,depth=0)=>depth<9&&(a===b||a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&
        Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k],depth+1)));
      const wire=d.wall_geometry_wire;
      check(typeof wire==='string'&&wire.length<=512*1024&&hex(d.wall_geometry_sha256)&&await hash(new TextEncoder().encode(wire))===d.wall_geometry_sha256,'digest');
      const input={...state};
      if(input.profile){input.profile={...state.profile};delete input.profile.data}
      check(same(JSON.parse(wire),input),'digest');
      const matches=t=>t.source===doc.identity&&t.step===s.step&&t.region_id===s.region_id&&
        t.count===s.face_count&&t.surface_sha256===doc.fieldDigest;
      check(state.schema==='CFDLens.WallGeometry/1'&&matches(state)&&s.sha256===d.desktop_source&&
        ['ok','partial'].includes(state.state)&&index(state.matched)&&state.matched<=state.count&&
        Array.isArray(state.samples)&&state.samples.length<=g.groups.length*2,'source');
      const close=(a,b)=>number(a)&&number(b)&&Math.abs(a-b)<=Math.max(1e-12,1e-8*Math.max(Math.abs(a),Math.abs(b)));
      const positive=x=>number(x)&&x>0,validOwner=x=>index(x)&&(!doc.cells||x<doc.cells);
      const good=(k,x)=>k==='owner'?validOwner(x):x===null||positive(x)||k==='ustar_m_s'&&x===0;
      const keys=['owner','wall_distance_m','owner_density_kg_m3','ustar_m_s','mu_Pas'];
      function verify(t,i){
        for(const k of keys)check(good(k,t[k]),'source');
        const {ustar_m_s:u,owner_density_kg_m3:rho,wall_distance_m:h,mu_Pas:mu}=t;
        if(positive(mu)&&state.viscosity==='constant'&&doc.mesh.values.mu)check(close(mu,doc.mesh.values.mu.value),'source');
        const has=number(u)&&positive(h)&&positive(rho)&&positive(mu);
        if(method==='owner_cells')check(has,'source');
        if(has)check(close(u*rho*h/mu,g.f.yplus[i]),'history');
        return has;
      }
      if(state.profile){
        const z=state.profile;
        check(z.encoding==='zlib+base64'&&typeof z.data==='string'&&z.data.length<=17*1048576&&z.bytes<=12*1048576&&hex(z.sha256),'size');
        const raw=await inflate(z.data,z.bytes);check(await hash(raw)===z.sha256,'digest');
        const p=parse(raw);check(matches(p)&&keys.every(k=>Array.isArray(p[k])&&p[k].length===s.face_count),'source');
        let matched=0;const t={};
        for(let i=0;i<s.face_count;i++){for(const k of keys)t[k]=p[k][i];if(verify(t,i))matched++}
        check(matched===state.matched,'history');meta.profile=p;
      }
      const seen=new Set();
      for(const t of state.samples){
        const i=t.index,group=s.groups[t.group];
        check(group&&index(t.group)&&index(i)&&t.offset===i-group.start&&t.offset>=0&&t.offset<group.count&&
          t.boundary_id===group.boundary_id&&t.face===g.ids[i]&&t.yplus===g.f.yplus[i]&&
          ['peak','median'].includes(t.role)&&['prism','hexahedron','unverified','transition'].includes(t.shape),'source');
        const id=t.group+'-'+t.role;
        check(!seen.has(id),'source');seen.add(id);
        const q=doc.mesh.groups[t.group].wall;
        check(q&&(t.role==='peak'?q.index===i:q.median===t.yplus),'source');
        if(t.normal_height_m!=null)check(positive(t.normal_height_m)&&['prism','hexahedron'].includes(t.shape)&&t.status==='opposite_verified','source');
        if(t.centroid_normal_m!=null)check(positive(t.centroid_normal_m),'source');
        if(meta.profile)for(const k of keys)check(t[k]===meta.profile[k][i],'source');
        if(verify(t,i))check(close(t.reconstructed_yplus,t.yplus),'source');
      }
      Object.assign(meta,{samples:state.samples,enhancement:state.state,matched:state.matched,digest:d.wall_geometry_sha256});
    }catch{
      delete meta.profile;delete meta.samples;
      meta.rejected=true;meta.enhancement='rejected';
    }
    feedback.bind(doc,g,meta);
  }
  const savedInputs=new WeakMap();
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
    let nativeWindow;
    if(provider==='star'&&d.monitor_review!=null){
      try{
        const {summary,h}=await monitorHistory(d,id,step);
        // An independently qualified full-surface review keeps its own
        // direction conventions. Never substitute a second set of signals.
        if(!ar||h){
          doc.monitorHistory=summary;nativeWindow=h;
          doc.identity=summary.source;doc.step=summary.step;
          if(h&&!ar){
            doc.cells=summary.mesh.cells;
            if(!rc)doc.noFrame={canRetry:!!d.volume?.sets?.length,kind:'star',
              note:String(d.first_review?.snapshot_note||d.volume?.reason||'').slice(0,320)};
          }
        }
      }catch(e){
        if(!ar)doc.monitorHistory={state:'excluded',invalid:true,reason:'监视器清单、原始曲线、来源或摘要不一致，未使用该窗口。',
          recovery:'重新读取未改动的原始 SIM 或完整导出记录。',paired:0,inventory:[]};
      }
    }else if(provider==='star'&&!ar&&d.findings?.some(x=>x?.rule==='STAR.EXCLUDED')){
      const why=String(d.findings.find(x=>x.rule==='STAR.EXCLUDED').detail||'').slice(0,850);
      doc.monitorHistory={state:/网格表[征示]未核实/.test(why)?'representation_unverified':'excluded',
        legacy:true,reason:why,recovery:'请用更新后的桌面版重开旧记录或选择同一份原始 SIM，旧版 JSON 没有保存被隔离的数组。',paired:0,inventory:[]};
    }
    if(provider==='star'&&d.mesh_controls!=null){
      try{
        doc.mesh=await meshSettings(d,id);
        if(evidenceOnly){
          check(Object.keys(doc.mesh.values).length>0&&d.evidence.length&&d.evidence.every(v=>!/^star-(?:run|export)\.json$/.test(v.path)),'source');
          doc.meshOnly=!nativeWindow;doc.identity=doc.mesh.source;
          doc.cells=doc.mesh.values.cells?.value??null;
          doc.mach=doc.mesh.values.Ma?.value??null;
        }
      }catch(e){
        if(evidenceOnly&&!doc.monitorHistory)throw e;
        doc.mesh={state:'unverified',source:id,values:{},notes:['mesh_unverified']};
      }
    }
    const h=signals(d,ar)||nativeWindow;
    if(ar&&nativeWindow)check(h.values.length===nativeWindow.values.length&&
      h.values.every((r,i)=>r.slice(0,3).every((v,j)=>v===nativeWindow.values[i][j])),'history');
    if(h)Object.assign(doc,h);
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
      if(d.plane_origin){
        const o=d.plane_origin;
        check(o.kind==='verified_history'&&hex(o.record,32)&&hex(o.report_sha256)&&o.record!==d.run_id&&
          o.source===rc.source&&o.selection===rc.selection&&o.step===rc.step&&o.plane_sha256===rc.plane_sha256&&rc.mode==='archived','source');
        doc.planeOrigin={record:o.record,source:o.source,step:o.step,digest:o.plane_sha256};
      }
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
      if(s.display_only||m.display_only){
        check(s.display_only===true&&m.display_only===true&&!ar&&id===d.desktop_source&&
           d.evidence.some(v=>v?.sha256===id&&/\.sim$/i.test(v.path))&&s.location==='face'&&
           s.coverage===1&&s.face_count===s.expected_faces&&s.face_count===s.face_ids.length&&
           s.face_ids.every(index)&&new Set(s.face_ids).size===s.face_count&&s.region_id===m.region_id&&
           s.fv_region_id===m.fv_region_id&&s.region===m.region&&s.coordinate_system==='Laboratory XYZ'&&
           (!rc||rc.selection==='r'+s.region_id&&rc.region===s.region)&&
           Object.keys(s.fields).every(k=>['pressure','temperature','density','cp','yplus'].includes(k)),'source');
        if(s.fields.cp){
          const v=s.fields.cp,q=v.denominator_Pa,refs=doc.monitorHistory?.reference;
          check(v.method==='report_reference'&&v.derived===true&&number(q)&&q>0&&refs&&
               Math.abs(.5*refs.density_kg_m3*refs.velocity_m_s**2-q)<1e-10*q&&s.fields.pressure&&
               v.values.every((x,i)=>number(x)&&Math.abs(x-(s.fields.pressure.values[i]-refs.pressure_Pa)/q)<1e-10*Math.max(1,Math.abs(x))),'history');
        }
        if(s.fields.yplus)check(s.fields.yplus.derived===true&&s.fields.yplus.method==='owner_cells'&&s.fields.yplus.values.every(x=>number(x)&&x>=0),'source');
        doc.displayWall={scope:'original_faces',integrated:false,faces:s.face_count,groupCount:s.groups.length};
      }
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
    if(verified.monitorHistory?.state==='paired'&&!ar){
      if(verified.cache.cut)check(verifiedPlane.volume_cell_count===verified.monitorHistory.mesh.cells,'source');
      const ma=d.metrics.filter(v=>v.key==='mach');
      if(ma.length===1&&number(ma[0].value)&&ma[0].value>=0)verified.mach=ma[0].value;
    }
    linkFlow(verified,ar,verified.cache.wall);
    if(verifiedWall)await bindWall(d,verifiedWall,verified);
    if(!profileOk&&d.wall_profiles&&verified.pressure){
      delete verified.pressure.local;verified.probeIncomplete=true;
    }
    if(postData&&(verifiedPlane||verifiedWall)){
      verified.isGradient=hex(d.gradient_parent,32);
      verified.isCut=!!d.desktop_parent&&!verified.isGradient;
      if(rc&&d.surface?.available&&rc.surface_sha256!=null)check(rc.surface_sha256===d.surface.content_sha256,'digest');
      try{await postData.bind(d,verified,verifiedWall,verifiedPlane,{hash,inflate,adapt,parse})}
      catch(e){verified.postNote=String(e.message||'后处理字段不能定位').slice(0,180)}
    }
    if(provider==='star'&&d.engineering_native_wire){
      try{
        const wire=d.engineering_native_wire;
        check(typeof wire==='string'&&wire.length<262144&&await hash(new TextEncoder().encode(wire))===d.engineering_native_sha256,'digest');
        const z=JSON.parse(wire);
        check(z.schema==='CFDLens.NativeEvidence/1'&&z.solver==='STAR-CCM+'&&hex(z.source)&&
          z.source===d.desktop_source&&(!verified.identity||verified.identity===z.source)&&index(z.step)&&
          (verified.step==null||z.step===verified.step)&&d.evidence.some(f=>f.sha256===z.source&&/\.sim$/i.test(f.path))&&
          Array.isArray(z.expressions)&&z.expressions.length<=128&&z.expressions.every(f=>index(f.object)&&
             f.profile==='InitialPressureProfile'&&typeof f.definition==='string'&&f.definition.length<=512),'source');
        if(z.mesh)check(z.mesh.algorithm==='CFDLens.OrderedGrid/1'&&hex(z.mesh.id)&&z.mesh.step===z.step&&
            z.mesh.ordering==='volume_storage_zero_based'&&z.mesh.location==='cell'&&index(z.mesh.cells)&&z.mesh.cells>0&&
            (!verified.cells||z.mesh.cells===verified.cells),'mesh');
        verified.nativeEvidence=z;
      }catch{verified.nativeEvidenceRejected=true}
    }
    if(provider==='star'&&!verified.post&&!verifiedPlane&&d.plane?.available&&d.plane_blob&&postData){
      try{
        const proof=d.plane;
        check(proof.sha256===d.desktop_source&&proof.sha256===verified.identity&&proof.step===verified.step&&
          d.evidence.some(e=>e.sha256===proof.sha256&&e.path===proof.source)&&proof.encoding==='zlib+base64'&&
          hex(proof.content_sha256)&&index(proof.bytes)&&proof.bytes<=32*1048576,'source');
        const binary=await inflate(d.plane_blob,proof.bytes);
        check(await hash(binary)===proof.content_sha256,'digest');
        const z=parse(binary);
        check(z.schema==='FoamLab.FieldPlane/1'&&z.source==='REAL'&&z.location==='cell'&&z.sha256===verified.identity&&
          z.step===verified.step&&z.coordinate_system==='Laboratory XY, Z = 0'&&z.coverage===1&&z.cell_count===proof.cell_count&&
          z.cell_id_kind===proof.cell_id_kind&&z.vertex_count===proof.vertex_count&&index(z.region_id)&&
          z.topology.index_base===0&&z.topology.orientation==='CCW'&&new Set(z.cell_ids).size===z.cell_count,'mesh');
        let focus=z.wall_bounds;
        if(vec(focus,4)){
          const pad=.16*Math.max(focus[2]-focus[0],focus[3]-focus[1]);
          focus=[focus[0]-pad,focus[1]-pad,focus[2]+pad,focus[3]+pad];
        }
        const part={...z,axis:'z',coord_m:0,axes:['X','Y'],plane_origin:[0,0,0],plane_normal:[0,0,1],
          basis_u:[1,0,0],basis_v:[0,1,0],focus_bounds:focus};
        const g=adapt(part,false),area=g.p.map(loop=>{
          const p0=g.v[loop[0]];let twice=0;
          for(let i=1;i+1<loop.length;i++){
             const p1=g.v[loop[i]],p2=g.v[loop[i+1]];
             twice+=(p1[0]-p0[0])*(p2[1]-p0[1])-(p1[1]-p0[1])*(p2[0]-p0[0]);
          }
          check(number(twice)&&twice>0,'mesh');return .5*twice;
        });
        const sum=area.reduce((s,v)=>s+v,0);
        check(Math.abs(sum-z.topology.cell_area_sum_m2)<=sum*1e-8&&Math.abs(sum-z.topology.boundary_area_m2)<=sum*1e-8,'mesh');
        part.piece_areas=area;
        const fields={},r={};
        if(number(z.reference_pressure_Pa)&&z.reference_pressure_Pa===proof.reference_pressure_Pa&&g.f.pressure){
           r.Pref=z.reference_pressure_Pa;
           const pa=g.f.pressure.map(x=>x+r.Pref);
           if(pa.every(x=>number(x)&&x>0))fields.p_abs=pa;
        }
        if(g.f.density&&g.f.speed)fields.dynamic=g.f.density.map((x,i)=>.5*x*g.f.speed[i]**2);
        const layer=postData.layer(g,part,false,'2d-'+proof.content_sha256,{fields});
        layer.hash=proof.content_sha256;layer.planarSource=true;layer.label='XY · Z = 0 m · 2D';
        verified.cells=z.cell_count;verified.cache.cut=g;verified.planarSource=true;delete verified.noFrame;
        verified.post={wall:null,planes:[layer],references:r,spatial:{},native:true,errors:[],notes:{wall:'该存档是二维流体区，不能显示为三维实体。',stencil:'二维原始网格没有第三维邻居，不计算三维张量。'}};
      }catch(e){verified.postNote='二维原始场未通过网格或摘要检查 · '+String(e.message).slice(0,140)}
    }
    const engineering=typeof module!=='undefined'&&module.exports?require('./engineering-link.js'):root.CFDEngineeringLink;
    if(engineering)try{verified.engineering=engineering.attach(verified,d)}
    catch(e){verified.engineeringNote=String(e.message||'Incomplete engineering evidence').slice(0,200)}
    const polar=typeof module!=='undefined'&&module.exports?require('./polar-core.js'):root.CFDPolar;
    if(polar&&verified.identity){
       try{verified.polar=polar.collect(verified,d)}catch(e){verified.polarNote=String(e.message||'Missing reference inputs').slice(0,175)}
       if(d.polar_attachment)try{
          const b=d.polar_attachment;
          check(typeof b.text==='string'&&b.text.length<8*1024**2&&b.source===verified.identity&&
            hex(b.sha256)&&await hash(new TextEncoder().encode(b.text))===b.sha256,'digest');
          const group=JSON.parse(b.text);
          check(group.schema==='CFDLens.PolarSet/1'&&Array.isArray(group.points)&&group.points.length<=100&&Array.isArray(group.tunnel)&&group.tunnel.length<=4096,'format');
          const original=group.points.find(v=>v.source===verified.identity&&v.step===verified.step);
          if(original&&verified.polar?.eligible&&verified.polar.mesh===original.mesh&&hex(original.layout)&&
             ['cl','cd','angle'].every(k=>number(original[k])&&Math.abs(original[k]-verified.polar[k])<1e-12))verified.polar.layout=original.layout;
          verified.polarSet=group;
       }catch(e){verified.polarNote='附带工况表缺少证据或校验不符。请单独导入。'}
    }
    if(verified.identity&&d?.schema==='FoamLab.Result/1')savedInputs.set(verified,d);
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
      const buf=new Uint8Array(await file.arrayBuffer()),text=new TextDecoder('utf-8',{fatal:true}).decode(buf);
      if(feedback.isWallCSV(text))return feedback.readCSV(text,file.name,await hash(buf));
      const h=parseCSV(text);
      return {...h,fileDigest:await hash(buf),family:'CSV',name:file.name.slice(0,105),matched:null,step:h.values.at(-1)[0]};
    }
    const buf=new Uint8Array(await file.arrayBuffer()),fileDigest=await hash(buf);
    const obj=parse(buf);
    if(['CFDLens.EngineeringData/1','CFDLens.EngineeringEvidence/1'].includes(obj?.schema)&&root.CFDEngineeringData){
      const r=obj.schema==='CFDLens.EngineeringData/1'?obj:obj.engineering;
      return {family:'engineering',fileDigest,engineering:root.CFDEngineeringData.normalize(r)};
    }
    if(obj?.schema==='CFDLens.MeshDesign/1'&&root.CFDMeshReport)
      return {family:'worksheet',worksheet:root.CFDMeshReport.restore(obj)};
    const data=await report(obj);data.fileDigest=fileDigest;return data;
  }
  root.CFDInput=Object.freeze({sample,open,report,rawFor:doc=>savedInputs.get(doc)||null,pairGeometry,unit,validate,integrate,logInput,isLog});
})(globalThis);

