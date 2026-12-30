/* Cross-check scalar references, monitor identities and the original geometry.
 * Only derived, bounded observations cross this interface. Publication of a report
 * must never copy arbitrary paths, notes or commands from an input. */
'use strict';
(function(root){
 const number=v=>Number.isFinite(v)&&Math.abs(v)<1e60;
 const idx=v=>Number.isSafeInteger(v)&&v>=0;
 const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
 const near=(x,y,rel=1e-8,abs=1e-11)=>number(x)&&number(y)&&Math.abs(x-y)<=abs+rel*Math.max(Math.abs(x),Math.abs(y));
 function requireValue(ok,key,found,expected,at){
   if(ok)return;
   const err=new Error('history');
   err.field=key;err.at=at;
   if(number(found))err.found=found;
   if(number(expected))err.expected=expected;
   throw err;
 }
 const same=(x,y,key,at)=>requireValue(x===y,key,x,y,at);
 const matches=(x,y,key,at,rel,abs)=>requireValue(near(x,y,rel,abs),key,x,y,at);
 const unit=v=>Array.isArray(v)&&v.length===3&&v.every(number)&&near(Math.hypot(...v),1,1e-7);
 const dot=(x,y)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2];
 function axis(a,b,key){
   requireValue(unit(a)&&unit(b),key);
   for(let j=0;j<3;j++)matches(a[j],b[j],key+'['+j+']',null,1e-7,1e-8);
 }
 function sameSet(a,b,key){
   requireValue(Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.length<=1024&&
     a.every(t=>typeof t==='string')&&b.every(t=>typeof t==='string')&&
     new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(x=>b.includes(x)),key);
 }
 function center(v,p){
   const xyz=[0,0,0];
   for(const j of p)for(let d=0;d<3;d++)xyz[d]+=v[j][d]/p.length;
   // Centroid of the triangular fan around the vertex mean. The vector
   // area used for signed force integration is a separate quantity.
   let area=0;const sum=[0,0,0];
   for(let i=0;i<p.length;i++){
     const a=v[p[i]].map((n,j)=>n-xyz[j]),b=v[p[(i+1)%p.length]].map((n,j)=>n-xyz[j]);
     const w=Math.hypot(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]);
     area+=w;
     for(let j=0;j<3;j++)sum[j]+=w*(a[j]+b[j])/3;
   }
   requireValue(area>0&&Number.isFinite(area),'face.geometry');
   return xyz.map((x,j)=>x+sum[j]/area);
 }
 function location(wall,i){
   const group=wall.groups.findIndex(g=>g[1]<=i&&i<g[1]+g[2]);
   requireValue(group>=0,'wall.group');
   return {index:i,face:wall.ids[i],kind:wall.kind,group,groupName:wall.groups[group][0],offset:i-wall.groups[group][1],
     xyz:center(wall.v,wall.p[i])};
 }
 function fieldSummary(wall,key,gate){
   const val=wall.f[key];
   requireValue(Array.isArray(val)&&number(gate)&&val.length>0&&val.length===wall.area.length,'wall.'+key);
   const selected=[],edges=new Map(),n=val.length;
   let total=0,excess=0,peak=0,linkCount=0;
   for(let j=0;j<n;j++){
     if(val[j]>val[peak])peak=j;
     total+=wall.area[j];
     if(val[j]>gate){selected.push(j);excess+=wall.area[j];linkCount+=wall.p[j].length}
   }
   requireValue(number(total)&&total>0,'wall.area');
   const base={...location(wall,peak),max:val[peak],key,gate,faces:n,over:selected.length,
     area:excess,totalArea:total,fraction:excess/total};
   if(!selected.length)return {...base,regions:0,size:0,largest:0};
   // Limit the auxiliary map on very large patches. Never infer isolation
   // from a partial graph. Endpoint indices, not coincident coordinates,
   // establish an edge. A single shared vertex is insufficient.
   if(linkCount>350000)return {...base,regions:null,size:null,largest:null};
   const head=new Int32Array(n);
   for(const j of selected)head[j]=-1;
   const find=x=>{let f=x;while(head[f]>=0)f=head[f];while(x!==f){const t=head[x];head[x]=f;x=t}return f};
   function join(a,b){
     a=find(a);b=find(b);if(a===b)return;
     if(head[b]<head[a])[a,b]=[b,a];head[a]+=head[b];head[b]=a;
   }
   for(const j of selected){
     const face=wall.p[j];
     for(let i=0;i<face.length;i++){
       const x=face[i],y=face[(i+1)%face.length];
       requireValue(x!==y,'face.edge');
       const key=Math.min(x,y)*wall.v.length+Math.max(x,y);
       if(edges.has(key))join(j,edges.get(key));else edges.set(key,j);
     }
   }
   let regions=0,largest=0;
   for(const j of selected)if(head[j]<0){regions++;largest=Math.max(largest,-head[j])}
   return {...base,regions,size:-head[find(peak)],largest};
 }
 function peakEvidence(doc,wall){
   if(!doc.pressure||!wall.f.cp)return;
   const t=doc.pressure,u=fieldSummary(wall,'cp',t.gate);
   same(u.faces,t.faces,'pressure.faces');same(u.face,t.face,'pressure.face');
   same(u.over,t.above_gate,'pressure.above_gate');matches(u.max,t.maximum,'pressure.maximum');
   t.kind=u.kind;t.spatial=u;
 }
 function references(ar,g){
   const r=g.reference;
   requireValue(r&&hex(r.sim_sha256)&&r.sim_sha256===ar.source,'reference.source');
   same(r.region,ar.region,'reference.region');same(r.step,ar.step,'reference.step');
   same(r.cells,ar.cells,'reference.cells');same(g.region,r.region,'surface.region');
   if(g.geometry_sha256&&ar.surface_fingerprint)same(g.geometry_sha256,ar.surface_fingerprint,'surface.geometry');
   for(const [name,k] of [['area_m2','area'],['q_Pa','q'],['rho_kg_m3','rho'],['speed_m_s','speed']]){
     requireValue(number(r[name])&&r[name]>0,'reference.'+name);
     matches(ar[k],r[name],'reference.'+name);
   }
   axis(ar.flow,r.flow,'flow');axis(ar.axes?.cd,r.axes?.cd,'CD.axis');axis(ar.axes?.cl,r.axes?.cl,'CL.axis');
   matches(dot(ar.axes.cd,ar.axes.cl),0,'axes.orthogonality',null,0,1e-6);
   axis(ar.axes.cd,ar.flow,'CD.flow');
   matches(ar.alpha_deg,r.alpha_deg,'alpha.deg',null,1e-7,1e-6);
   if(Math.abs(ar.flow[1])<=1e-7)matches(Math.atan2(ar.flow[2],ar.flow[0])*180/Math.PI,ar.alpha_deg,'alpha.direction',null,1e-7,1e-5);
   matches(ar.q,0.5*ar.rho*ar.speed**2,'q=0.5*rho*V^2',null,1e-6);
   matches(ar.p_gauge,r.pressure_Pa,'pressure.gauge');
   matches(ar.pressure,r.far_static_Pa,'pressure.absolute');
   matches(ar.pressure,ar.p_gauge+r.reference_Pa,'pressure.offset',null,1e-8,1e-5);
   matches(r.reference_Pa,g.reference_pressure_Pa,'pressure.reference');
   sameSet(r.selected,g.groups.map(t=>t.name),'selected.walls');
   const ref={area:ar.area,q:ar.q,alpha:ar.alpha_deg,rho:ar.rho,speed:ar.speed,pressure:ar.pressure,
     offset:r.reference_Pa,mode:r.mode==='fixed_density'?'fixed_density':'gas'};
   if(ref.mode==='gas'){
     const gamma=ar.gas?.gamma,R=ar.gas?.R_J_kg_K,cp=ar.gas?.cp_J_kg_K;
     requireValue([ar.mach,ar.T,gamma,R,cp].every(number)&&ar.mach>0&&ar.T>0&&R>0&&gamma>1&&cp>R,'gas.state');
     matches(gamma,cp/(cp-R),'gas.gamma',null,1e-5);
     matches(ar.T,r.static_K,'inlet.static_K');
     matches(ar.mach,r.mach,'inlet.mach');
     matches(ar.mach,ar.speed/Math.sqrt(gamma*R*ar.T),'inlet.M=V/a',null,1e-5,1e-6);
     matches(ar.pressure,ar.rho*R*ar.T,'inlet.p=rho*R*T',null,1e-4);
     const a=.5*(gamma-1)*ar.mach**2;
     const cp0=2*Math.expm1(Math.log1p(a)*gamma/(gamma-1))/(gamma*ar.mach**2);
     Object.assign(ref,{staticK:ar.T,stagnationK:ar.T*(1+a),gamma,mach:ar.mach,R,cp0});
   }else{
     requireValue(ar.mach==null&&(ar.gas==null||typeof ar.gas==='object'&&!Array.isArray(ar.gas)&&!Object.keys(ar.gas).length),'fixed_density.state');
     ref.cp0=1;
   }
   if(ar.pressure_screen&&Object.keys(ar.pressure_screen).length){
     matches(ar.pressure_screen.reference,ref.cp0,'Cp.stagnation',null,1e-6);
     matches(ar.pressure_screen.gate,ref.cp0*1.01,'Cp.screen',null,1e-6);
   }
   return ref;
 }
 function balance(r){
   const b=r.balance;
   if(!b?.valid)return;
   const input=b.inward,output=b.outward;
   requireValue([input,output,b.net].every(number)&&input>0&&output>=0,'balance.throughflow');
   const abs=1e-9*Math.max(input,output,1e-12);
   matches(output-input,b.net,'balance.net',null,1e-7,abs);
   matches(Math.abs(b.net)/input,b.fraction,'balance.fraction',null,1e-6,2e-9);
   matches(b.fraction,r.mass_fraction,'mass_fraction',null,1e-7,1e-12);
   if(Array.isArray(b.patches)&&b.patches.length){
     requireValue(b.patches.length<=1000&&new Set(b.patches.map(p=>p.id)).size===b.patches.length,'balance.patch');
     let incoming=0,outgoing=0,count=0;
     for(const p of b.patches){
       requireValue([p.inflow,p.outflow,p.net].every(number)&&p.inflow>=0&&p.outflow>=0&&idx(p.count),'balance.patch.values');
       incoming+=p.inflow;outgoing+=p.outflow;count+=p.count;
       matches(p.outflow-p.inflow,p.net,'balance.patch.net',null,1e-7,abs);
     }
     matches(incoming,input,'balance.patch.in',null,1e-7,abs);
     matches(outgoing,output,'balance.patch.out',null,1e-7,abs);
     same(count,b.faces,'balance.faces');
   }
   return {inward:input,outward:output,net:b.net,fraction:b.fraction,faces:b.faces};
 }
 function histories(d,ar,doc){
   const rows=doc.values,byKey=new Map(),series=d.curves;
   for(const k of series){
     requireValue(k&&typeof k.key==='string'&&k.key.length<160,'curve.key');
     if(byKey.has(k.key)){byKey.set(k.key,null);continue}
     byKey.set(k.key,k);
   }
   const stored=d.residual_inventory;
   const dropped=[];
   if(stored){
     same(stored.source,doc.identity,'equations.source');same(stored.step,doc.step,'equations.step');
     requireValue(Array.isArray(stored.rows)&&stored.rows.length<=512,'equations.inventory');
     const active=stored.rows.filter(x=>x.enabled===true);
     requireValue(active.length<=64&&new Set(active.map(t=>t.id)).size===active.length,'equations.active');
     if(active.length!==stored.expected_count||ar.residual_check?.complete!==true||
         active.length!==ar.residuals.length)dropped.push('inventory');
     for(const u of active){
       const key='residual_'+u.id,n=ar.residuals.findIndex(t=>t.key===key),raw=byKey.get('raw_'+u.id);
       if(n<0||!raw){
         requireValue(!byKey.has('raw_'+u.id)||raw!==null,key+'.raw_duplicate');
         dropped.push(key);continue;
       }
       same(u.source,doc.identity,'residual.source');same(u.step,doc.step,'residual.step');
       const t=ar.residuals[n];
       requireValue(t.label===u.name&&u.accepted===true&&number(t.factor)&&t.factor>0,'residual.identity');
       matches(t.factor,u.factor,key+'.factor',null,1e-9,0);
       requireValue(Array.isArray(raw.points)&&raw.points.length===rows.length,'residual.raw_length');
       for(let i=0;i<rows.length;i++){
         const row=raw.points[i];
         requireValue(Array.isArray(row)&&row.length===2&&row[0]===rows[i][0]&&number(row[1]),'residual.step');
         matches(row[1]/u.factor,rows[i][3+n],key+'.normalized',row[0],1e-7,1e-14);
       }
     }
   }else dropped.push('inventory');
   const components={},keys={};
   for(const k of ['CLp','CLf','CDp','CDf','CM']){
     const coeff=k.toLowerCase(),re=new RegExp('^#\\d+\\s+'+coeff+'(?:\\s|$)','i');
     const candidates=series.filter(c=>c.group==='aero'&&(c.key===coeff||(/^projection_\d+$/.test(c.key)&&re.test(c.label))));
     if(candidates.length!==1)continue;
     const curve=candidates[0];
     if(!Array.isArray(curve.points)||curve.points.length!==rows.length)continue;
     const values=[];
     for(let j=0;j<rows.length;j++){
       const p=curve.points[j];
       requireValue(Array.isArray(p)&&p.length===2&&p[0]===rows[j][0]&&number(p[1]),k+'.series');
       values.push(p[1]);
     }
     const known=k==='CM'?ar.last?.cm:ar.last?.[coeff.slice(0,2)+(coeff.endsWith('p')?'_pressure':'_shear')];
     if(!number(known)||!near(known,values.at(-1),2e-6,1e-8))continue;
     components[k]=values;keys[k]=curve.key;
   }
   if(Object.keys(keys).length)Object.assign(doc,{components,componentKeys:keys});
   doc.monitorProof={confirmed:!dropped.length,missing:dropped.slice(0,32),lift:ar.cl.series,drag:ar.cd.series,
     equations:ar.residuals.map(t=>({name:t.label,key:t.key,factor:t.factor}))};
 }
 function verifyWindows(d,ar,doc){
   const {limits:L,exceeds,summarize}=root.CFDReview;
   const at=doc.step,s=summarize(doc);
   const keys='source gas scale axes mesh walls plane cl_sum cd_sum parts fields cl_window cd_window equations mass yplus pressure window reference'.split(' ');
   const z=doc.checks,m=ar.residual_check;
   requireValue(z&&ar.checks,'review.observations');
   const gates=['cl','cd','mass','residual','minimum','identity','integral','no_failure'];
   requireValue(gates.every(k=>Object.hasOwn(ar.checks,k)&&[true,false,null].includes(ar.checks[k])),'review.gates');
   for(const k of ['q','speed','area','rho','T','pressure','mach']){
     if(ar[k]!=null)requireValue(number(ar[k])&&ar[k]>0,'review.'+k,ar[k]);
   }
   if(ar.cells!=null)requireValue(idx(ar.cells)&&ar.cells>0,'review.cells',ar.cells);
   if(ar.alpha_deg!=null)requireValue(number(ar.alpha_deg)&&Math.abs(ar.alpha_deg)<=180,'review.angle',ar.alpha_deg);
   sameSet([...keys,ar.mach==null?'speed':'mach'],Object.keys(z),'review.items');
   if(m?.complete){
     sameSet(m.expected,ar.residuals.map(t=>t.role),'equations.roles');
     sameSet(m.expected,m.actual,'equations.index');
     requireValue(m.expected.length>0&&d.residual_inventory?.expected_count===m.expected.length,'equations.count');
   }
   function window(w,id,index){
     const y=doc.values.slice(-50).map(p=>p[index]),high=Math.max(...y),low=Math.min(...y);
     const avg=a=>a.reduce((x,b)=>x+b,0)/a.length;
     const values={first:s.first,last:at,mean:avg(y),high,low,spread:high-low,final:y.at(-1),peak:Math.max(Math.abs(high),Math.abs(low))};
     if(y.length===50)values.drift=Math.abs(avg(y.slice(0,25))-avg(y.slice(25)));
     for(const [k,x]of Object.entries(values))matches(w?.[k],x,id+'.'+k,at,1e-8,1e-12);
   }
   for(const k of ['cl','cd']){
     window(ar[k],k,k==='cl'?1:2);
     const o=s[k],flag=ar.checks[k];
     if(flag!=null){
       const pass=!exceeds(o.range,L[k+'Range'],o)&&!exceeds(o.drift,L[k+'Drift'],o);
       requireValue(flag===pass||flag===(o.range<=L[k+'Range']&&o.drift<=L[k+'Drift']),k+'.stability');
       same(z[k+'_window'],flag?'PASS':'FAIL',k+'.item');
     }else requireValue(z[k+'_window']!=='PASS',k+'.missing');
   }
   for(const [j,t]of ar.residuals.entries()){
     window(t.window,t.key,3+j);
     if(t.passed!=null)same(t.passed,s.residuals[j].status==='pass',t.key+'.pass');
   }
   if(m?.complete){
     same(m.passed,s.res==='pass','equations.passed');
     same(ar.checks.residual,m.passed,'equations.check');
     same(z.equations,m.passed?'PASS':'FAIL','equations.item');
   }else requireValue(z.equations!=='PASS','equations.coverage');
   if(doc.balance){
     same(ar.checks.mass,doc.mass<=L.mass,'mass.check');
     same(z.mass,ar.checks.mass?'PASS':'FAIL','mass.item');
   }else requireValue(z.mass!=='PASS','mass.coverage');
   if(doc.pressure?.derived)same(z.pressure,'MISSING','pressure.item');
   else if(doc.pressure)same(z.pressure,doc.pressure.above_gate?'FAIL':'PASS','pressure.item');
   else requireValue(z.pressure!=='PASS','pressure.coverage');
   if(!ar.wind||!d.wind_review)requireValue(z.reference!=='PASS','reference.coverage');
   if(!doc.cache.wall)requireValue(z.walls!=='PASS'&&z.fields!=='PASS','wall.coverage');
   if(!doc.cache.cut)requireValue(z.plane!=='PASS','plane.coverage');
   if(z.window==='PASS')requireValue(m?.complete&&s.count>=150,'window.coverage');
   const flags=Object.values(ar.checks);
   same(ar.numerical_screen,flags.includes(false)?'NOT_MET':flags.includes(null)?'INCOMPLETE':'WINDOWS_MET','review.decision');
   if(!doc.monitorProof?.confirmed&&z.equations==='PASS'){z.equations='MISSING';z.window='MISSING'}
 }
 function verifyPeak(doc,d,t,s){
   const pa=t.locations?.[0],pb=d.pressure_screen?.locations?.[0];
   requireValue(pa&&pb,'pressure.locations');
   const at=s.face;
   for(const p of [pa,pb]){
     same(p.index,s.index,'point.index');same(p.face,s.face,'point.face');
     same(p.offset,s.offset,'point.offset');
     requireValue(Array.isArray(p.xyz)&&p.xyz.length===3,'point.xyz');
     for(let k=0;k<3;k++)matches(p.xyz[k],s.xyz[k],'point.xyz',at,1e-6,5e-7);
     matches(p.cp,s.max,'point.Cp',at);
     same(p.boundary_id,pa.boundary_id,'point.boundary');
   }
   const x=pa.owner,y=pb.owner;
   if(x||y){
     requireValue(x&&y&&x.cell===y.cell&&x.cell_id_kind==='volume_storage_zero_based'&&x.cell_id_kind===y.cell_id_kind,'point.owner');
     for(const k of ['cp','pressure'])matches(x[k],y[k],'point.owner.'+k,at);
     const w=d.wall_profiles;
     if(w){
       if(w.source!==doc.identity||w.step!==doc.step||w.region!==t.region||w.project!==d.project_id||
          ![d.run_id,d.desktop_parent,d.desktop_basis].filter(id=>typeof id==='string').includes(w.run)||!Array.isArray(w.profiles)){
         doc.probeIncomplete=true;
       }else{
         const records=w.profiles.filter(v=>v.face===s.face);
         requireValue(records.length<=1,'point.duplicate_profile');
         const z=records[0],u=z?.rows?.[0];
         if(z&&z.source===doc.identity&&z.region===t.region&&z.step===doc.step&&u){
           same(u.cell,x.cell,'point.owner_cell');same(u.layer,1,'point.owner_layer');
           matches(u.pressure,x.pressure,'point.owner_pressure',at);matches(u.cp,x.cp,'point.owner_cp',at);
         }else doc.probeIncomplete=true;
       }
     }
   }
 }

 function wall(doc,d,ar,g,integrate){
   const v=doc.cache.wall;
   if(!ar||!v)return;
   const fallback=!g.reference?.sim_sha256&&g.fields.pressure&&!v.f.cp&&!v.f.lift_density&&!v.f.drag_density&&
     doc.checks?.fields==='MISSING'&&doc.checks?.pressure==='MISSING';
   // A low-memory report can carry original face pressures but no redundant
   // Cp field. Use only a separately matched force reference in that case.
   const r=fallback?(d.components||d.steady_projection)?.reference:g.reference;
   if(fallback){
     matches(g.reference?.pressure_Pa,r?.pressure_Pa,'wall.pressure_gauge');
     matches(g.reference?.reference_Pa,r?.reference_Pa,'wall.pressure_ref');
     same(g.fields.pressure.unit,'Pa','wall.pressure_unit');
     same(ar.surface_fingerprint,g.geometry_sha256,'wall.geometry');
   }
   const ref=doc.ref=references(ar,fallback?{...g,reference:r}:g);
   const id=doc.identity;
   same(ar.surface_payload,d.surface.content_sha256,'wall.digest');
   same(g.face_id_kind,ar.face_id_kind,'wall.numbering');
   if(fallback){
     const cp=v.f.pressure.map(x=>(x-ar.p_gauge)/ar.q);
     requireValue(cp.every(number),'Cp.derived');
     v.f.cp=cp;
     const peak=fieldSummary(v,'cp',ref.cp0*1.01);
     doc.pressure={maximum:peak.max,gate:peak.gate,above_gate:peak.over,faces:peak.faces,face:peak.face,
       owner:null,derived:true,kind:v.kind,spatial:peak};
     doc.partialWall=true;
   }
   const cp=v.f.cp;
   if(cp&&v.f.pressure){
     for(let i=0;i<cp.length;i++)matches(cp[i],(v.f.pressure[i]-ar.p_gauge)/ar.q,'wall.Cp',v.ids[i],1e-6,1e-8);
   }
   if(doc.pressure&&cp&&!doc.pressure.derived){
     peakEvidence(doc,v);
     const t=ar.pressure_screen;
     same(t.face_id_kind,v.kind,'pressure.numbering');same(t.region,ar.volume_id,'pressure.region');
     const s=doc.pressure.spatial,pt=t.locations?.find(t=>t.index===s.index);
     verifyPeak(doc,d,t,s);
     if(pt){
       same(pt.face,s.face,'pressure.location');
       matches(pt.cp,s.max,'pressure.peak');
       if(pt.owner&&idx(pt.owner.cell)){
         requireValue(pt.owner.cell<ar.cells,'owner.cell');
         if(number(pt.owner.pressure)&&number(pt.owner.cp))matches((pt.owner.pressure-ar.p_gauge)/ar.q,pt.owner.cp,'owner.Cp',null,1e-6,1e-9);
         doc.pressure.owner=pt.owner.cell;
         doc.pressure.ownerCp=pt.owner.cp;
         // An earlier section recut may retain the parent profile. Permit it
         // only when the exact archived source, step, face and owner still match.
         const profiles=d.wall_profiles;
         if(!doc.probeIncomplete&&profiles&&profiles.source===id&&profiles.step===doc.step&&profiles.project===d.project_id&&
            [d.run_id,d.desktop_parent,d.desktop_basis].filter(k=>typeof k==='string').includes(profiles.run)&&profiles.region===ar.volume_id&&Array.isArray(profiles.profiles)){
           const probe=profiles.profiles.find(x=>x.face===s.face&&x.source===id&&x.step===doc.step&&x.region===ar.volume_id);
           const first=probe?.rows?.[0];
           if(first&&first.cell===pt.owner.cell&&first.layer===1&&near(first.pressure,pt.owner.pressure)){
             const sample={cell:first.cell,pressure:first.pressure};
             if(number(first.through_kg_s)&&first.through_kg_s>0&&number(first.net_kg_s)){
               const fraction=Math.abs(first.net_kg_s)/first.through_kg_s;
               if(near(fraction,first.local_fraction))sample.fluxRatio=fraction;
             }
             if(ref.mode==='gas'&&number(first.mach)&&first.mach>=0&&number(first.temperature)&&first.temperature>0){
               const factor=1+(ref.gamma-1)*.5*first.mach**2;
               const ptCell=(first.pressure+ref.offset)*factor**(ref.gamma/(ref.gamma-1));
               const ptInf=ref.pressure*(1+(ref.gamma-1)*.5*ref.mach**2)**(ref.gamma/(ref.gamma-1));
               const dt=first.temperature*factor-ref.stagnationK;
               if(near(ptCell-ptInf,first.delta_p0,1e-5,.1)&&near(dt,first.delta_T0,1e-5,.001)){
                 sample.deltaP0=ptCell-ptInf;sample.deltaT0=dt;
               }
             }
             doc.pressure.local=sample;
           }
         }
       }
     }
   }
   for(const [name,k]of [['lift_density','cl'],['drag_density','cd']]){
     if(!v.f[name])continue;
     axis(g.fields[name].axis,r.axes[k],name+'.axis');
     const value=integrate(v,name)/(ar.area*ar.q);
     matches(value,ar.last?.[k],'wall.'+k+'.integral',doc.step,2e-5,1e-8);
     if(r.monitors&&number(r.monitors[k]))matches(value,r.monitors[k],'monitor.'+k,doc.step,2e-5,1e-8);
     if(doc.values)matches(value,doc.values.at(-1)[k==='cl'?1:2],'curve.'+k+'.final',doc.step,2e-5,1e-8);
   }
   if(v.f.yplus){
     const y=v.f.yplus;let hi=0,lo=0,area=0,weighted=0;
     for(let i=0;i<y.length;i++){
       if(y[i]>y[hi])hi=i;if(y[i]<y[lo])lo=i;
       area+=v.area[i];weighted+=v.area[i]*y[i];
     }
     doc.wallY={...location(v,hi),areaMean:weighted/area,maximum:y[hi],minimum:y[lo],minFace:v.ids[lo],count:y.length};
     if(ar.near_wall_area){
       const n=ar.near_wall_area;
       same(n.source,id,'yplus.source');same(n.step,doc.step,'yplus.step');same(n.count,y.length,'yplus.count');
       matches(n.maximum,y[hi],'yplus.maximum',null,1e-5,2e-6);
       matches(n.area_mean,doc.wallY.areaMean,'yplus.mean',null,1e-4,2e-6);
     }
   }
   if(v.f.temperature&&ref.mode==='gas'){
     const z=fieldSummary(v,'temperature',1.01*ref.stagnationK);
     z.reference=ref.stagnationK;
     if(doc.cache.cut?.f.temperature){
       const p=doc.cache.cut;
       z.cutMax=p.f.temperature.reduce((a,b)=>Math.max(a,b),-Infinity);
       z.cutOffset=Math.abs(dot(z.xyz,p.normal)-p.pos);
     }
     doc.thermal=z;
   }
 }
 function fieldExtrema(doc){
   const invalid=[],all=[];
   for(const [kind,c]of Object.entries(doc.cache||{})){
     for(const name of ['temperature','p_abs','pressure','speed','density','mach','yplus']){
       const values=c.f[name];if(!values)continue;
       let hi=0,lo=0;
       for(let i=1;i<values.length;i++){
         if(values[i]>values[hi])hi=i;
         if(values[i]<values[lo])lo=i;
       }
       const q={kind,name,min:values[lo],max:values[hi],minId:c.ids[lo],maxId:c.ids[hi],minIndex:lo,maxIndex:hi,
         count:values.length,idKind:c.kind};
       all.push(q);
       if(['temperature','p_abs','density'].includes(name)&&q.min<=0||
          ['mach','speed','yplus'].includes(name)&&q.min<0)invalid.push(q);
     }
   }
   doc.extrema=all;doc.invalidFields=invalid;
 }
 function bracket(points,cl){
   // Matching the coefficient on a single measured polar cannot correct Mach,
   // support interference, transition, deformation or model uncertainty.
   if(!number(cl)||!Array.isArray(points)||points.length<2||points.length>512)return null;
   if(points.some((p,j)=>!idx(p.point)||![p.alpha,p.mach,p.cl,p.cd].every(v=>number(v)&&v!==-888)||
      p.mach<=0||j>0&&(points[j-1].cl>=p.cl||points[j-1].alpha>=p.alpha||p.point!==points[j-1].point+1)))return null;
   const i=points.findIndex(p=>p.cl>=cl);
   if(i<0||i===0&&cl<points[0].cl)return null;
   const a=points[i].cl===cl?points[i]:points[i-1],b=points[i];
   const w=a===b?0:(cl-a.cl)/(b.cl-a.cl);
   const interp=k=>a[k]+w*(b[k]-a[k]);
   return {first:a.point,last:b.point,weight:w,mach:interp('mach'),alpha:interp('alpha'),cl,cd:interp('cd')};
 }
 function wind(doc,ar,data){
   const t=data?.tunnel;
   if(!t?.simulation||!Array.isArray(t.polar)||!Array.isArray(t.polar_columns))return;
   same(t.sim_sha256,doc.identity,'wind.source');same(t.step,doc.step,'wind.step');
   same(data.sha256,doc.identity,'wind.profile');same(data.step,doc.step,'wind.sample');
   for(const [v,k]of [[doc.mach,'mach'],[doc.alpha,'alpha_deg'],[ar.last.cl,'cl'],[ar.last.cd,'cd']])matches(v,t.simulation[k],'wind.'+k);
   requireValue(t.polar_columns.length<=80&&t.polar.length<=512&&new Set(t.polar_columns).size===t.polar_columns.length,'wind.columns');
   const values=['POINT','ALPHA','MACH','CL','CD'].map(k=>t.polar_columns.indexOf(k));
   if(values.includes(-1))return;
   const rows=t.polar.map(row=>{
     requireValue(Array.isArray(row)&&row.length===t.polar_columns.length,'wind.row');
     const [point,alpha,mach,cl,cd]=values.map(i=>row[i]);
     return {point,alpha,mach,cl,cd};
   });
   const pairs=rows.filter(p=>near(p.alpha,doc.alpha,1e-8,1e-6)&&near(p.mach,doc.mach,1e-8,1e-7));
   if(pairs.length!==1)return;
   const obs=pairs[0];
   requireValue([obs.cl,obs.cd].every(v=>number(v)&&v!==-888)&&idx(obs.point),'wind.observation');
   const match=bracket(rows,ar.last.cl);
   doc.tunnel={point:obs.point,deltaCl:ar.last.cl-obs.cl,deltaCounts:(ar.last.cd-obs.cd)*10000,match,
     deltaMatched:match?(ar.last.cd-match.cd)*10000:null,stationaryStep:doc.step};
 }
 function indexReport(d){
   const metrics=new Map(),curves=new Map(),flags=new Map();
   requireValue(Array.isArray(d.metrics)&&d.metrics.length<=8192&&Array.isArray(d.curves)&&d.curves.length<=4096&&
     Array.isArray(d.findings)&&d.findings.length<=8192,'report.tables');
   for(const [items,dict,k] of [[d.metrics,metrics,'key'],[d.curves,curves,'key'],[d.findings,flags,'rule']]){
     for(const m of items){
       requireValue(typeof m?.[k]==='string'&&m[k].length<=350,'report.item');
       dict.set(m[k],dict.has(m[k])?null:m);
     }
   }
   function metric(k,unit){
     const t=metrics.get(k);
     if(!number(t?.value)||unit!=null&&t.unit!==unit)return null;
     return t.value;
   }
   function series(k,unit){
     const c=curves.get(k);if(!c||unit!=null&&c.unit!==unit)return null;
     const x=c.points;
     requireValue(Array.isArray(x)&&x.length<=100000&&x.every((r,i)=>Array.isArray(r)&&
       r.length===2&&r.every(number)&&(i===0||r[0]>x[i-1][0])),k+'.points');
     return x.length?x:null;
   }
   return {metric,series,flag:k=>flags.get(k),metricRow:k=>metrics.get(k)};
 }
 function diagnosticRecord(d,doc){
   const {metric,series,flag,metricRow}=indexReport(d);
   const rawId=metricRow('sim_sha256')?.value;
   const entries=Array.isArray(d.evidence)?d.evidence.filter(x=>hex(x?.sha256)&&typeof x?.path==='string'):[];
   const manifest=entries.filter(x=>['star-export.json','star-run.json'].includes(x.path));
   const row=manifest[0];
   requireValue(d.schema==='FoamLab.Result/1'&&manifest.length===1,'record.evidence');
   if(d.desktop_source!=null)same(d.desktop_source,row.sha256,'record.manifest');
   requireValue(entries.some(v=>row.path==='star-run.json'?['steps.csv','blocks.csv'].includes(v.path):v.path==='history.csv'),'record.monitor_files');
   const replay={source:row.sha256,entry:row.path};
   const step=metric('iteration');
   if(idx(step))doc.step=step;
   if(hex(rawId))replay.claimedSim=rawId;
   if(idx(metric('cells')))doc.cells=metric('cells');
   const ma=metric('mach'),alpha=metric('alpha');
   if(number(ma))doc.mach=ma;
   if(number(alpha))doc.alpha=alpha;
   doc.replay=replay;
   doc.mode='evidence';
   return doc;
 }
 // Compare only matching surface sides and only between bracketed cell centres.
 // A successful pairing is a geometric check. It cannot establish test conditions.
 function sectionTaps(d,r,index,files){
   const {metric,series}=index;
   if(r.entry!=='star-export.json'||!['taps.csv','edges.csv','wall.csv'].every(x=>files.has(x)))return;
   const total=metric('original_taps','孔');
   if(!idx(total)||total<1)return;
   const result={total,pairs:0,sides:[]};
   let sum=0;
   for(const side of ['upper','lower']){
     const base=series('cp_'+side,''),taps=series('cp_taps_'+side,'');
     if(!base||base.length<2||!taps)return;
     requireValue(d.curves.find(x=>x.key==='cp_'+side).source==='edges.csv / wall.csv'&&
       d.curves.find(x=>x.key==='cp_taps_'+side).source==='taps.csv','taps.source');
     let j=1,n=0,worst=null,err=0;
     for(const [u,y]of taps){
       if(u<base[0][0]||u>base.at(-1)[0])continue;
       while(j<base.length-1&&base[j][0]<u)j++;
       const [x0,v0]=base[j-1],[x1,v1]=base[j],cp=v0+(u-x0)/(x1-x0)*(v1-v0),delta=cp-y;
       if(!worst||Math.abs(delta)>Math.abs(worst.delta))worst={u,y,cp,delta,x0,x1,side};
       err+=delta*delta;n++;
     }
     if(!n)return;
     const rmse=Math.sqrt(err/n);
     if(metric('cp_count_'+side)!=null)same(metric('cp_count_'+side),n,'taps.count.'+side);
     if(metric('cp_rmse_'+side)!=null)matches(metric('cp_rmse_'+side),rmse,'taps.rmse.'+side);
     result.sides.push({side,n,rmse,worst});result.pairs+=n;sum+=err;
   }
   requireValue(result.pairs<=total,'taps.coverage',result.pairs,total);
   result.rmse=Math.sqrt(sum/result.pairs);
   if(metric('cp_rmse')!=null)matches(metric('cp_rmse'),result.rmse,'taps.rmse');
   r.sectionTaps=result;
 }
 function replaySignals(d,doc,index){
   const r=doc.replay,{metric,series}=index;
   const files=new Set(d.evidence.filter(x=>hex(x?.sha256)).map(x=>x.path));
   const raw=d.curves.filter(x=>/^residual_[A-Za-z0-9_-]{1,60}$/.test(x.key));
   requireValue(raw.length<=128,'residual.count');
   r.raw=[];
   for(const row of raw){
     const v=series(row.key,'');
     if(!v)continue;
     requireValue(['solver.log','history.csv','steps.csv','blocks.csv'].includes(row.source)&&files.has(row.source),'residual.source');
     const [end,last]=v.at(-1),key=row.key+'_last';
     if(metric(key)!=null)matches(metric(key),last,key,end);
     const peak=v.reduce((a,b)=>Math.abs(a[1])>=Math.abs(b[1])?a:b);
     r.raw.push({name:row.key.slice(9),count:v.length,start:v[0][0],end,last,peakStep:peak[0],peak:peak[1],source:row.source});
   }
   const monitored=new Set(['cl','cd','cdp','cdf','cm','t_min','t_max','cfl','cfl_after']);
   const signals=d.curves.filter(v=>monitored.has(v.key));
   requireValue(new Set(signals.map(x=>x.key)).size===signals.length,'signal.duplicate');
   const allowed=r.entry==='star-run.json'?['blocks.csv','steps.csv']:['history.csv'];
   for(const v of signals){
     requireValue(allowed.includes(v.source)&&files.has(v.source),'signal.source');
     const expected=v.key.startsWith('t_')?'K':'';
     same(v.unit,expected,'signal.unit.'+v.key);
     const p=series(v.key,expected);
     if(p&&metric(v.key+'_last')!=null)matches(metric(v.key+'_last'),p.at(-1)[1],v.key+'.last',p.at(-1)[0]);
   }
   requireValue(new Set(signals.map(v=>v.source)).size<=1,'signal.mixed');
   sectionTaps(d,r,index,files);
 }
 function recordDetails(d,doc){
   const {metric,series,flag,metricRow}=indexReport(d);
   const source=k=>String(flag(k)?.source||'').split(/[\\\/]/).at(-1).slice(0,92).replace(/[\x00-\x1f]/g,' ');
   const status=k=>flag(k)?.status;
   if(d.kind==='OpenFOAM'){
     // The case identity is a multi-file digest. Match each claim to its
     // individual evidence file, record range and saved time before using it.
     const files=new Map();
     for(const e of d.evidence||[])if(typeof e?.path==='string'&&hex(e.sha256))files.set(e.path,files.has(e.path)?null:e.sha256);
     const backed=file=>!!files.get(file);
     const poly=k=>backed('constant/polyMesh/'+k)||backed('constant/polyMesh/'+k+'.gz');
     const log=metricRow('segment_count')?.source,seg=d.solver_segments?.[0];
     const traces=new Map(d.curves.map(row=>[row.key,row]));
     const hasLog=backed(log)&&/^log(?:[.][A-Za-z0-9_.-]+)?$/.test(log)&&idx(seg?.first)&&idx(seg?.last)&&seg.last>=seg.first;
     const fromLog=(key,range=false)=>{
       const row=traces.get(key);
       if(!hasLog||!row||row.unit!=='')return false;
       const mark=/^([^:]+):(\d+)[–-](\d+)$/.exec(row.source);
       return !!mark&&mark[1]===log&&Number(mark[2])>=(range?seg.first:0)&&Number(mark[3])<=seg.last&&Number(mark[3])>=Number(mark[2])&&
         (!range||Number(mark[2])===seg.first&&Number(mark[3])===seg.last);
     };
     const savedName=d.volume_frame?.receipt?.time_name;
     const mode=metricRow('ddt')?.value;
     const transient=status('HIST.STEADY')==='NOT_APPLICABLE'||mode==='Euler'||mode==='backward';
     const result={mode:transient?'transient':mode==='steadyState'?'steady':'unknown'};
     if(status('MASS.CYCLIC')&&metric('phi_in')==null)result.closed=true;
     const checkFile=String(flag('MESH.CHECK')?.source||'').split(':')[0];
     if(status('MESH.CHECK')==='FAIL'&&backed(checkFile)&&/^log[.]checkMesh(?:[.]gz)?$/i.test(checkFile)){
       result.badMesh=true;
       result.meshProof={line:source('MESH.CHECK'),sets:[],metrics:[]};
       const groups=['highAspectRatioCells','nonOrthoFaces','underdeterminedCells','concaveCells','lowQualityTetFaces','twoInternalFacesCells','shortEdges'];
       for(const group of groups){
         const value=metric('set_'+group);
         if(idx(value)&&value>0&&poly('sets/'+group)&&metricRow('set_'+group).source?.replace(/\.gz$/,'')==='constant/polyMesh/sets/'+group)result.meshProof.sets.push({group,count:value});
       }
       for(const key of ['max_ar','nonorth','skew','min_volume','determinant','cells','indexed_cells','nonpositive_cells']){
         const v=metricRow(key);
         if(v?.source==='constant/polyMesh'?!['points','faces','owner','neighbour','boundary'].every(poly):!String(v?.source).startsWith(checkFile+':'))continue;
         if(number(v?.value))result.meshProof.metrics.push({key,value:v.value,unit:String(v.unit||'').slice(0,18),source:String(v.source||'').split(/[\\\/]/).at(-1).slice(0,72)});
       }
     }
     if(status('MESH.CHECK')==='INCOMPLETE'||status('MESH.CHECK')==='FAIL'&&!result.badMesh)result.meshGap=true;
     const flows=['phi_in','phi_out','phi_error'].map(k=>metric(k));
     const unit=metricRow('phi_in')?.unit;
     const phi=metricRow('phi_in')?.source;
     const boundPhi=backed(phi)&&/^[+-]?[\d.eE+-]+\/phi(?:\.gz)?$/.test(phi)&&
       (savedName==null||String(savedName)===phi.split('/')[0])&&['phi_out','phi_error'].every(k=>metricRow(k)?.source===phi)&&
       (!flag('MASS.BALANCE')||flag('MASS.BALANCE').source===phi);
     if(boundPhi&&flows.every(number)&&flows[0]>0&&flows[1]>=0&&['m³/s','kg/s'].includes(unit)&&unit===metricRow('phi_out')?.unit&&metricRow('phi_error')?.unit===''){
       const [input,output,fraction]=flows;
       const computed=Math.abs(input-output)/(.5*(input+output));
       matches(fraction,computed,'phi.budget',null,1e-5,1e-9);
       const scale=Math.max(input,output),net=output-input,at=Number(savedName);
       const patches=d.metrics.filter(x=>x.key.startsWith('phi_patch_')&&x.source===phi&&x.unit===unit);
       if(patches.length&&patches.every(x=>number(x.value))){
         const sum=patches.reduce((z,x)=>z+x.value,0);
         matches(net,sum,'phi.patch_budget',at,1e-6,scale*1e-10);
       }
       const cellNet=metric('phi_cell_net',unit);
       if(number(cellNet)&&metricRow('phi_cell_net').source===phi)
         matches(net,cellNet,'phi.cell_budget',at,1e-6,scale*1e-10);
       const local=(k,u=unit)=>metricRow(k)?.source===phi?metric(k,u):null;
       const cell=local('phi_cell_worst_id',''),peak=local('phi_cell_worst_abs'),l1=local('phi_cell_l1');
       const cells=[metric('cells'),metric('indexed_cells'),doc.cache.cut?.volume_cell_count].filter(x=>idx(x)&&x>0);
       const paired=cells.length&&idx(cell)&&cells.every(n=>n===cells[0]&&cell<n)&&number(peak)&&peak>=0&&
          (!number(l1)||peak<=l1*(1+1e-8));
       result.phi={input,output,fraction:computed,unit,cell:paired?cell:null,peak:paired?peak:null,l1,location:phi,
         cellGap:!paired&&!!(metricRow('phi_cell_worst_id')||metricRow('phi_cell_worst_abs'))};
     }
     // fvSolution entries are kept as literal dictionary tokens in legacy archives.
     const control=k=>{
       const raw=metricRow(k)?.value;
       if(number(raw))return raw;
       if(typeof raw!=='string'||raw.length>64||!/^[+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(raw))return null;
       return number(Number(raw))?Number(raw):null;
     };
     const tolerance=control('p_tolerance'),relative=control('p_relTol'),cap=control('p_maxIter');
     const p=series('residual_p'),f=series('final_p'),it=series('p_linear_iter'),ratio=series('p_tolerance_fraction');
     const settings=metricRow('p_tolerance')?.source;
     const boundLinear=fromLog('residual_p',true)&&fromLog('final_p',true)&&traces.get('p_linear_iter')?.source===log&&traces.get('p_linear_iter')?.unit==='次'&&
       /^system\/fvSolution(?:\.gz)?$/.test(settings)&&backed(settings)&&['p_tolerance','p_relTol','p_maxIter'].every(k=>metricRow(k)?.source===settings&&metricRow(k).unit==='')&&
       (!ratio||traces.get('p_tolerance_fraction').source===settings+' / '+log&&traces.get('p_tolerance_fraction').unit===''&&ratio.length===p?.length)&&
       p?.length===seg.count&&seg.completed===seg.count&&seg.open_steps===0&&p?.[0]?.[0]===seg.lower&&p?.at(-1)?.[0]===seg.upper;
     if(boundLinear&&p&&f&&it&&p.length===f.length&&p.length===it.length&&
        number(tolerance)&&number(relative)&&tolerance>0&&relative>=0&&Number.isSafeInteger(cap)&&cap>0&&
        d.solver_segments?.length===1&&metric('segment_count')===1&&status('SOLVER.P_LIMIT')){
       let missed=0,limited=0,worst=null,peak=0;
       for(let i=0;i<p.length;i++){
         const [t,x]=p[i],[u,y]=f[i],[v,n]=it[i];
         requireValue(u===t&&v===t&&x>=0&&y>=0&&idx(n)&&n<=cap,'p.trace',n,cap,t);
         requireValue(t>=seg.lower&&t<=seg.upper,'p.time',t,seg.upper);
         const bound=Math.max(tolerance,x*relative),multiple=y/bound;
         requireValue(number(multiple),'p.tolerance');
         peak=Math.max(peak,multiple);
         if(ratio?.length===p.length){
           same(ratio[i][0],t,'p.ratio.time');
           matches(multiple,ratio[i][1],'p.ratio',t,1e-5,1e-10);
         }
         if(multiple>1+1e-9){
           missed++;if(n>=cap)limited++;
           if(!worst||multiple>worst.multiple)worst={label:t,initial:x,final:y,iterations:n,bound,multiple};
         }
       }
       for(const [k,x]of [['p_tolerance_misses',missed],['p_capped_misses',limited],['p_tolerance_peak',peak]]){
         if(!metricRow(k))continue;
         same(metricRow(k).source,settings+' / '+log,'p.evidence.'+k);
         matches(metric(k),x,'p.summary.'+k,worst?.label,1e-7,1e-11);
       }
       result.linear={tolerance,relative,cap,missed,limited,count:p.length,worst,source:log,settings};
     }
     const cl=series('cl',''),cd=series('cd',''),segment=d.solver_segments?.[0];
     if(result.mode==='steady'&&fromLog('cl')&&fromLog('cd')&&backed('system/fvSchemes')&&metricRow('ddt')?.source==='system/fvSchemes'&&
         d.solver_segments?.length===1&&cl&&cd&&cl.length===cd.length&&
         cl.length===segment.count&&segment.completed===segment.count&&cl.at(-1)[0]===segment.upper&&
         cl.every(([time],j)=>idx(time)&&cd[j][0]===time&&(!j||cl[j-1][0]+1===time))){
       const saved=d.volume_frame?.receipt?.time_name;
       if(saved==null||Number(saved)===segment.upper){
         doc.values=cl.map(([x,l],i)=>[x,l,cd[i][1]]);doc.equations=[];doc.step=segment.upper;
         const cm=series('cm','');
         const aligned=t=>t?.length===cl.length&&t.every((v,j)=>v[0]===cl[j][0]);
         if(aligned(cm)&&fromLog('cm'))doc.components={CM:cm.map(t=>t[1])};
         for(const k of ['cl','cd']){
           const pressure=series(k+'p',''),friction=series(k+'f',''),internal=series(k+'i','');
           if(!aligned(pressure)||!aligned(friction)||!aligned(internal)||!['p','f','i'].every(j=>fromLog(k+j)))continue;
           const base=k==='cl'?cl:cd;
           const mismatch=base.findIndex(([_,x],i)=>!near(x,pressure[i][1]+friction[i][1]+internal[i][1],2e-5,1e-7));
           if(mismatch>=0){
             result.componentMismatch={label:base[mismatch][0],axis:k.toUpperCase(),total:base[mismatch][1],
              pressure:pressure[mismatch][1],friction:friction[mismatch][1],internal:internal[mismatch][1]};
             continue;
           }
           if(internal.every(r=>r[1]===0)){
             doc.components??={};
             doc.components[k.toUpperCase()+'p']=pressure.map(t=>t[1]);
             doc.components[k.toUpperCase()+'f']=friction.map(t=>t[1]);
           }
         }
       }else result.labelConflict={field:String(saved).slice(0,40),log:segment.upper};
     }
     if(['WARNING','FAIL'].includes(status('SOLVER.P_LIMIT'))&&!result.linear)result.linearMissing=true;
     if(['WARNING','FAIL'].includes(status('MASS.BALANCE'))&&!result.phi)result.fluxMissing=true;
     if(result.linear&&status('SOLVER.P_LIMIT')==='PASS')same(result.linear.missed,0,'p.traces_vs_status');
     if(result.linear&&status('SOLVER.P_LIMIT')==='WARNING')requireValue(result.linear.missed>0,'p.traces_vs_status');
     doc.foam=result;
   }
   if(d.kind!=='STAR-CCM+')return;
   const coverage=metricRow('m6_coverage')?.value;
   const holes=typeof coverage==='string'&&/^(\d{1,6})\/(\d{1,6})$/.exec(coverage);
   if(holes&&Number(holes[2])>=Number(holes[1])&&number(metric('m6_face_rmse')))
     doc.taps={pairs:Number(holes[1]),total:Number(holes[2]),rmse:metric('m6_face_rmse'),stations:metric('m6_stations')};
   const c=d.crm_diagnosis;
   if(c&&d.aero_review)wind(doc,d.aero_review,c);
   if(c&&Array.isArray(c.criteria)&&c.criteria.length<=100){
     const enabled=c.criteria.filter(z=>z.used===true);
     if(enabled.length)doc.stopping={used:enabled.length,met:enabled.filter(z=>z.saved_satisfied===true).length};
   }
   if(!doc.replay)return;
   const r=doc.replay;
   replaySignals(d,doc,{metric,series,flag,metricRow});
   const saved=metric('saved_step'),logged=metric('log_last');
   if(idx(logged)&&idx(doc.step))same(logged,doc.step,'archive.log_endpoint');
   if(idx(saved)&&idx(logged)){
     r.saved=saved;r.logEnd=logged;
     r.interrupted=['WARNING','FAIL'].includes(status('STAR.INTERRUPTED'))||status('STAR.STOP')==='WARNING';
   }else r.stopMissing=['WARNING','FAIL'].includes(status('STAR.INTERRUPTED'))||status('STAR.STOP')==='WARNING';
   const hot=series('t_max','K'),cold=series('t_min','K');
   if(hot&&cold&&hot.length===cold.length){
     same(hot.at(-1)[0],doc.step,'temperature.step');
     requireValue(d.evidence.some(x=>hex(x.sha256)&&['blocks.csv','steps.csv'].includes(x.path)),'temperature.evidence');
     requireValue(hot.every(([step,val],i)=>cold[i][0]===step&&cold[i][1]<=val),'temperature.history');
     const peak=hot.reduce((x,y)=>x[1]>=y[1]?x:y);
     const low=cold.reduce((x,y)=>x[1]<=y[1]?x:y);
     if(metric('t_max','K')!=null)matches(metric('t_max','K'),peak[1],'temperature.t_max',peak[0]);
     if(metric('t_min','K')!=null)matches(metric('t_min','K'),low[1],'temperature.t_min',low[0]);
     const temp=metric('temperature','K');
     const t={peak:peak[1],peakStep:peak[0],low:low[1],lowStep:low[0],baseline:temp,
       clips:metric('temp_clip_count'),corrections:metric('corrections_count'),firstCorrection:metric('first_correction'),
       amg:metric('amg_count'),monitor:hot.length,stopped:status('STAR.THERMAL')==='FAIL',amgSource:source('STAR.AMG')};
     if(Array.isArray(d.cloud?.points)&&d.cloud.points.length<=20000&&d.cloud.unit==='K'){
       const hits=d.cloud.points.filter(x=>Array.isArray(x)&&x.length===4&&x.every(number)&&near(x[3],t.peak,1e-8));
       if(hits.length===1){
         t.xyz=hits[0].slice(0,3);
         const i=d.cloud.points.indexOf(hits[0]),m=metricRow('location_'+i);
         const id=/^CGNS ([1-9]\d{0,10})\s/.exec(m?.label||''),row=/^extremes\.csv:(\d{1,6})$/.exec(m?.source||'');
         const xs=typeof m?.value==='string'?m.value.match(/^([\d.eE+-]+) K · \(([\d.eE+-]+), ([\d.eE+-]+), ([\d.eE+-]+)\) m · M=([\d.eE+-]+)$/):null;
         if(id&&row&&Number(row[1])===i+2&&xs&&near(Number(xs[1]),t.peak,1e-5)&&
            t.xyz.every((v,j)=>near(v,Number(xs[j+2]),1e-5))&&d.evidence.some(x=>x.path==='extremes.csv'&&hex(x.sha256))){
           t.cell=Number(id[1]);t.cellRow=Number(row[1]);t.localMach=Number(xs[5]);
         }
       }
     }
     const marker=/^共 \d+ 次。首条在第 (\d+) 步输出行之前，CFL ([\d.eE+-]+) → ([\d.eE+-]+)/.exec(flag('STAR.AMG')?.detail||'');
     if(t.amg>0&&marker&&Number(marker[1])<=doc.step&&[marker[2],marker[3]].every(n=>number(Number(n))))
       t.amgEvent={beforeStep:Number(marker[1]),old:Number(marker[2]),updated:Number(marker[3])};
     const clip=/^首条在第 (\d+) 步输出行之前，限值 ([\d.eE+-]+) K/.exec(flag('STAR.CLIP')?.detail||'');
     if(t.clips>0&&clip&&Number(clip[1])<=doc.step&&number(Number(clip[2])))t.clipping={beforeStep:Number(clip[1]),limit:Number(clip[2]),source:source('STAR.CLIP')};
     const k=metric('control_step'),replay=metric('control_tmax','K'),run=hot.find(p=>p[0]===k);
     if(run&&number(replay))t.control={step:k,original:run[1],other:replay};
     const c=series('cfl')||series('cfl_after');
     if(c&&c.length)t.cflPeak=c.reduce((x,y)=>x[1]>=y[1]?x:y);
     r.temperature=t;
   }else if(status('STAR.THERMAL')==='FAIL'){
     r.thermalMissing=true;
   }
   const cd=series('cd',''),cl=series('cl','');
   if(cd&&cl&&cd.length===cl.length&&cl.every(([v],j)=>v===cd[j][0]&&idx(v)&&(!j||v===cl[j-1][0]+1))){
     if(doc.step!=null)same(cd.at(-1)[0],doc.step,'forces.last_step');
     doc.step=cd.at(-1)[0];doc.values=cl.map(([i,x],j)=>[i,x,cd[j][1]]);doc.equations=[];
     if(cl.length>=200&&r.entry==='star-export.json'){
       r.longShifts=[];
       for(const [key,t]of [['cl',cl],['cd',cd]]){
         const values=t.slice(-200).map(x=>x[1]);
         const avg=v=>v[0]+v.reduce((s,x)=>s+(x-v[0]),0)/v.length;
         const left=avg(values.slice(0,100)),right=avg(values.slice(100));
         if(Math.abs(left)<1e-9)continue;
         const pct=(right-left)/Math.abs(left)*100;
         const prior=metric(key+'_drift100','%');
         if(prior==null)continue;
         matches(prior,pct,key+'.drift100',doc.step,1e-5,1e-6);
         r.longShifts.push({key,left,right,pct});
       }
     }
     for(const [key,label]of [['cdp','CDp'],['cdf','CDf'],['cm','CM']]){
       const v=series(key,'');
       if(v&&v.length===cl.length&&v.every(([t],i)=>t===cl[i][0])){
         doc.components??={};doc.components[label]=v.map(v=>v[1]);
       }
     }
     r.unnormalized=true;
   }
   requireValue(r.temperature||doc.values||idx(r.saved)||r.interrupted||r.stopMissing||r.thermalMissing||doc.cache.wall||doc.cache.cut,'record.unsupported');
 }
 function audit(d,ar,doc,plane,g,integrate){
   doc.originalKind=['STAR-CCM+','OpenFOAM','VTK 体网格'].includes(d.kind)?d.kind:'other';
   if(ar){
     if(d.desktop_source!=null)same(d.desktop_source,doc.identity,'desktop_source');
     if(d.scene_source_sha256)same(d.scene_source_sha256,doc.identity,'scene.source');
     if(plane){
       same(plane.region,ar.region,'cut.region');same(plane.selection,ar.volume_id,'cut.selection');
       same(plane.volume_cell_count,ar.cells,'cut.cells');
       if(plane.fields.cp&&plane.fields.pressure&&number(ar.q)&&ar.q>0){
         for(let i=0;i<plane.cell_count;i++){
           matches(plane.fields.cp.values[i],(plane.fields.pressure.values[i]-ar.p_gauge)/ar.q,'cut.Cp',plane.cell_ids[i],1e-5,1e-8);
         }
       }
     }
     if(doc.values)histories(d,ar,doc);
     const b=balance(ar);
     if(b)doc.balance=b;else doc.mass=null;
     if(g)wall(doc,d,ar,g,integrate);
     verifyWindows(d,ar,doc);
     requireValue(Array.isArray(d.evidence)&&d.evidence.some(t=>t?.sha256===ar.source),'sim.evidence');
   }
   if(!ar&&!plane&&!g&&!doc.values&&!doc.meshOnly&&!doc.noFrame&&
      (!doc.monitorHistory||doc.monitorHistory.invalid||doc.monitorHistory.legacy))diagnosticRecord(d,doc);
   recordDetails(d,doc);
   fieldExtrema(doc);
   if(d.run_id)doc.run=d.run_id;
   const flagged=d.findings.filter(x=>x.status==='FAIL');
   doc.archivedFailures=flagged.slice(0,16).map(t=>({rule:/^[A-Za-z0-9._-]{1,80}$/.test(t.rule)?t.rule:'record',title:String(t.title||'').slice(0,140)}));
   doc.archiveFailed=[d.verdict,ar?.verdict,d.first_review?.status,d.first_review?.original_status].includes('FAIL')||flagged.length>0;
   doc.failedChecks=Object.entries(doc.checks||{}).filter(([k,v])=>v==='FAIL').map(([k])=>k);
   doc.failedGates=Object.entries(ar?.checks||{}).filter(([k,v])=>v===false).map(([k])=>k);
   doc.unverifiedChecks=Object.entries(doc.checks||{}).filter(([k,v])=>v==='MISSING').map(([k])=>k);
   doc.recordIncomplete=!!(ar&&ar.numerical_screen==='INCOMPLETE'||d.first_review?.status==='INCOMPLETE'||d.verdict==='INCOMPLETE');
   doc.recordWarning=d.verdict==='WARNING'||d.first_review?.status==='WARNING'||d.findings.some(x=>x.status==='WARNING');
   doc.inputVerdict=['FAIL','PASS','WARNING','INCOMPLETE'].includes(d.verdict)?d.verdict:'UNVERIFIED';
   if(doc.cache.cut)doc.section={axis:doc.cache.cut.axis,normal:doc.cache.cut.normal,distance:doc.cache.cut.pos,pieces:doc.cache.cut.ids.length};
   if(g&&d.surface)doc.fieldDigest=d.surface.content_sha256;
   if(plane)doc.planeDigest=d.volume_frame.receipt.plane_sha256;
   return doc;
 }
 const api=Object.freeze({audit,fieldSummary,peakEvidence,center,location,bracket});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else root.CFDObservations=api;
})(globalThis);
