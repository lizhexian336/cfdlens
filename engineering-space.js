/* Immutable entity coordinates and field selections. Never bind by an ordinal alone. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const M=node?require('./post-math.js'):root.PostMath;
 const D=node?require('./engineering-data.js'):root.CFDEngineeringData;
 const {finite,sha}=D;
 const types={
  cp:{map:'wall',field:'cp',label:['Pressure rise / high Cp','壁面高压点'],check:'MESH.PEAK',effect:'检查停滞区、压力基准和离散误差。'},
  gradient:{map:'cut',field:'grad_p',label:['High |∇p|','高压力梯度'],check:'SHOCK.SINGLE',effect:'复核外流马赫数、密度、局部分辨率和截面方向。'},
  yplus:{map:'wall',field:'yplus',label:['Wall Y⁺','壁面 Y⁺'],check:'MESH.YPLUS',effect:'检查原面法向首层覆盖及实际相邻网格。'},
  shear:{map:'wall',field:'shear',label:['Wall shear peaks','高壁面剪应力'],check:'FORCE.FRICTION',effect:'检查原面面积、剪切力方向和近壁分辨率。'},
  drag:{map:'wall',field:'drag_density',label:['Signed local drag','局部阻力贡献'],check:'FORCE.PRESSURE',effect:'原面力密度乘以面积，贡献大不说明其导致了时间波动。'},
  reversal:{map:'wall',field:'cf',label:['Negative streamwise Cf','疑似分离区'],check:'SHOCK.COLOCATION',effect:'核对局部切向方向、反向流动和相邻流场梯度。'},
  hot:{map:'cut',field:'temperature',label:['Local temperature','局部高温'],check:'THERMAL.HOT',effect:'排除温标或能量源差异，再复核热点邻域。'},
  quality:{map:'cut',field:'cell_quality',label:['Mesh quality','网格质量风险'],check:'MESH.QUALITY',effect:'只显示带有经核验原始体单元键的质量数据。'}
 };
 function field(g,kind){
   const spec=types[kind];
   if(!spec||!g?.f)return null;
   if(kind==='quality'&&g.f.external_cell_quality)return 'external_cell_quality';
   return g.f[spec.field]?spec.field:null;
 }
 function entity(g,i){
   if(!g||!Number.isSafeInteger(i)||i<0||i>=g.p.length||!Number.isSafeInteger(g.ids[i]))return null;
   const patch=g.wall?g.groups.findIndex(t=>i>=t[1]&&i<t[1]+t[2]):-1;
   if(g.wall&&patch<0)return null;
   const w=g.wall?g.groups[patch]:null;
   const xyz=M.center(g,i);
   if(!xyz||!xyz.every(finite))return null;
   const body={index:i,id:g.ids[i],idType:g.kind,position:xyz,region:g.region||null,step:g.step,source:g.source,
      regionId:g.regionId??null,wall:g.wall,renderTriangle:null,externalRow:null};
   if(w)Object.assign(body,{boundary:w[0],boundaryId:g.extra?.groups?.[patch]?.boundary??g.boundaries?.[patch]??null,
     offset:i-w[1],owner:g.extra?.owners?.[i]??null,faceId:g.kind==='ProstarFaceId'?g.ids[i]:null,ownerKind:'volume_storage_zero_based'});
   else Object.assign(body,{piece:i,cell:g.ids[i],volumeCenter:g.extra?.centers?.[i]??null,plane:g.label});
   return body;
 }
 function valid(doc,g){
   return !!doc&&!!g&&!g.lazy&&sha(doc.identity)&&g.source===doc.identity&&g.step===doc.step&&Number.isInteger(g.step)&&
     g.wall===Boolean(g.groups)&&Array.isArray(g.ids)&&g.p?.length===g.ids.length;
 }
 function ranked(doc,kind,opts={}){
   const spec=types[kind];
   const g=spec?.map==='wall'?doc?.post?.wall:doc?.post?.planes?.[0];
   const key=field(g,kind);
   const none=reason=>({kind,locations:[],reason,available:false});
   if(!spec||!key)return none('缺少对应的逐面或逐格原始字段。');
   if(!valid(doc,g))return none('缺少同源、同一步的原始空间标识。');
   const values=g.f[key],candidates=[],set=new Set();
   if(!Array.isArray(values)||values.length!==g.p.length)return none('原始数据列宽与拓扑不一致。');
   for(let i=0;i<values.length;i++){
     if(!finite(values[i]))continue;
     const a=M.weight(g,i);
     if(kind==='drag'&&!(a>0))continue;
     if(!g.wall){if(set.has(g.ids[i]))continue;set.add(g.ids[i])}
     const value=kind==='drag'?a*values[i]:values[i];
     const mark=kind==='drag'?Math.abs(value):value;
     candidates.push({i,mark,value});
   }
   if(!candidates.length)return none('没有可核实的原始样本。');
   candidates.sort((a,b)=>b.mark-a.mark||a.i-b.i);
   const high=!['reversal','quality'].includes(kind);
   const preset=kind==='cp'?doc.pressure?.gate:kind==='reversal'?0:kind==='yplus'?1.2:null;
   const range=finite(opts.threshold)?opts.threshold:preset;
   const threshold=finite(range)?range:candidates[Math.floor((candidates.length-1)*(high?.005:.995))].mark;
   const policy=finite(opts.threshold)?'user':finite(preset)?(kind==='cp'?'archived':kind==='yplus'?'adjustable_trial':'signed_projection'):'rank_only';
   const flagged=candidates.filter(v=>high?v.mark>threshold:v.mark<threshold);
   if(!high)flagged.reverse();
   const limit=Math.max(1,Math.min(150,opts.max??40));
   const locations=[];
   for(const t of flagged.slice(0,limit)){
     const p=entity(g,t.i);if(!p)continue;
     locations.push({...p,kind,field:key,unit:kind==='drag'?'N':({cp:'1',grad_p:'Pa/m',yplus:'1',shear:'Pa',cf:'1',temperature:'K'})[key]||'1',
       value:t.value,original:values[t.i],area:M.weight(g,t.i),operator:kind==='drag'?'|value| >':high?'>':'<',limit:threshold,policy,
       rule:spec.check,effect:spec.effect,temporal:false});
   }
   return {kind,available:true,locations,flagged:flagged.length,count:candidates.length,field:key,threshold,policy,
     limitations:'One saved state. Rank thresholds are for inspection, not failure limits.'};
 }
 function resolve(doc,item){
   if(!item||!sha(item.source)||item.source!==doc?.identity||item.step!==doc?.step||!types[item.kind]||!item.field)return null;
   const g=item.wall?doc.post?.wall:doc.post?.planes?.[0];
   if(!valid(doc,g)||g.kind!==item.idType||!Number.isSafeInteger(item.index)||g.ids[item.index]!==item.id||
      g.regionId!==item.regionId||!Array.isArray(item.position)||item.position.length!==3||
      !D.near(g.f[item.field]?.[item.index],item.original,1e-9))return null;
   const current=entity(g,item.index);
   if(!current||M.dist(current.position,item.position)>1e-8||g.wall&&(current.boundaryId!==item.boundaryId||
     current.offset!==item.offset||current.owner!==item.owner))return null;
   return {g,i:item.index,field:item.field,wall:!!g.wall};
 }
 // Use exactly the signed direction, pressure datum and q*S of the verified
 // report. Never normalize an incomplete region or force it to close by fitting.
 function regions(d,doc){
   const g=doc?.post?.wall,extra=g?.extra,r=doc?.post?.references;
   const axis=D.norm(d.axes?.drag),h=d.history,ids=h?.iteration;
   const small=(x,y)=>finite(x)&&finite(y)&&Math.abs(x-y)<=1e-10*Math.max(1,Math.abs(x),Math.abs(y));
   const all=['cd','cdp','cdf'];
   if(!valid(doc,g)||!extra?.forceVerified||!axis||r?.scale!=='report'||!finite(r.force_pressure)||
      !ids?.length||ids.at(-1)!==g.step||g.source!==d.source?.sha256||!g.groups?.length||
      !all.every(k=>h[k]?.length===ids.length&&finite(h[k].at(-1))&&
         finite(extra.integrals?.[k])&&Math.abs(h[k].at(-1)-extra.integrals[k])<=1e-7))return null;
   const rho=D.val(d,'rho'),speed=D.val(d,'speed'),area=D.val(d,'area'),scale=.5*rho*speed*speed*area;
   if(![rho,speed,area,scale].every(n=>finite(n)&&n>0)||!small(r.q*area,scale)||
      !small(r.rho,rho)||!small(r.speed,speed)||!small(r.area,area)||!small(D.val(d,'forcePressure'),r.force_pressure))return null;
   const f=g.f,parts=[];
   let offset=0;
   for(const [name,first,count]of g.groups){
     if(!Number.isSafeInteger(count)||count<=0||first!==offset||first+count>g.p.length)return null;
     let total=0,p=0,s=0;
     for(let j=first;j<first+count;j++){
       const a=M.weight(g,j),v=f.drag_density?.[j],t=[f.tau_x?.[j],f.tau_y?.[j],f.tau_z?.[j]],n=extra.normals?.[j],pressure=f.pressure?.[j];
       if(!finite(a)||a<=0||!finite(v)||!finite(pressure)||!t.every(finite)||!Array.isArray(n)||
         n.length!==3||!n.every(finite)||!small(Math.hypot(...n),1))return null;
       const pn=D.dot(axis,n)*(pressure-r.force_pressure),sn=D.dot(axis,t);
       if(Math.abs(v-pn-sn)>1e-7*Math.max(1,Math.abs(v),Math.abs(pn),Math.abs(sn)))return null;
       total+=a*v;p+=a*pn;s+=a*sn;
     }
     parts.push({name,count,step:g.step,force_N:total,pressure_N:p,shear_N:s,scale_N:scale,value:total/scale,cdp:p/scale,cdf:s/scale});
     offset+=count;
   }
   if(offset!==g.p.length)return null;
   for(const k of all){
      const sum=parts.reduce((v,p)=>v+p[k==='cd'?'value':k],0);
      if(!finite(sum)||Math.abs(sum-h[k].at(-1))>1e-7)return null;
   }
   return parts;
 }
 function rowsFromArchive(record,doc,raw){
   const d=record;
   const w=doc?.post?.wall,g=doc?.post?.planes?.[0];
   const keys=Object.keys(types).filter(key=>valid(doc,types[key].map==='wall'?w:g));
   const spots=keys.map(kind=>ranked(doc,kind,{max:8})).filter(t=>t.available);
   d.locations=spots.flatMap(x=>x.locations);
   const cp=spots.find(x=>x.kind==='cp');
   if(cp?.policy==='archived'&&doc.pressure){
     d.pressureAudit={limit:cp.threshold,max:doc.pressure.maximum,peaks:cp.flagged,count:cp.count};
   }
   if(w&&w.f.yplus&&valid(doc,w)){
     d.mesh.walls=w.groups.map((x,j)=>({name:x[0],start:x[1],count:x[2],min:0,max:1.2,
       values:w.f.yplus.slice(x[1],x[1]+x[2]),mode:w.metadata?.yplus?.method==='owner_cells'?'owner_cells':'export',
       basis:'CFDLens trial [0, 1.2]; adjustable',id:w.boundaries?.[j]??null}));
   }
   if(w&&valid(doc,w)&&w.f.drag_density){
     const parts=regions(d,doc);
     if(parts){
       d.forceRegions=parts;
       d.trace.push({operation:'signed regional force projection',step:w.step,
          method:'CD_i = sum A[(p-p_ref)n + tau] dot eD / (0.5 rho V^2 S). Signed pressure and shear checked separately.',
          source:w.source,scale_N:parts[0].scale_N,axis:d.axes.drag});
     }else d.trace.push({operation:'regional drag withheld',reason:'A verified complete wall, matching step, axes, force decomposition and denominator are required.'});
   }
   if(raw?.first_review?.run_id&&doc.run&&raw.first_review.run_id!==doc.run)throw Error('Cross-run evidence');
   return d;
 }
 const api={types,ranked,resolve,entity,rowsFromArchive,regions,valid};
 if(node)module.exports=api;else root.CFDSpaceAudit=api;
})(globalThis);
