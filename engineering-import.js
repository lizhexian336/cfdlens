/* Local, declarative import. No evaluation of case content and no path discovery from a report. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const D=node?require('./engineering-data.js'):root.CFDEngineeringData;
 const F=node?require('./foam-log.js'):root.CFDFoamLog;
 const {finite,object,normalize,source,empty}=D;
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const formula=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/;
 function number(s){
    if(typeof s==='number')return finite(s)?s:null;
    const t=String(s??'').trim();
    if(!t)return null;
    if(/^[+-]?(?:infinity|inf|nan)$/i.test(t))return t;
    check(t.length<=64&&formula.test(t)&&finite(Number(t))&&(+t!==0||!/[1-9]/.test(t.split(/[eE]/)[0])),'Invalid number · '+t.slice(0,65));
    return Number(t);
 }
 function cells(line){
   let field='',quotes=false,out=[];
   for(let j=0;j<line.length;j++){
      const c=line[j];
      if(c==='"'){if(quotes&&line[j+1]==='"'){field+='"';j++}else quotes=!quotes}
      else if(!quotes&&(c===','||c==='\t'||c===';')){out.push(field.trim());field=''}
      else field+=c;
   }
   check(!quotes,'Incomplete quoted row');out.push(field.trim());return out;
 }
 function parse(text){
    check(typeof text==='string'&&text.length<16*1024**2,'Text import too large');
    const rows=text.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n|\r/);
    check(rows.length>=2&&rows.length<=100001,'Expected 1–100000 complete rows');
    const header=cells(rows.shift()).map(x=>x.toLowerCase().trim());
    check(header.length>=2&&header.length<=96&&new Set(header).size===header.length&&
       header.every(x=>x.length&&x.length<=130&&!['__proto__','constructor','prototype'].includes(x)),'Missing or repeated column');
    check(rows.length*header.length<=2000000,'Column budget exceeded');
    return {header,rows:rows.map((r,i)=>{
       check(r.length<=4096,'Oversize row '+(i+2));
       const t=cells(r);check(t.length===header.length,'Column count at row '+(i+2));return t;
    })};
 }
 function key(headers,...names){const ids=headers.map((x,i)=>names.includes(x)?i:-1).filter(i=>i>=0);check(ids.length<2,'Ambiguous duplicate column meaning');return ids[0]??-1}
 function sections(k,table,meta){
    const {header,rows}=table,q=empty(meta);
    const station=key(header,'station','section','测站','截面'),side=key(header,'side','surface','branch','翼面'),
     xc=key(header,'x/c','xc','x_c','x_over_c'),pos=key(header,'x_m'),le=key(header,'le_m','x_le_m'),te=key(header,'te_m','x_te_m'),
     cp=key(header,'cp','压力系数'),negative=key(header,'-cp','minus_cp','−cp'),index=key(header,'iteration','step'),time=key(header,'time_s','physical_time_s'),
     identity=key(header,'sampling_id','identity'),machSource=key(header,'mach_source'),pressureKind=key(header,'pressure_kind'),
     gamma=key(header,'gamma'),cd=key(header,'cd'),cl=key(header,'cl');
    check(station>=0&&side>=0&&(xc>=0||pos>=0&&le>=0&&te>=0)&&(cp>=0||negative>=0),'Need station, side, x/c or X, LE and TE, and Cp');
    const map=new Map();
    const channels=[['mach',['ma','mach']],['pressure',['pressure_pa','p_pa']],['density',['density_kg_m3','rho_kg_m3']],
      ['cf',['cf']],['normalMach',['normal_mach','ma_n']],['faceIds',['face_id']]].map(([k,t])=>[k,key(header,...t)]);
    const scalar=(r,i)=>i<0?null:number(r[i]);
    const same=(a,b,label)=>check(a===b,'Inconsistent '+label+' within a snapshot');
    const coordinate=xc>=0?'x':'x_m';
    for(const r of rows){
      const iteration=scalar(r,index),seconds=scalar(r,time);
      const name=r[station],short=r[side].toLowerCase(),wall=/^(upper|u|上翼面|上)$/.test(short)?'upper':/^(lower|l|下翼面|下)$/.test(short)?'lower':'';
      check(wall&&name,'No explicit station / side');
      const saveKey=JSON.stringify([iteration,seconds]);
      if(!map.has(saveKey))map.set(saveKey,{identity:r[identity]||null,step:iteration,time:seconds,cl:scalar(r,cl),cd:scalar(r,cd),profiles:new Map()});
      check(map.size<=128,'Too many saved states');
      const group=map.get(saveKey),id=JSON.stringify([name,wall]);
      same(group.identity,r[identity]||null,'identity');same(group.cl,scalar(r,cl),'CL');same(group.cd,scalar(r,cd),'CD');
      if(!group.profiles.has(id)){
        const z={station:name,side:wall,[coordinate]:[],cp:[],machSource:r[machSource]||'unknown',pressureKind:r[pressureKind]||null,gamma:scalar(r,gamma)};
        if(xc<0){z.le_m=scalar(r,le);z.te_m=scalar(r,te)}
        for(const [k,j]of channels)if(j>=0)z[k]=[];
        group.profiles.set(id,z);
      }
      const v=group.profiles.get(id);
      same(v.machSource,r[machSource]||'unknown','Mach location');
      same(v.pressureKind,r[pressureKind]||null,'pressure reference');
      same(v.gamma,scalar(r,gamma),'gamma');
      if(xc<0){same(v.le_m,scalar(r,le),'leading edge');same(v.te_m,scalar(r,te),'trailing edge')}
      const x=number(r[xc<0?pos:xc]),value=cp>=0?number(r[cp]):number(r[negative]);
      check(finite(x)&&finite(value),'Incomplete x/c or pressure coefficient');
      if(cp>=0&&negative>=0)check(D.near(value,-number(r[negative]))&&finite(number(r[negative])),'Cp sign conflict');
      v[coordinate].push(x);v.cp.push(cp<0?-value:value);
      for(const [k,j]of channels)if(j>=0)v[k].push(number(r[j]));
    }
    const stages=[...map.values()].map(({profiles,...r})=>({...r,signals:[...profiles.values()]}));
    q.model.regime=time>=0?'unsteady':index>=0?'steady':'unknown';
    q.trace.push({operation:'split-ordinate',x_basis:coordinate,sign:cp>=0?'physical Cp':'Cp = −raw',units:'Pa, kg/m³, m, s'});
    if(stages.length>1){
       const label=time>=0?'time':'step';
       check(stages.every(t=>finite(t[label])),'Invalid time key');
       stages.sort((a,b)=>a[label]-b[label]);
       q.trace.push({operation:'sort explicitly by '+label,frames:stages.length});
    }
    q.signals=stages.at(-1).signals;
    q.snapshots=stages;
    return normalize(q);
 }
 function csv(text,name='monitors.csv',hash=null,options={}){
    const table=parse(text),{header,rows}=table,meta=source('CSV','csv',name,null,hash);
    if(header.some(t=>['x/c','x_c','xc','x_over_c','x_m'].includes(t))&&header.some(t=>['cp','minus_cp','-cp','−cp','压力系数'].includes(t)))
       return sections(name,table,meta);
    const d=empty(meta),h={equations:[]};
    const columns={iteration:['iteration','iter','step','迭代步'],time:['time_s','physical_time_s','时间_s'],cl:['cl','升力系数','总体升力系数'],
      cd:['cd','阻力系数','总体阻力系数'],cdp:['cdp','cd_p','cd_pressure','压力阻力系数','总体压力阻力系数'],
      cdf:['cdf','cd_f','cd_shear','摩擦阻力系数','总体摩擦阻力系数'],cm:['cm','俯仰力矩系数'],ld:['ld','cl/cd','升阻比']};
    const used=new Set();
    for(const [keyName,aliases]of Object.entries(columns)){
      const k=key(header,...aliases);
      if(k>=0){h[keyName]=rows.map(r=>number(r[k]));used.add(k)}
    }
    check((h.iteration||h.time)&&h.cd,'Need iteration or time_s and CD');
    for(const [i,v]of header.entries()){
       if(used.has(i))continue;
       const m=/^(res|normalized|linear):(.+)$/.exec(v);
       if(m)h.equations.push({name:m[2],kind:m[1]==='res'?'unknown':m[1],values:rows.map(r=>number(r[i]))});
       else check(['clp','clf'].includes(v),'Unrecognized force column '+v);
    }
    h.index=h.time?'time':'iteration';
    d.model.regime=h.time?'unsteady':options.regime||'unknown';
    const labels=h[h.index];
    if(options.sort){
       check(labels.every(finite)&&new Set(labels).size===labels.length,'Cannot sort duplicate or invalid labels');
       const order=Array.from(labels.keys()).sort((a,b)=>labels[a]-labels[b]);
       for(const k in columns)if(h[k])h[k]=order.map(i=>h[k][i]);
       for(const x of h.equations)x.values=order.map(i=>x.values[i]);
       d.trace.push({operation:'stable sort by '+h.index,rows:labels.length,originalRows:order.map(x=>x+2)});
    }
    d.history=h;d.trace.push({operation:'CSV',columns:header,units:'coefficients dimensionless; time_s in s; iterations are labels'});
    if(h.index==='time')d.review.windowKind='time';
    if(finite(options.residualLimit))d.review.residualLimit=options.residualLimit;
    return normalize(d);
 }
 function openFoam(text,name='log.solver',checksum=null){
   const original=F.parse(text),seg=original.segments.at(-1);
   const d=empty(source('OpenFOAM','openfoam',name,seg?.version?String(seg.version):null,checksum));
   d.model.regime=seg?.mode==='steady'?'steady':seg?.mode==='transient'?'unsteady':'unknown';
   d.model.id=seg?.solver||null;
   d.trace.push({operation:'OpenFOAM last registered run only',segments:original.segments.map(t=>[t.startLine,t.endLine,t.firstLabel,t.lastLabel,t.mode])});
   if(!seg)return normalize(d);
   if(seg.mode==='mesh'||seg.solver==='checkMesh'){
     const ok=seg.mesh.ok,failed=seg.mesh.failed,terminal=failed||ok;
     if(Number.isInteger(seg.mesh.cells)&&seg.mesh.cells>0)d.mesh.cells=seg.mesh.cells;
     d.mesh.quality={tested:!!terminal&&!!seg.endMarker&&seg.endMarker>terminal.line&&!seg.events?.fatal&&!seg.events?.fatalIO,
      failedChecks:failed?.count??(ok?0:null),warningCount:seg.mesh.details.filter(v=>v.count>0).length,
      warnings:seg.mesh.details.slice(0,40),line:terminal?.line??null,ambiguous:!!(ok&&failed),source:'checkMesh'};
     d.trace.push({operation:'OpenFOAM mesh inspection',version:'mesh-adapter/1.1',startLine:seg.startLine,endLine:seg.endLine,
       note:'Mesh status applies only to this logged check. Time tokens identify a mesh instance, not a physical-time force window.'});
     return normalize(d);
   }
   const blocks=[];let b=null,header=false;
   const lines=text.split(/\r?\n/);
   for(let i=Math.max(0,seg.startLine-1);i<Math.min(lines.length,seg.endLine);i++){
     const t=lines[i].trim(),newTime=/^Time\s*=\s*(\S+)$/.exec(t);
     if(newTime){b={label:number(newTime[1]),line:i+1};blocks.push(b);header=false;continue}
     if(!b)continue;
     if(/^ExecutionTime\s*=/.test(t)){b.complete=true;continue}
     if(/^Coefficient\s+Total\s+Pressure\s+Viscous\s+Internal\s*$/i.test(t)){header=true;continue}
     if(/^(?:Time|End|forceCoeffs|Writing|application)\b/i.test(t)){header=false;continue}
     if(!header)continue;
     const row=/^(Cd|Cl):\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s*$/i.exec(t);
     if(!row)continue;
     const k=row[1].toLowerCase();
     if(b[k])b.ambiguous=true;
     b[k]=row.slice(2).map(number);
   }
   const usable=blocks.filter(x=>x.complete);
   if(usable.length&&usable.every(t=>!t.ambiguous&&t.cd&&t.cl&&[...t.cd,...t.cl,t.label].every(finite))){
     const which=d.model.regime==='unsteady'?'time':'iteration';
     const data={index:which,[which]:usable.map(t=>t.label),cd:usable.map(t=>t.cd[0]),cl:usable.map(t=>t.cl[0]),equations:[]};
     if(usable.every(t=>t.cd[3]===0)){data.cdp=usable.map(t=>t.cd[1]);data.cdf=usable.map(t=>t.cd[2])}
     d.history=data;
     d.trace.push({operation:'forceCoeffs: explicitly named total, pressure and viscous columns. Nonzero internal excludes two-term attribution.',
       firstLine:usable[0].line,lastLine:usable.at(-1).line,complete:usable.length,omitted:blocks.length-usable.length});
   }
   return normalize(d);
 }
 async function input(text,filename,hash,options={}){
   const beginning=text?.replace(/^\uFEFF/,'').trimStart()||'';
   if(beginning.startsWith('{')){
     const raw=JSON.parse(beginning);
     if(raw?.schema===D.version)return normalize(raw);
     if(raw?.schema==='CFDLens.EngineeringEvidence/1')return normalize(raw.engineering);
     check(raw?.schema==='FoamLab.Result/1','Unsupported JSON schema');
     const doc=await root.CFDInput.report(raw);
     return doc.engineering||D.fromRecord(doc,raw);
   }
   if(/\blog\.|\.log$|^log$/i.test(filename)||/^\/\*[-*]|^OpenFOAM\b/.test(beginning))return openFoam(text,filename,hash);
   return csv(text,filename,hash,options);
 }
 const api={input,csv,openFoam,parse};
 if(node)module.exports=api;else root.CFDEngineeringImport=api;
})(globalThis);
