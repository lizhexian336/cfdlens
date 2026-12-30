/* Isolated station calculations have their own record identity. Never infer
 * powered machinery from an external-flow nacelle, button label or file name. */
'use strict';
(function(root){
 const finite=Number.isFinite,pos=x=>finite(x)&&x>0,ok=(x,m)=>{if(!x)throw Error(m)};
 const exact=(v,fields)=>Object.entries(fields).every(([k,x])=>v?.[k]===x);
 const pinned='eed68f2f3fc349da11126c358866043e76febccfc4054cefa0c95ee8f2b7b330';
 const expected={total_pressure:'absolute_Pa',total_temperature:'K',section:'axial_full_annulus',temperature_average:'mass_flux',
    flow_direction:'positive_axial',thermal:'adiabatic_assumption',throughflow:'no_injection_or_bleed'};
 function reduce(r,hash){
    const legacy=r?.schema==='FoamLab.RotorSurvey/1';
    const tp=legacy&&r.profile==='NASA-TP-2879';
    const type=r?.scope;
    ok(legacy||r?.schema==='CFDLens.AxialSurvey/1','只接受独立的转子环带记录 / Axial survey required');
    ok(['isolated_compressor_rotor','isolated_turbine_rotor'].includes(type)&&r.gas?.model==='perfect_constant_cp'&&
        r.machine?.geometry_id&&Number.isSafeInteger(r.machine.rotor_blades)&&r.machine.rotor_blades>0&&
        pos(r.machine.speed_rpm)&&r.point_id&&r.inlet?.point_id===r.point_id&&r.outlet?.point_id===r.point_id&&
        r.inlet.station!==r.outlet.station&&finite(r.inlet.x_m)&&finite(r.outlet.x_m)&&r.outlet.x_m>r.inlet.x_m&&
        r.inlet.frame==='absolute'&&r.outlet.frame==='absolute','需要真实转子、进出口测站、绝对参考系和一致的工况。');
    const c=r.convention,g=r.gas.gamma;
    ok(g>1&&g<=2&&pos(r.gas.R_J_kg_K)&&exact(c,expected)&&pos(c.reference_Pa)&&pos(c.reference_K)&&pos(r.orifice_kg_s),'检查温压参考、气体、流向、绝热与无引气条件。');
    ok(['energy_equivalent','mass_flux'].includes(c.pressure_average),'总压加权方式未声明。');
    if(tp)ok(hash===pinned&&c.basis==='standard_day_corrected'&&c.pressure_average==='energy_equivalent'&&r.machine.speed_basis==='nominal_design',
            'NASA 标准日归算记录与已核实样本字节不一致。');
    else ok(c.basis==='actual'&&r.machine.speed_basis==='measured'&&r.source?.reference&&r.source?.locator&&/^[a-f0-9]{64}$/.test(r.source?.input_sha256),
       '所选文件需要实际转速、原始测量来源、定位及摘要。');
    const e=(g-1)/g;
    function integral(s){
       let mass=0,P=0,H=0,area=0,momentum=0,pressure=0;
       if(tp){
          const t=s.moments;
          ok(t?.rings===9&&pos(t.mass_kg_s)&&pos(t.mass_pt_power_kg_s)&&pos(t.mass_Tt_kg_K_s),'九环带加权矩不完整。');
          mass=t.mass_kg_s;P=t.mass_pt_power_kg_s;H=t.mass_Tt_kg_K_s;
          area=momentum=pressure=null;
       }else{
          const rings=s.bands;
          ok(Array.isArray(rings)&&rings.length>1&&rings.length<=256&&new Set(rings.map(q=>q.id)).size===rings.length,'需要 2–256 个互异的环带。');
          for(const t of rings){
             ok(t.id!=null&&[t.area_m2,t.rho_kg_m3,t.vz_m_s,t.pt_Pa,t.tt_K].every(pos),'需要真实正向环带、绝对总量和密度。存在回流时请用原始截面分向积分。');
             const m=t.area_m2*t.rho_kg_m3*t.vz_m_s;
             mass+=m;area+=t.area_m2;
             P+=m*(c.pressure_average==='energy_equivalent'?(t.pt_Pa/c.reference_Pa)**e:t.pt_Pa);
             H+=m*t.tt_K;momentum+=m*t.vz_m_s;
             if(pressure!=null&&pos(t.ps_Pa)&&pos(c.ambient_Pa))pressure+=(t.ps_Pa-c.ambient_Pa)*t.area_m2;else pressure=null;
          }
       }
       const pt=c.pressure_average==='energy_equivalent'?c.reference_Pa*(P/mass)**(1/e):P/mass,tt=H/mass;
       ok([mass,pt,tt].every(pos),'测站积分异常');
       return {mass,pt,tt,area,momentum,pressure};
    }
    const a=integral(r.inlet),b=integral(r.outlet),pr=b.pt/a.pt,tr=b.tt/a.tt;
    const compressor=type==='isolated_compressor_rotor';
    ok(compressor?pr>1&&tr>1:pr<1&&tr<1,'压温变化与所声明叶排不符。');
    const eta=compressor?(pr**e-1)/(tr-1):(1-tr)/(1-pr**e);
    ok(eta>0&&eta<=1,'效率不在绝热模型可用范围，不裁剪为 100%。');
    const theta=Math.sqrt(a.tt/c.reference_K),speed=r.machine.speed_rpm;
    const flux=a.pressure!=null&&b.pressure!=null?b.momentum+b.pressure-a.momentum-a.pressure:null;
    return {id:r.point_id,source:r.source,hash,geometry:r.machine.geometry_id,type,inlet:a,outlet:b,pr,tr,eta,reported:r.reported||null,
     correctedFlow:tp?r.orifice_kg_s:r.orifice_kg_s*theta*c.reference_Pa/a.pt,
     measuredRPM:tp?null:speed,correctedRPM:tp?null:speed/theta,nominalRPM:tp?speed:null,
     relativeMass:(b.mass-a.mass)/r.orifice_kg_s,axialFlux:flux,netThrust:null,
     pressureMean:c.pressure_average,thermal:'adiabatic_assumption',basis:c.basis,assessment:'review_only'};
 }
 function run(batch,hash){
   const rows=batch?.schema==='FoamLab.RotorPoints/1'?batch.records:[batch];
   ok(Array.isArray(rows)&&rows.length>0&&rows.length<=32,'转子测站数量不符。');
   return rows.map(v=>reduce(v,hash));
 }
 function mount({host,T,esc,save}){
   const R=CFDEngineeringReport,L=(cn,en)=>T(en,cn);
   host.innerHTML=`<details class="ev-panel" id="duRotorBox"><summary>${L('独立转子试验 · 压气机与涡轮效率','Isolated rotor surveys · compressor / turbine')}</summary>
    <div class="ar-buttons"><button type="button" id="duRotorImport">${L('选择环带 JSON','Load survey JSON')}</button>
    <button id="duRotorRef" type="button" ${window.CFDLocalRotor?'':'hidden'}>${L('复核 Rotor 67 测量归算','Review Rotor 67 survey')}</button>
    <button id="duRotorOut" type="button" disabled>${L('输出归算 CSV','Export CSV')}</button><input type="file" id="duRotorFile" hidden accept=".json"></div>
    <p>${L('此处只分析单独导入的绝对系转子测量，独立于上方流场。无引气、绝热、定比热。缺少功、参考量或测点时不推算。','These imported axial surveys are separate from the CFD record. They require absolute states, a single rotor, constant heat capacity, no bleed and adiabatic operation.')}</p>
    <div id="duRotorResult"></div></details>`;
   const get=id=>document.getElementById('duRotor'+id);
   const show=async bytes=>{
      get('Out').disabled=true;get('Result').textContent='';
      try{
        ok(bytes.byteLength<=1200000,'转子记录过大');
        const hash=await CFDReportFiles.signature(bytes),res=run(JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(bytes)),hash);
        const columns=[L('点位','Point'),'ṁcorr kg/s','Pt₂/Pt₁','Tt₂/Tt₁','ηtt',L('登记效率','Reported η'),L('修正转速','RPMcorr'),L('名义转速','Nominal RPM'),'Δṁ / ṁref','ΔFflux / N'];
        const rows=res.map(t=>[t.id,t.correctedFlow,t.pr,t.tr,t.eta,t.reported?.eta_tt,t.correctedRPM,t.nominalRPM,t.relativeMass,t.axialFlux]);
        const note=hash===pinned?L('NASA TP-2879 表 III–V 的本地九环带加权矩，已折合，压力为能量等价值。近峰登记值 0.93 与另一份识别 0.95 有分歧。没有实测折合转速，不对整级或失速裕度作判断。','NASA TP-2879 tables III–V. Standard-day, energy-equivalent pressure. Near-peak transcription 0.93 vs 0.95 is unresolved. No measured corrected RPM or stage claim.'):
          L('依据导入的工况声明归算。外部测量身份未经独立认证。','External measurement claims are operator-supplied.');
        get('Result').innerHTML=R.table(columns,rows)+'<p>'+esc(note)+'</p><p>ηc = (π^[(γ−1)/γ] − 1) / (τ − 1)　 ·　 ηt = (1 − τ) / (1 − π^[(γ−1)/γ])</p><p>SHA-256 '+esc(hash)+'</p>';
        get('Out').disabled=false;get('Out').onclick=()=>save(R.csv([['origin',hash],columns,...rows]),'CFDLens-Rotor.csv','text/csv');
      }catch(e){get('Result').textContent=e.message}
   };
   get('Import').onclick=()=>get('File').click();
   get('File').onchange=async()=>{const f=get('File').files[0];get('File').value='';if(!f)return;if(f.size>1200000){get('Result').textContent='1.2 MB max';return}await show(await f.arrayBuffer())};
   get('Ref').onclick=()=>show(Uint8Array.from(atob(window.CFDLocalRotor),x=>x.charCodeAt(0)));
 }
 const api={reduce,run,mount,pinned};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDRotor=api;
})(globalThis);
