/* Solver-neutral evidence. An absent value, its unit and its provenance remain independent. */
'use strict';
(function(root){
 const version='CFDLens.EngineeringData/1',canonical=['COMPARABLE','CONDITIONALLY_COMPARABLE','NOT_COMPARABLE','INSUFFICIENT_EVIDENCE'];
 const finite=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e80;
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const own=(o,k)=>object(o)&&Object.hasOwn(o,k);
 const validId=s=>typeof s==='string'&&s.trim().length>0&&s.length<=220;
 const sha=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
 const demand=(ok,msg)=>{if(!ok)throw Error(msg)};
 const clampText=(v,n=120)=>typeof v==='string'?v.slice(0,n):null;
 function checkTree(x){
   let budget=3200000;
   const visit=(v,n)=>{
     demand(n<=32&&--budget>=0,'Record size or nesting exceeds limit');
     if(Array.isArray(v)){
       demand(v.length<=150000,'Column exceeds 150,000 entries');
       for(const t of v)visit(t,n+1);
     }else if(object(v)){
       const keys=Object.keys(v);
       demand(keys.length<=4096,'Too many fields');
       for(const k of keys){
         demand(k.length<=200&&!['prototype','__proto__','constructor'].includes(k),'Invalid field name');
         visit(v[k],n+1);
       }
     }else demand(v===null||typeof v==='number'||typeof v==='boolean'||typeof v==='string'&&v.length<=524288,'Unsupported record value');
   };
   visit(x,0);return x;
 }
 const dimensions={
  mach:'1',reynolds:'1',gamma:'1',cp:'1',cl:'1',cd:'1',cdf:'1',cdp:'1',yplus:'1',ratio:'1',rate:'1',
  length:'m',chord:'m',wallDistance:'m',height:'m',totalHeight:'m',center:'m',area:'m²',
  pressure:'Pa',gauge:'Pa',totalPressure:'Pa',datum:'Pa',dynamicPressure:'Pa',forcePressure:'Pa',
  temperature:'K',totalTemperature:'K',alpha:'rad',beta:'rad',rho:'kg/m³',speed:'m/s',velocity:'m/s',
  viscosity:'Pa·s',nu:'m²/s',R:'J/(kg·K)',massFlow:'kg/s',power:'W',time:'s'
 };
 const conversion={
  '1':{'1':1,'-':1,'dimensionless':1,'%':.01},m:{m:1,mm:.001,cm:.01,um:1e-6,'μm':1e-6,'µm':1e-6,in:.0254,ft:.3048},
  'm²':{'m²':1,'m^2':1,m2:1,'cm²':1e-4,'cm^2':1e-4,cm2:1e-4,'mm²':1e-6,'mm^2':1e-6,mm2:1e-6},
  'Pa':{Pa:1,kPa:1e3,MPa:1e6,bar:1e5},K:{K:1,'°C':1,'℃':1,degC:1},
  'm/s':{'m/s':1,'km/h':1/3.6,'ft/s':.3048},'kg/m³':{'kg/m³':1,'kg/m^3':1,'kg/m3':1,'g/cm³':1000},
  'rad':{rad:1,deg:Math.PI/180,'°':Math.PI/180},'Pa·s':{'Pa·s':1,'Pa-s':1,'Pa s':1,'mPa·s':.001},
  'm²/s':{'m²/s':1,'m^2/s':1,'m2/s':1,'mm²/s':1e-6},'J/(kg·K)':{'J/(kg·K)':1,'J/kg-K':1},
  'kg/s':{'kg/s':1,'g/s':.001,'kg/h':1/3600},W:{W:1,kW:1e3,MW:1e6},s:{s:1,ms:.001,'μs':1e-6}
 };
 function quantity(key,x){
    const unit=typeof x?.unit==='string'?x.unit.trim():null,v=x?.value,dim=dimensions[key];
    const from=clampText(x?.from,512);
    const out={value:v??null,unit,from,si:null,si_unit:dim||null,conversion:null,problem:null};
    if(!object(x)||v==null){out.problem='missing';return out}
    if(!finite(v)){out.problem='nonfinite';return out}
    if(!dim||typeof unit!=='string'||!Object.hasOwn(conversion[dim],unit)){out.problem='unit';return out}
    if(!from){out.problem='source';return out}
    const f=conversion[dim][unit],offset=dim==='K'&&unit!=='K'?273.15:0;
    const value=v*f+offset;
    if(!finite(value)){out.problem='overflow';return out}
    if((x.si!=null&&(!finite(x.si)||Math.abs(x.si-value)>Math.max(1e-15,Math.abs(value)*1e-10)))||
       x.si_unit!=null&&x.si_unit!==dim){out.problem='contradiction';return out}
    out.si=value;out.conversion={scale:f,offset,formula:'SI = value × scale + offset'};return out;
 }
 function at(o,path){
   for(const k of path.split('.')){
     if(!own(o,k))return undefined;
     o=o[k];
   }
   return o;
 }
 function measured(x){return finite(x?.si)?x.si:null}
 function val(d,key){return measured(d?.quantities?.[key])}
 function vector(v){return Array.isArray(v)&&v.length===3&&v.every(finite)&&Math.hypot(...v)>1e-14}
 function norm(v){if(!vector(v))return null;const m=Math.hypot(...v);return v.map(z=>z/m)}
 function dot(a,b){return a.reduce((s,x,i)=>s+x*b[i],0)}
 function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]}
 function near(a,b,rel=1e-6,absolute=1e-11){return finite(a)&&finite(b)&&Math.abs(a-b)<=Math.max(absolute,rel*Math.max(Math.abs(a),Math.abs(b)))}
 function source(solver,kind,id,release=null,checksum=null){
    return {solver:solver||'Unknown',kind,version:release||null,id:id||'local record',sha256:sha(checksum)?checksum:null};
 }
 function empty(meta){
   return {schema:version,source:meta,geometry:{id:null,extent:'unknown',frame:null},mesh:{id:null,cells:null,dimension:null},
     model:{id:null,regime:'unknown',compressible:null},boundaries:[],quantities:{},axes:{},reference:{},review:{},trace:[]};
 }
 function normalize(record){
   checkTree(record);
   demand(record?.schema===version&&object(record.source)&&validId(record.source.solver)&&validId(record.source.id),
     'Expected a CFDLens.EngineeringData/1 record with source provenance');
   demand(!record.source.sha256||sha(record.source.sha256),'Invalid source SHA-256');
   for(const k of ['model','geometry','mesh','quantities'])demand(object(record[k]),'Invalid '+k);
   for(const k of ['trace','boundaries'])demand(Array.isArray(record[k]),'Expected '+k+' list');
   for(const k of ['history','axes','review','comparison','reference','integrity','balance','thermal','benchmark','gridStudy'])if(record[k]!=null)demand(object(record[k]),'Invalid '+k);
   if(record.history){
     for(const k of ['time','iteration','cl','cd','cdp','cdf','cm','ld','segments'])if(record.history[k]!=null)demand(Array.isArray(record.history[k])&&record.history[k].length<=100000,'Invalid column '+k);
     const e=record.history.equations;
     if(e!=null)demand(Array.isArray(e)&&e.length<=64&&e.every(x=>object(x)&&validId(x.name)&&Array.isArray(x.values)&&x.values.length<=100000),'Invalid equation inventory');
   }
   for(const [k,n] of [['signals',64],['snapshots',128],['taps',40000],['locations',1024]]){
     if(record[k]!=null)demand(Array.isArray(record[k])&&record[k].length<=n&&record[k].every(object),'Invalid '+k);
   }
   const out={...record};
   for(const k of ['axes','reference','review','balance','integrity'])out[k]=record[k]||{};
   out.quantities=Object.fromEntries(Object.entries(record.quantities).map(([k,v])=>[k,quantity(k,v)]));
   for(const column of ['cd','cl','cdp','cdf','cm','ld','time','iteration']){
      if(record.history?.[column]?.some(x=>object(x)||Array.isArray(x)||typeof x==='boolean'))throw Error('Invalid sample in '+column);
   }
   out.trace=[...record.trace];
   if(!out.trace.some(t=>t?.operation==='si-v1'))out.trace.push({operation:'si-v1',method:'explicit conversion; missing values stay null'});
   return out;
 }
 function columnar(record,meta){
    const d=empty(meta),h={index:'iteration',iteration:record.values.map(r=>r[0]),cl:record.values.map(r=>r[1]),
      cd:record.values.map(r=>r[2]),equations:[]};
    const proof=record.monitorProof;
    for(const [j,name]of (record.equations||[]).entries()){
      const m=proof?.equations?.find(x=>x.name===name);
      h.equations.push({name,kind:m&&positive(m.factor)?'automatic':record.foam?'linear':'unknown',factor:m?.factor??null,
        values:record.values.map(r=>r[j+3])});
    }
    for(const key of ['CDp','CDf','CM','CLp','CLf'])if(Array.isArray(record.components?.[key]))h[key.toLowerCase()]=record.components[key];
    d.history=h;d.trace.push('Synchronized retained monitor columns; dimensionless coefficients, iteration index. No unreported normalization assumed.');
    return d;
 }
 const positive=n=>finite(n)&&n>0;
 function fromRecord(record,original=null){
   if(record?.schema===version)return normalize(record);
   if(record?.engineering?.schema===version)return normalize(record.engineering);
   const isFoam=!!(record?.foam||record?.foamLog),solver=record?.originalKind||(isFoam?'OpenFOAM':record?.family||'Unknown');
   const known=record?.identity||record?.fileDigest||record?.replay?.source;
   const kind=record?.family==='CSV'?'csv':isFoam?'openfoam':solver.includes('VTK')?'vtk':original?.schema==='FoamLab.Result/1'?'foamlab':'json';
   const named=record.name||record.run||solver;
   const m=source(solver,kind,named,null,known);
   const d=record?.values?columnar(record,m):empty(m);
   const add=(key,v,unit,from)=>{if(finite(v))d.quantities[key]={value:v,unit,from}};
   const ar=original?.aero_review;
   const a=record.monitorHistory,r=record.post?.references||{};
   const meta=original?.volume?.sets?.find(x=>x.sha256===known)||
     original?.volume?.sets?.find(x=>x.id===original?.volume_frame?.receipt?.selection);
   d.source.version=clampText(meta?.version||original?.metrics?.find(t=>t.key==='version')?.value||record?.foamLog?.version);
   d.model.regime=a?.time==='steady'||ar?.schema==='FoamLab.ExternalFlow/2'?'steady':'unknown';
   d.model.id=clampText(meta?.identity?.active_models?.join('+'),1500);
   d.model.compressible=ar?.family==='ideal_gas'?true:ar?.family==='constant_density'?false:null;
   d.geometry.frame=clampText(meta?.coordinate_system);
   d.geometry.id=clampText(original?.geometry_id||original?.geometry?.id);
   d.geometry.extent=['full','half','sector','2d'].includes(original?.geometry?.extent)?original.geometry.extent:'unknown';
   d.mesh={id:clampText(original?.mesh?.id||original?.mesh_sha256),cells:record.cells??meta?.volume_cell_count??null,dimension:meta?.volume_cell_count?3:null};
   d.boundaries=Object.entries(meta?.boundaries||{}).slice(0,2000).map(([key,b])=>({
      id:b.id??null,sourceKey:key,name:b.name??null,kind:b.type??null}));
   if(kind==='vtk')d.source.variant=/\.vtu$/i.test(named)||/^XML/.test(d.source.version||'')?'VTU':'VTK';
   add('alpha',record.alpha,'deg','external review');add('mach',record.mach,'1','archived case');
   for(const [key,name]of Object.entries({speed:'speed',rho:'rho',area:'area',forcePressure:'force_pressure',gamma:'gamma',R:'R',pressure:'P',
       gauge:'Pg',datum:'Pref',temperature:'T',length:'L',viscosity:'mu',mach:'Ma',reynolds:'Re'})){
     const x=finite(r[name])?r[name]:null;
     if(x!=null)add(key,x,dimensions[key],r.scale==='report'?'verified report / SI':'verified post fields / SI');
   }
   for(const [key,name]of Object.entries({length:'L',viscosity:'mu',mach:'Ma',pressure:'P',temperature:'T',gauge:'Pg',datum:'Pref',gamma:'gamma',R:'R',rho:'rho',speed:'V'})){
     const t=record.mesh?.values?.[name];
     if(!d.quantities[key]&&t)add(key,t.value,t.unit,'mesh-controls · '+t.field);
   }
   if(!d.quantities.speed)add('speed',record.speed,'m/s','record');
   if(a?.state==='paired'){
      d.axes={flow:a.flow,drag:a.series?.find(z=>z.key==='cd')?.axis,lift:a.series?.find(z=>z.key==='cl')?.axis,
         span:a.series?.find(z=>z.key==='cm')?.axis,convention:a.axisCheck==='xy'?'flow_xy':null};
      const ref=a.reference;
      if(ref){
        for(const [key,col]of [['speed','velocity_m_s'],['rho','density_kg_m3'],['area','area_m2'],['forcePressure','pressure_Pa']])
         add(key,ref[col],dimensions[key],'STAR coefficient report');
      }
      d.reference.reports=a.series;
      d.reference.components={};
      for(const k of ['cdp','cdf']){
         const item=original?.monitor_review?.inventory?.find(t=>t.role===k&&t.status==='paired');
         if(item?.reference_values)d.reference.components[k]=Object.fromEntries(
           [['speed','velocity_m_s'],['rho','density_kg_m3'],['area','area_m2']].map(([key,col])=>[key,{value:item.reference_values[col],unit:dimensions[key],from:'report #'+item.report}]));
      }
   }
   if(d.history){
      d.review={residualLimit:.001,windowKind:d.model.regime==='steady'?'steady':null};
      const proof=record.monitorProof;
      if(proof?.confirmed&&proof.equations?.length)d.review.requiredEquations=proof.equations.map(x=>x.name);
      d.integrity={monitorStep:d.history.iteration.at(-1),fieldStep:original?.volume_frame?.receipt?.step??original?.surface?.step??null};
   }
   if(record.balance?.inward!=null&&record.balance?.outward!=null){
      d.balance={mass:{unit:'kg/s',outward:[-record.balance.inward,record.balance.outward],limit:.001,
        storage:null,source:null,complete:false,notes:'Boundary comparison only'}};
   }
   if(record.foamLog){
     const seg=record.foamLog.segments||[];
     d.trace.push({operation:'solver-log',segments:seg.length,interpretation:'Separate inner linear solves'});
   }
   if(record.post?.wall?.groups)d.mesh.walls=record.post.wall.groups.map(g=>({name:g[0],start:g[1],count:g[2]}));
   if(original?.kind&&d.source.kind==='foamlab')d.trace.push({operation:'import',format:original.schema,version:original.version,identity:original.run_id});
   return normalize(d);
 }
 function compare(a,b,purpose='functional'){
   a=normalize(a);b=normalize(b);
   const blocks=[],unknown=[],different=[],matches=[];
   const note=(where,key,from,to)=>where.push({key,a:from??null,b:to??null});
   const same=(k,x,y,strict=true)=>{
     if(x==null||y==null||x==='unknown'||y==='unknown'||x===''||y==='')return note(unknown,k,x,y);
     return note((finite(x)&&finite(y)?near(x,y):x===y)?matches:strict?blocks:different,k,x,y);
   };
   if(purpose==='same_snapshot')same('source.sha256',a.source.sha256,b.source.sha256);
   else{
     same('geometry.id',a.geometry.id,b.geometry.id);
     same('geometry.frame',a.geometry.frame,b.geometry.frame);
     if(purpose==='cell'){
       same('mesh.id',a.mesh.id,b.mesh.id);
       same('ordering',a.mesh.ordering,b.mesh.ordering);
       same('location',a.mesh.location,b.mesh.location);
     }
     if(purpose==='residual'){
       const kinds=t=>t.history?.equations?.length?t.history.equations.map(x=>x.name+'='+x.kind+'@'+(x.factor??'?')).sort().join(','):null;
       const x=kinds(a),y=kinds(b);same('normalization',x,y);
       if(!x||!y||[x,y].some(t=>t?.includes('=unknown')||t?.includes('automatic@?')))note(unknown,'normalization_basis',x,y);
     }
     same('regime',a.model.regime,b.model.regime);
     same('model',a.model.id,b.model.id,false);
     same('compressibility',a.model.compressible,b.model.compressible,false);
     for(const key of ['mach','alpha','beta','reynolds']){
        const x=val(a,key),y=val(b,key);
        if(x!=null||y!=null||key==='alpha'||key==='mach')same(key,x,y,false);
     }
     if(['functional','attribution','coefficient'].includes(purpose)){
       same('scope',a.geometry.extent,b.geometry.extent,false);
       same('basis',a.reference.basis,b.reference.basis,false);
       for(const key of ['speed','rho','area'])same(key,val(a,key),val(b,key),true);
       for(const k of ['drag','lift']){
          const x=norm(a.axes?.[k]),y=norm(b.axes?.[k]);
          if(!x||!y)note(unknown,k,x,y);else note(dot(x,y)<1-1e-7?blocks:matches,k,x,y);
       }
       if(a.geometry.extent!==b.geometry.extent&&(!a.reference.basis||!b.reference.basis))
         note(blocks,'unresolved_scope',a.geometry.extent,b.geometry.extent);
     }
     if(a.mesh.id&&b.mesh.id&&purpose!=='cell')same('mesh.id',a.mesh.id,b.mesh.id,false);
   }
   const changed=different.map(t=>t.key),single=changed.length===1&&['mach','alpha','beta','reynolds'].includes(changed[0])&&
      !blocks.length&&!unknown.length&&!!a.mesh.id&&a.mesh.id===b.mesh.id&&val(a,'beta')!=null&&val(b,'beta')!=null&&
      val(a,'reynolds')!=null&&val(b,'reynolds')!=null;
   const status=blocks.length?canonical[2]:unknown.length?canonical[3]:different.length?canonical[1]:canonical[0];
   return {purpose,status,blocks,unknown,different,matches,attributionAllowed:single,
     variable:single?changed[0]:null,physicalEquivalence:false};
 }
 const providers=Object.freeze({'STAR-CCM+':'verified desktop SIM / export','OpenFOAM':'saved cases and logs',
   'CSV':'declared numeric columns','JSON':'EngineeringData/1','FoamLab':'Result/1','VTK/VTU':'archived field geometry',
   Fluent:'interface only',SU2:'interface only',DIMAXER:'interface only'});
 const api={version,finite,vector,norm,dot,cross,object,own,near,sha,checkTree,normalize,source,empty,measured,val,at,quantity,dimensions,compare,fromRecord,providers};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDEngineeringData=api;
})(globalThis);
