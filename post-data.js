/* Bind optional post-processing layers to the accepted record, never to a file name. */
'use strict';
(function(root){
 const M=typeof module!=='undefined'&&module.exports?require('./post-math.js'):root.PostMath;
 const ok=(v,msg='后处理数据核对失败')=>{if(!v)throw Error(msg)};
 const num=v=>Number.isFinite(v)&&Math.abs(v)<1e60;
 const idx=v=>Number.isSafeInteger(v)&&v>=0;
 const vec=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(num);
 const eq=(x,y,e=2e-8)=>num(x)&&num(y)&&Math.abs(x-y)<=Math.max(1e-12,e*Math.max(Math.abs(x),Math.abs(y)));
 const positive=v=>num(v)&&v>0;
 const meta={
   cell_quality:['原生体单元质量','Cell quality','1','须导入按原体单元序号对应的质量表。'],
   vn:['法向速度','Normal velocity','m/s','V · n · 使用所选的有向单位法向'],
   massflow:['片段质量流量','Piece mass flux','kg/s','ρ (V · n) A · 相交片段的质量流量'],
   reverse:['反向流动','Reverse flow','1','V · n < 0 标为 1，其余为 0'],
   pressure:['表压','Gauge pressure','Pa','Pressure · 原始面或单元值'],
   p_abs:['绝对静压','Static absolute pressure','Pa','p + Pref · 存档参考压力与表压之和'],
   density:['密度','Density','kg/m³','Density · 原始面或单元值'],
   temperature:['静温','Static temperature','K','Temperature · 原始面或单元值'],
   u:['速度 X','Velocity X','m/s','U_Velocity'],v:['速度 Y','Velocity Y','m/s','V_Velocity'],w:['速度 Z','Velocity Z','m/s','W_Velocity'],
   speed:['速度模','Speed','m/s','|V| · 三分量模'],
   stream_velocity:['流向速度','Streamwise velocity','m/s','V · e∞'],
   wall_distance:['壁面距离','Wall distance','m','WallDistance · 原始体单元值'],
   p_kinematic:['运动压力','Kinematic pressure','m²/s²','OpenFOAM 运动压力'],
   mach:['马赫数','Mach','1','Ma = |V| / √(γRT) · 定比热理想气体'],
   cp:['压力系数','Cp','1','(p − p∞) / (ρref Vref² / 2) · 采用同一压力零点'],
   pt:['绝对总压','Absolute total pressure','Pa','p₀,abs = pabs (1 + (γ−1)Ma²/2)^(γ/(γ−1)) · 定比热理想气体，绝对坐标系等熵滞止'],
   pt_gauge:['总压','Total pressure','Pa','p₀ = p₀,abs − pref · 静止坐标系，无重力静压修正'],
   dynamic:['局部动压','Dynamic pressure','Pa','q = ρ |V|² / 2 · 原始单元密度与速度。与参考动压分开'],
   mu:['动力黏度','Molecular viscosity','Pa·s','μ · 物性定义为常黏度或按存档 Sutherland 参数和局部温度计算'],
   mu_t:['湍流动力黏度','Turbulent viscosity','Pa·s','μt · TurbulentViscosity 原始单元存储'],
   mu_eff:['有效黏度','Effective viscosity','Pa·s','μeff · EffectiveViscosity 原始单元存储'],
   mu_ratio:['湍流黏度比','Turbulent viscosity ratio','1','μt / μ · 逐单元分子黏度必须为正'],
   omega:['比耗散率','Specific dissipation rate','s⁻¹','ω · SpecificDissipationRate · 仅限实际求解并保存的原生数据'],
   tke:['湍流动能','Turbulent kinetic energy','m²/s²','k · 需要实际求解并存档的 k，SA 模型不能补造'],
   enthalpy:['静焓','Static enthalpy','J/kg','StaticEnthalpy 原始单元存储 · 焓零点由材料定义'],
   total_h:['总焓','Total enthalpy','J/kg','TotalEnthalpy 原始单元存储 · 与静焓独立核对'],
   re_wall:['局部雷诺数 · 壁距','Local Reynolds number · wall distance','1','ρ |V| d壁 / μ · 采用原生最小壁距，不等于 Y⁺ 或沿程 Rex'],
   re_ref:['局部雷诺数 · 参考长','Local Reynolds number · reference length','1','ρ |V| Lref / μ · 局部状态，Lref 取已验证的参考长度'],
   entropy:['比熵 · 材料基准','Specific entropy','J/(kg·K)','需要熵零点、成分和材料定义，或原生比熵'],
   delta_s:['相对来流熵增','Entropy change','J/(kg·K)','s − s∞ = cp ln(T/T∞) − R ln(pabs/p∞) · 同一组成、定比热理想气体'],
   pt_recovery:['局部总压恢复系数','Total pressure recovery','1','p₀,abs / p₀,∞ · 以来流绝对总压作分母'],
   pt_loss:['局部总压损失系数','Total pressure loss coefficient','1','(p₀,∞ − p₀,abs) / q∞ · 参考动压为正，保留符号'],
   prism_code:['棱柱层原始标识','Prism storage code','1','PrismLayerCells 整数原值，不能直接当作层数'],
   grad_v:['速度梯度张量模','Velocity gradient magnitude','s⁻¹','‖∇V‖F = √Σ(∂Vi/∂xj)² · 三维共享面邻域重构'],
   tt:['总温','Total temperature','K','T₀ = T (1 + (γ−1)Ma²/2) · 定比热理想气体'],
   grad_p:['压力梯度幅值','|∇p|','Pa/m','压力原值 · 三维共享面邻域，距离平方反比加权最小二乘'],
   grad_p_apparent:['存档表观压力梯度幅值','Apparent pressure gradient','Pa/m','|ApparentPressureGradient| · 原生向量取模，保留原生定义，未假定等于 ∇p'],
   grad_rho:['密度梯度幅值','|∇ρ|','kg/m⁴','密度原值 · 三维共享面邻域加权最小二乘'],
   vort:['涡量幅值','Vorticity','s⁻¹','|∇×V| · 三维速度梯度重构'],
   vort_x:['涡量 X','Vorticity X','s⁻¹','∂w/∂y − ∂v/∂z'],vort_y:['涡量 Y','Vorticity Y','s⁻¹','∂u/∂z − ∂w/∂x'],vort_z:['涡量 Z','Vorticity Z','s⁻¹','∂v/∂x − ∂u/∂y'],
   qcriterion:['Q 准则','Q criterion','s⁻²','(‖Ω‖² − ‖S‖²) / 2 · 速度梯度的反对称与对称部分。可压缩时与含散度项的第二不变量有区别'],
   divergence:['速度散度','Divergence','s⁻¹','∇·V · 三维速度梯度矩阵迹'],
   shear:['壁面剪应力模','Wall shear','Pa','|τw| · 原面剪切力除以面积向量模'],
   tau_x:['壁面剪应力 X','Wall shear X','Pa','τw = −WallShear / |A| · 流体作用于固体，力分项已独立复核'],
   tau_y:['壁面剪应力 Y','Wall shear Y','Pa','τw = −WallShear / |A| · 流体作用于固体'],
   tau_z:['壁面剪应力 Z','Wall shear Z','Pa','τw = −WallShear / |A| · 流体作用于固体'],
   cf:['流向摩擦系数','Streamwise Cf','1','Cf = (τw · e∞) / q∞ · 带符号投影，负值需结合局部流向核实'],
   yplus:['壁面 Y⁺','Wall Y⁺','1','按当前字段来源查看。相邻单元法使用 ρowner u* y / μ，不能代替逐面实测表。'],
   lift_density:['升力面密度','Lift per area','N/m²','压力和剪切力对已核实升力轴的带符号投影'],
   drag_density:['阻力面密度','Drag per area','N/m²','压力和剪切力对已核实阻力轴的带符号投影']
 };
 const flight=typeof module!=='undefined'&&module.exports?require('./flight-data.js'):root.CFDFlightData;
 Object.assign(meta,flight.meta);
 const gradientNames=['grad_p','grad_p_apparent','grad_rho','vort','qcriterion','vort_x','vort_y','vort_z','divergence'];
 const cellNative={tke:'TurbulentKineticEnergy',omega:'SpecificDissipationRate',mu_t:'TurbulentViscosity',mu_eff:'EffectiveViscosity',enthalpy:'StaticEnthalpy',total_h:'TotalEnthalpy',prism_code:'PrismLayerCells'};
 const more=['pt_gauge','dynamic','mu','mu_ratio','re_wall','re_ref','delta_s','pt_recovery','pt_loss',...Object.keys(cellNative)];
 gradientNames.push('grad_v');
 for(const [k,key,en,s,u]of [['p','压力','Pressure','p','Pa/m'],['rho','密度','Density','ρ','kg/m⁴'],['u','速度','Velocity','u','s⁻¹'],['v','速度','Velocity','v','s⁻¹'],['w','速度','Velocity','w','s⁻¹']]){
    for(const a of 'xyz'){
      const n=k+'_'+a,formula='∂'+s+'/∂'+a;
      meta[n]=[key+'梯度 '+formula,en+' gradient '+formula,u,formula+' · 按三维共面邻接原始体心，用距离平方倒数加权最小二乘重构。边界为单侧邻域'];
      gradientNames.push(n);
    }
 }
 const checkValues=(dict,n,allowed)=>{
   for(const [key,values]of Object.entries(dict)){
     ok(allowed.includes(key)&&Array.isArray(values)&&values.length===n&&values.every(x=>num(x)||x===null),'场值数目、单位或范围异常');
   }
 };
 function references(p,doc){
   const r=p?.references||{},m=doc.monitorHistory;
   for(const [k,v]of Object.entries(r)){
     ok(['P','Pg','Pref','T','R','gamma','mu','L','Ma','direction','rho','speed','area','force_pressure','scale','reference_report',
       'q','Re','flow_angle_xz','gas_speed','pt_infty','cp_gas','TRef','muRef','S'].includes(k));
     ok(k==='direction'?vec(v,3)&&eq(M.mag(v),1):k==='scale'?['report','external_review'].includes(v):num(v));
     if(doc.mesh?.values?.[k]&&['P','Pg','Pref','T','R','gamma','mu','L','Ma'].includes(k))ok(eq(v,doc.mesh.values[k].value));
   }
   if(r.q!=null)ok(positive(r.q)&&eq(r.q,.5*r.rho*r.speed**2));
   if(r.cp_gas!=null)ok(positive(r.R)&&r.cp_gas>r.R&&eq(r.gamma,r.cp_gas/(r.cp_gas-r.R)));
   if(r.scale==='report'){
     ok(m?.state==='paired'&&eq(m.reference.area_m2,r.area)&&eq(m.reference.velocity_m_s,r.speed)&&
       eq(m.reference.density_kg_m3,r.rho)&&eq(m.reference.pressure_Pa,r.force_pressure)&&M.dist(m.flow,r.direction)<1e-8);
   }
   return r;
 }
 function verifyWall(s,extra,g,d,doc,r){
   const n=g.p.length;
   ok(extra.schema==='CFDLens.WallMap/1'&&extra.source===doc.identity&&extra.step===doc.step&&
     extra.region===s.region_id&&extra.fv===s.fv_region_id&&extra.count===n&&extra.mode===s.face_id_kind&&
     extra.surface_hash===d.surface.content_sha256&&extra.groups.length===g.groups.length);
   ok([extra.areas,extra.normals,extra.centers,extra.owners].every(v=>Array.isArray(v)&&v.length===n));
   ok(extra.owners.every(v=>idx(v)&&(!doc.cells||v<doc.cells)));
   checkValues(extra.fields,n,['cp','p_abs','cf','shear','tau_x','tau_y','tau_z','lift_density','drag_density']);
   const f=extra.fields;
   const axes=Object.fromEntries((doc.monitorHistory?.series||[]).map(t=>[t.key,t]));
   const sums={cl:0,cd:0,cdp:0,cdf:0};
   const invalid=new Set(extra.invalid);
   for(let j=0;j<extra.groups.length;j++){
     const z=extra.groups[j],a=s.groups[j];
     ok(z.boundary===a.boundary_id&&z.fv===a.fv_boundary_id&&z.group===a.group_id&&z.start===a.start&&z.count===a.count&&z.name===a.name);
   }
   let total=0;
   for(let i=0;i<n;i++){
     const area=extra.areas[i],normal=extra.normals[i],center=extra.centers[i];
     if(invalid.has(i)){ok(area===null&&!extra.forceVerified);continue}
     const metric=M.polygon(g.p[i].map(k=>g.v[k]));
     ok(metric&&positive(area)&&vec(normal,3)&&vec(center,3)&&eq(metric.area,area,1e-8)&&
       M.dist(metric.normal,normal)<1e-6&&M.dist(metric.center,center)<1e-8,'原始面积、法向或中心未通过复核');
     total+=area;
     const pressure=g.f.pressure?.[i];
     if(f.cp)ok(eq(f.cp[i],(pressure-r.Pg)/r.q),'Cp 的压力基准不一致');
     if(f.p_abs)ok(eq(f.p_abs[i],pressure+r.Pref));
     if(extra.forceVerified){
       const t=[f.tau_x[i],f.tau_y[i],f.tau_z[i]];
       const traction=M.plus(M.mul(normal,pressure-r.force_pressure),t);
       ok(vec(t,3)&&eq(f.shear[i],M.mag(t))&&eq(f.cf[i],M.dot(t,r.direction)/r.q));
       const lift=M.dot(axes.cl.axis,traction),drag=M.dot(axes.cd.axis,traction);
       ok(eq(lift,f.lift_density[i])&&eq(drag,f.drag_density[i]));
       sums.cl+=lift*area;sums.cd+=drag*area;
       sums.cdf+=M.dot(axes.cd.axis,t)*area;
       sums.cdp+=M.dot(axes.cd.axis,normal)*(pressure-r.force_pressure)*area;
     }
   }
   ok(eq(total,extra.area));
   if(extra.forceVerified){
     for(const k of Object.keys(sums)){
       const x=sums[k]/(r.q*r.area);
       ok(eq(x,extra.integrals[k])&&Math.abs(x-axes[k].last)<=1e-7,'载荷复积分与原始报告不符');
     }
   }else ok(!f.cf&&!f.tau_x&&!f.lift_density&&!f.drag_density);
 }
 function verifyPlane(p,extra,g,hash,r){
   const n=g.p.length;
   ok(extra.source===p.sha256&&extra.step===p.step&&extra.region===p.region&&extra.id===p.selection&&
      extra.count===n&&extra.hash===hash&&extra.unique===new Set(g.ids).size);
   checkValues(extra.fields,n,['cp','p_abs','pt','tt',...gradientNames,...more]);
   for(const [key,native]of Object.entries(cellNative))if(extra.fields[key]){
      const c=extra.native?.columns?.[key];
      ok(c?.field===native&&idx(c.record)&&c.count===p.volume_cell_count&&extra.native.region===Number(p.selection.slice(1)),'原生补充场缺少一致的存储身份');
   }
   if(extra.thermoBasis&&(extra.fields.tt||extra.fields.pt))ok(extra.thermoBasis==='constantCp'&&positive(r.cp_gas));
   if(extra.stats){
     ok(extra.stats.source===p.sha256&&extra.stats.count===p.volume_cell_count&&extra.stats.selected===extra.unique&&
       extra.stats.neighbours>0&&extra.stats.version==='closed-centroids-1'&&extra.centers?.length===n&&
       extra.neighbours?.length===n&&extra.quality?.length===n);
   }
   const f=extra.fields;
   for(let i=0;i<n;i++){
     if(f.cp)ok(eq(f.cp[i],(g.f.pressure[i]-r.Pg)/r.q));
     if(f.p_abs)ok(eq(f.p_abs[i],g.f.pressure[i]+r.Pref));
     const factor=1+.5*(r.gamma-1)*g.f.mach?.[i]**2;
     if(f.tt)ok(eq(f.tt[i],g.f.temperature[i]*factor));
     if(f.pt)ok(eq(f.pt[i],(f.p_abs||g.f.p_abs)[i]*factor**(r.gamma/(r.gamma-1))));
     if(f.dynamic)ok(eq(f.dynamic[i],.5*g.f.density[i]*g.f.speed[i]**2));
     if(f.pt_gauge)ok(eq(f.pt_gauge[i],f.pt[i]-r.Pref));
     if(f.pt_recovery)ok(eq(f.pt_recovery[i],f.pt[i]/r.pt_infty));
     if(f.pt_loss)ok(eq(f.pt_loss[i],(r.pt_infty-f.pt[i])/r.q));
     if(f.mu_ratio)ok(positive(f.mu[i])&&eq(f.mu_ratio[i],f.mu_t[i]/f.mu[i]));
     if(f.delta_s)ok(eq(f.delta_s[i],r.cp_gas*Math.log(g.f.temperature[i]/r.T)-r.R*Math.log((f.p_abs||g.f.p_abs)[i]/r.P),2e-7));
     if(f.grad_v?.[i]!=null){
       const m=['u_x','u_y','u_z','v_x','v_y','v_z','w_x','w_y','w_z'].map(k=>f[k][i]);
       ok(m.every(num)&&eq(f.grad_v[i],Math.hypot(...m))&&eq(f.divergence[i],m[0]+m[4]+m[8]));
     }
     if(extra.stats){
       ok(idx(extra.neighbours[i])&&num(extra.quality[i])&&(!extra.centers[i]||vec(extra.centers[i],3)));
       if(f.vort?.[i]!=null)ok(extra.neighbours[i]>=3&&extra.quality[i]>1e-10&&eq(f.vort[i],Math.hypot(f.vort_x[i],f.vort_y[i],f.vort_z[i])));
     }
   }
 }
 function layer(g,s,wall,key,extra=null){
   const data={...g,f:{...g.f,...extra?.fields},wall,key,extra,step:s.step,region:s.region,regionId:s.region_id||Number(String(s.selection).slice(1)),
     source:s.sha256,closed:s.coverage===1,pieceAreas:s.piece_areas,metadata:{},excluded:s.excluded_cell_ids?.length||0};
   for(const [k,v]of Object.entries(s.fields))data.metadata[k]={derived:!!v.derived,definition:String(v.definition||v.description||'').slice(0,360),method:v.method};
   for(const k of Object.keys(extra?.fields||{})){
     const raw=extra?.native?.columns?.[k];
     data.metadata[k]={derived:!raw,definition:meta[k]?.[3]+(raw?' · #'+raw.record:''),record:raw?.record};
   }
   if(!wall){
     ok(vec(s.piece_areas,s.cells.length)&&s.piece_areas.every(positive)&&vec(g.normal,3)&&eq(M.mag(g.normal),1),'原始截面面积或法向无效');
     data.label=g.axis.toUpperCase()+' = '+Number(g.pos.toPrecision(7))+' m';
   }
   return data;
 }
 function basic(g,wall,key){
   const areas=wall?g.area:g.p.map(p=>M.polygon(p.map(i=>M.world({...g,wall:false},g.v[i])))?.area);
   return {...g,wall,key,pieceAreas:areas,label:wall?'壁面':g.axis?.toUpperCase()+' = '+g.pos+' m',metadata:{},preview:true};
 }
 async function bind(d,doc,wall,plane,{hash,inflate,adapt,parse}){
   const p=d.post_fields,errors=[],z={errors,planes:[],references:{},notes:{},native:false};
   const decoded=async (data,n,sha)=>{const b=await inflate(data,n);ok(await hash(b)===sha,'digest');return parse(b)};
   const unwrap=async a=>{ok(a?.encoding==='zlib+base64'&&a.bytes<=33554432&&/^[a-f0-9]{64}$/.test(a.sha256));return decoded(a.data,a.bytes,a.sha256)};
   if(p){
     try{
       ok(p.schema==='CFDLens.PostFields/1'&&p.source===doc.identity&&d.desktop_source===p.source);
       z.references=references(p,doc);z.native=true;
       for(const [k,t]of Object.entries(p.notes||{}))if(['wall','plane','stencil','extra','volume','quality'].includes(k)&&typeof t==='string')z.notes[k]=t.slice(0,300);
     }catch(e){errors.push('附加场来源或参考量不符');z.native=false}
   }
   if(wall){
     let info=null;
     if(z.native&&p.wall)try{
       const raw=await unwrap(p.wall);
       verifyWall(wall,raw,doc.cache.wall,d,doc,z.references);info=raw;
     }catch(e){errors.push('附加壁面量未载入 · '+String(e.message).slice(0,100))}
     z.wall=layer(doc.cache.wall,wall,true,'wall',info);
     z.wall.boundaries=wall.groups.map(v=>v.boundary_id);
     if(z.native&&p.wing_tables)try{
       const a=await unwrap(p.wing_tables);
       ok(a.source===doc.identity&&a.step===doc.step&&a.surface_hash===doc.fieldDigest&&a.sections.length<=64);
       let count=0;
       for(const t of a.sections){
         ok(idx(t.table)&&idx(t.plane)&&z.wall.boundaries.includes(t.boundary)&&num(t.y)&&eq(t.reference_q,z.references.q)&&
            eq(t.p_inf,z.references.Pg)&&t.kind==='saved_vertex_table'&&Array.isArray(t.rows)&&t.rows.length>=6&&
            (count+=t.rows.length)<=30000&&t.rows.every(v=>vec(v,5)&&Math.abs(v[1]-t.y)<1e-9&&
              Math.abs((v[3]-t.p_inf)/t.reference_q-v[4])<1e-9*Math.max(1,Math.abs(v[4]))));
       }
       z.tables=a.sections;
       z.tableNotes=a.notes?.map(t=>String(t.reason).slice(0,150)).slice(0,8)||[];
     }catch(e){errors.push('原生翼面采样表未通过来源或定义复核')}
   }
   if(plane){
     async function frame(g,data,payload,stamp){
       let info=null;
       if(payload&&z.native)try{
         const candidate=await unwrap(payload);verifyPlane(data,candidate,g,stamp,z.references);info=candidate;
       }catch(e){errors.push('附加截面量未载入 · '+String(e.message).slice(0,100))}
       const x=layer(g,data,false,'plane-'+stamp,info);x.hash=stamp;return x;
     }
     if(plane.piece_areas){
       z.planes.push(await frame(doc.cache.cut,plane,p?.plane,doc.planeDigest));
     }else z.planes.push(basic(doc.cache.cut,false,'current'));
     const archive=d.post_sections;
     if(z.native&&Array.isArray(archive)&&archive.length<=7){
       let bytes=0;
       for(const t of archive){
         if(!t||t.source!==doc.identity||t.step!==doc.step||t.selection!==plane.selection||t.region!==plane.region||
            !idx(t.plane_bytes)||t.plane_bytes>36*1048576||typeof t.data!=='string'||!/^[0-9a-f]{64}$/.test(t.plane_sha256)||
            (bytes+=t.data.length+(t.extra?.data?.length||0))>51*1048576){errors.push('历史截面类型、归属或容量未核实');continue}
         z.planes.push({lazy:true,key:'plane-'+t.plane_sha256,label:String(t.axis).toUpperCase()+' = '+Number(Number(t.coord).toPrecision(7))+' m',
           hash:t.plane_sha256,load:async()=>{
             const s=await decoded(t.data,t.plane_bytes,t.plane_sha256);
             const unique=new Set(s.cell_ids),excluded=s.excluded_cell_ids||[];
             ok(s.sha256===t.source&&s.region===t.region&&s.step===t.step&&s.selection===t.selection&&s.volume_cell_count===plane.volume_cell_count&&
               s.axis===t.axis&&s.coord_m===t.coord&&Array.isArray(excluded)&&excluded.every(i=>idx(i)&&!unique.has(i))&&
               new Set(excluded).size===excluded.length&&s.source_cell_count===unique.size+excluded.length,'截面记录身份不符');
             if(s.axis==='n')ok(vec(t.normal,3)&&M.dist(s.plane_normal,M.unit(t.normal))<1e-8);
             return frame(adapt(s,false),s,t.extra,t.plane_sha256);
           }});
       }
     }
   }
   if(d.tunnel_attachment?.encoding==='utf-8'){
     const file=d.tunnel_attachment;
     if(typeof file.text==='string'&&file.text.length<=5242880&&file.source===doc.identity&&
        await hash(new TextEncoder().encode(file.text))===file.sha256){
        z.tunnelText=file.text;z.tunnelDigest=file.sha256;
     }else z.errors.push('附带测孔表校验失败，未自动加载');
   }
   if(z.wall||z.planes.length){await flight.bind(d,doc,z,{unwrap,hash,inflate});doc.post=z}
   return z;
 }
 const api={meta,bind,layer,basic,verifyWall,verifyPlane,gradientNames,more};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDPostData=api;
})(globalThis);
