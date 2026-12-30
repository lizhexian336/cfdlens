/* An editable what-if view. The immutable desktop receipt keeps the original
 * screening inputs. User trials are separately identified in the worksheet. */
'use strict';
window.CFDWallUI=function({T,esc,save,go,selectEvidence,meshUI}){
 const W=window.CFDWallFeedback,$=id=>document.getElementById(id),root=$('wallFeedback');
 const sessions=new WeakMap(),locale=()=>T('en','zh'),num=(v,p=7)=>Number.isFinite(v)?String(Number(v.toPrecision(p))):'—';
 const um=x=>x>0?num(x*1e6)+' μm':'—',mm=x=>x>0?num(x*1e3)+' mm':'—';
 let doc,session,view,screen,point,disabled=false;
 function get(a){
   if(!sessions.has(a))sessions.set(a,{settings:{...W.defaults},open:!!a.wallTable,index:null,modified:false});
   return sessions.get(a);
 }
 const badge=(key,body)=>`<span class="yp-tag yp-${key}">${esc(body)}</span>`;
 const card=(label,value)=>`<div><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
 const btn=(id,text,cls='')=>`<button type="button" id="${id}" class="${cls}">${esc(text)}</button>`;
 function textForSource(m){
   return ({owner_cells:T('Reconstructed from the saved owner cell','相邻体单元同源复算'),export:T('Stored wall field or export','存档壁面场或配对附表'),
     table:T('User wall table','用户壁面表'),derived:T('Derived wall field','派生壁面场'),sample:T('Bundled field','随包壁面场')})[m]||'';
 }
 function field(k,label,value,step='any',placeholder=''){
   return `<label>${esc(label)}<input id="yp-${k}" type="number" inputmode="decimal" step="${step}" value="${value??''}" placeholder="${esc(placeholder)}"></label>`;
 }
 function configForm(){
   const c=session.settings,s=screen.s,H=s.H;
   return `<form id="ypConfig" novalidate>
     <div class="yp-inputs">
       ${field('target',T('Target Y⁺','目标 Y⁺'),c.target)}
       ${field('lower',T('Lower limit','筛查下界'),c.lower)}
       ${field('upper',T('Upper limit','筛查上界'),c.upper)}
       ${field('fraction',T('Centre y / h₁','中心距占比 f'),c.fraction)}
       ${field('rMax',T('Max. rate','增长率上限'),c.rMax)}
       ${field('H',T('Total H · mm','总厚度 H · mm'),c.H==null?'':num(c.H*1e3,12),'any',H?T('Saved ','原档 ')+num(H*1e3):T('Enter H','待补'))}
       ${field('spread',T('Scale warning ×','尺度提示倍数'),c.spread)}
     </div>
     <div class="yp-line"><label class="yp-check"><input id="yp-law" type="checkbox" ${c.geometric?'checked':''}>
       ${T('Independent geometric trial','另建几何级数试算，不改变原增长模式')}</label>
       <div class="yp-actions"><button id="ypRecalc" type="submit">${T('Recalculate','重新反算')}</button>${btn('ypReset',T('Reset trial','恢复试算值'),'plain')}</div></div>
     <div id="ypError" role="alert"></div></form>
     <p class="yp-note">${T('Editable screening band. Confirm the wall treatment before choosing a target. Zero disables the low-side alert. Clearing H reuses a verified saved value if present.',
       '此处为可调设计假设，须先确认近壁处理。下界为零时只查高值。总厚度留空时仅采用有依据的存档值。修改后点“重新反算”。')}</p>`;
 }
 function summaryBar(){
   const t=screen.total,g=screen.s.grid,c=screen.c,x=point,r=x?.trial;
   const title=t.flagged?T('Local Y⁺ · '+t.flagged+' of '+t.count+' faces outside the band','局部 Y⁺ · '+t.count+' 个面中 '+t.flagged+' 个超出试算范围'):
     T('No wall values outside this band','当前范围内未发现超限壁面');
   const alert=t.flagged?badge('review',T('Review','复核')):badge('ok',T('Screen only','试算'));
   const label=x?x.name+' · '+T('Face ','面 ')+x.face+' · Y⁺ '+num(x.yplus,6):'';
   const trial=r?.N?T('Trial only ','仅试算 ')+um(r.h1)+' · '+r.N+T(' layers',' 层')+(r.r?' · r '+num(r.r,6):''):x?.solved?.local?T('Full height ','完整首层 ')+um(x.solved.h1):'';
   const tag=doc.name||doc.family||'';
   return `<div class="yp-line yp-heading">
       <div>${alert}<strong>${esc(title)}</strong><span class="yp-range">${esc('['+num(c.lower)+', '+num(c.upper)+']')}</span>
       <div class="yp-caption">${esc([tag,label,trial].filter(Boolean).join('　/　'))}</div></div>
       <div class="yp-actions">${btn('ypToggle',session.open?T('Collapse','收起反算'):T('Inspect sizing','查看反算'))}
       ${x?.trial?.N&&doc.mesh?btn('ypTransfer',T('Compare in Mesh design','联动网格设计'),'solid'):''}</div>
     </div>`;
 }
 function selectors(){
   const x=point;
   if(!x)return '';
   const b=screen.groups[x.groupIndex];
   const choices=screen.groups.filter(v=>v.flagged>0||v===b).map(a=>`<option value="${a.groupIndex}" ${a===b?'selected':''}>${esc(a.key)} · ${a.flagged} / ${a.count}</option>`).join('');
   const show=screen.s.grid.p&&x.face!=null;
   const patches=b.patches;
   const candidates=patches.map(v=>v.highIndex??v.lowIndex);
   if((!patches.length&&b.flagged)||doc.wallTable){
     for(let i=b.start;i<b.end;i++)if(screen.mask[i])candidates.push(i);
   }
   if(!candidates.includes(x.index))candidates.push(x.index);
   candidates.sort((i,j)=>screen.s.grid.f.yplus[j]-screen.s.grid.f.yplus[i]);
   const visible=candidates.slice(0,500);
   if(!visible.includes(x.index))visible.push(x.index);
   const opts=visible.map(i=>{
     const j=screen.partitionsByFace[i],item=patches[j];
     return `<option value="${i}" ${i===x.index?'selected':''}>${esc((item?T('Patch ','片 ')+(j+1)+' · ':'')+T('Face ','面 ')+screen.s.grid.ids[i]+' · Y⁺ '+num(screen.s.grid.f.yplus[i],6))}</option>`;
   });
   return `<div class="yp-line yp-picker">
      <div class="yp-actions"><label>${T('Wall group','面组')} <select id="ypGroup">${choices}</select></label>
      <label>${T('Local region','局部区域')} <select id="ypRegion">${opts.join('')}</select></label></div>
      <div class="yp-actions">${show?btn('ypLocate',T('Locate face','云图定位')):''}
      ${show&&x.patchCount?btn('ypPatch',T('Outline patch','标出整片')+' · '+x.patchCount):''}
      ${show&&x.patchLimit&&x.patchLimit.index!==x.index?btn('ypLimit',T('Locate limiting face','定位限制面')):''}</div></div>
      ${candidates.length>500?`<p class="yp-note">${T('The selector lists 500 rows. The exported evidence includes every flagged row.','下拉框预览前 500 行。导出的证据包含全部超限面。')}</p>`:''}`;
 }
 function trialTable(x){
   const r=x.trial,l=x.solved.local,base=x.baseline;
   if(!l)return '';
   const row=(title,p,cls,y,limit)=>p&&p.h1?
    `<tr class="${cls}"><th>${esc(title)}</th><td>${um(p.h1)}</td><td>${p.N??'—'}</td><td>${num(p.r,8)}</td><td>${mm(p.H)}</td>
    <td>${mm(p.hn)}</td><td>${num(y,5)}</td><td>${num(limit,5)}</td></tr>`:'';
   const focus=T('Check in a copy','副本试算');
   const n=x.N,nominal=x.nominal;
   const note=x.checkGeometry?T('Check the original stack before reducing the first height. The trial uses the frozen local field.',
     '先看原网格能否连续铺层。下表按冻结的近壁尺度试算，实际效果要在新网格复算后确认。'):
     T('Only the selected region is covered. Validate the new mesh separately.','仅针对当前区域，重划后需要重新核验。');
   return `<div class="yp-table"><table>
     <thead><tr>${[T('Calculation','计算口径'),T('Full h₁','完整首层'),T('Layers','层数'),'r','H',T('Last layer','末层'),T('Est. Y⁺ at selection','选中面预计 Y⁺'),T('Est. Y⁺ at limit','限制面预计 Y⁺')].map(a=>'<th>'+a+'</th>').join('')}</tr></thead><tbody>
     ${row(T('A · saved defaults','A · 原档默认值'),nominal?{h1:nominal,N:n,r:x.archivedRatio,H:x.H,hn:x.archivedRatio&&n?nominal*Math.pow(x.archivedRatio,n-1):null}:null,'',l.nominalPrediction,base?.limitY)}
     ${row(T('B · preserve h₁, cap r','B · 保留首层，限制 r'),base,x.checkGeometry?'yp-compare':'',base?.estimatedY,base?.limitY)}
     ${row(x.scope==='patch'?T('C · local patch trial','C · 连通片试算'):focus,r,'yp-proposed',r?.estimatedY,r?.limitY)}
     ${x.patchCount>1||r?.rule==='hold'||r?.status==='split'?row(T('D · point estimate only','D · 单点反算对照'),x.solved,'',screen.c.target,x.patchLimit?x.solved.h1*screen.c.fraction*x.patchLimit.scale:null):''}
     </tbody></table></div>
     <p class="yp-note">${note} ${x.bounds?.feasible&&r?.predictedMin!=null?
       esc(T('Predicted Y⁺ range on the selected patch ','该片或该点的预计 Y⁺ 范围 ')+num(r.predictedMin,6)+' – '+num(r.predictedMax,6)):''}</p>`;
 }
 function brief(x){
   const cfg=screen.c,s=screen.s;
   if(!x)return `<p>${T('The supplied wall field is within the current design band. No change is suggested.','在当前试算区间内，不生成改网格建议。')}</p>`;
   const t=x.solved.local,g=x.geometry,p=x.patchLimit,advice=W.describe(x,cfg,locale());
   const med=x.median,threshold=x.checkGeometry?T('First check · layer coverage','先核查实际铺层'):T('Local check','局部复核');
   const area=screen.total.area?num(screen.total.flaggedArea/screen.total.area*100,5)+'%':'—';
   const ratio=t?.scaleRatio;
   return `<div class="yp-kpis">
     ${card(T('Selected Y⁺','选中面 Y⁺'),num(x.yplus))}
     ${card(T('Stored wall distance','已存壁距'),mm(x.distance))}
     ${card(T('Faces in patch','同一连通片'),x.patchCount??T('No topology','无拓扑'))}
     ${card(T('Selected area outside band','总超限面积占比'),area)}
     ${card(T('Limiting face','片内限制面'),p?.face??'—')}
     </div>
     <div class="yp-guidance"><strong>${esc(threshold)}</strong>
        <p>${esc(advice.action)}</p>
        ${g?.shape==='transition'?`<p>${esc(T('Owner cell ','相邻单元 ')+g.owner+T(' has no verified unique opposite face. The cause is unconfirmed.',' 未核实到唯一对面。需进一步检查过渡单元和棱柱层终止情况。'))}</p>`:''}
        ${t?.ratio?`<p>${esc(T('Effective / nominal centre distance ','等效壁距 / 名义中心距 ')+num(t.ratio,6)+' ×')+ (med?.normal_height_m?esc(T(' · control full height ',' · 同组对照面完整厚度 ')+um(med.normal_height_m)):'')}</p>`:''}
     </div>
     ${trialTable(x)}
     ${p?.scaleConflict?`<p class="yp-caution">${esc(T('Face ','面 ')+p.face+T(' · height from saved scale ',' · 同源尺度首层 ')+um(p.h1)+T(', shear estimate ','，剪应力估算 ')+um(p.shearHeight)+T('. Check the wall law before comparing.','。两条途径的口径需核对，暂不直接采用薄层值。'))}</p>`:''}
     <ol class="yp-steps">${advice.tasks.map(v=>'<li>'+esc(v)+'</li>').join('')}</ol>
     <details id="ypMath"><summary>${T('Formula, units and original location','公式、代入和原始位置')}</summary><div>
       <p>${esc([x.name,T('Face ','面 ')+x.face,T('Group offset ','组内偏移 ')+x.offset,
            x.owner!=null?T('Cell ','相邻单元 ')+x.owner:'',x.coords?'XYZ ≈ ('+x.coords.map(v=>num(v)).join(', ')+') m':''].filter(Boolean).join(' · '))}</p>
       ${t?`<p>${t.basis==='owner'?`Y⁺ = ρ<sub>owner</sub> u* d / μ = ${num(x.ownerRho)} × ${num(x.ustar)} × ${num(x.distance)} / ${num(x.ownerMu)} = ${num(x.yplus)}`:
       t.basis==='distance'?`ℓν = d / Y⁺ = ${num(x.distance)} / ${num(x.yplus)} m`:
       t.basis==='local_height'?`ℓν = h₁ f<sub>old</sub> / Y⁺ = ${num(x.localH1)} × ${num(x.localFraction)} / ${num(x.yplus)} m`:
       `ℓν = μ / √(ρ |τw|) = ${num(x.mu)} / √(${num(x.rho)} × ${num(x.tau)}) m`}</p>
       <p>y = Y⁺<sub>target</sub> ℓν = ${cfg.target} × ${num(1/t.scale)} m = ${um(t.centre)}　·　 h₁ = y / f = ${um(t.centre)} / ${cfg.fraction} = ${um(t.h1)}</p>
       ${t.shearHeight?`<p>${T('Wall shear cross-check','壁面剪应力对照')} · ρ = ${num(x.rho)} kg/m³ · |τw| = ${num(x.tau)} Pa · μ = ${num(x.mu)} Pa·s · h₁ = ${um(t.shearHeight)} · ${num(ratio,5)} ×</p>`:''}
       ${p?`<p>${T('Limiting point in the connected patch','连通片内限制面')} #${p.face} · Y⁺ = ${num(p.yplus)} · h₁ = ${um(p.h1)} · ${T('Valid local scales','有效近壁尺度')} ${x.patchCovered}/${x.patchCount}</p>`:''}
       ${x.trial?.N?`<p>H = h₁ Σ rⁱ　·　r ≤ ${num(cfg.rMax)}　·　H(N − 1, rmax) = ${num(x.trial.previousH*1000,9)} mm　·　H(N, rmax) = ${mm(x.trial.ceilingH)}　·　H(N, r) = ${mm(x.trial.recovered)}</p>`:''}`:''}
       <p>${s.model==='owner_cells'?T('Ustar, adjacent-cell density and the stored wall-distance field define this reconstruction.','这里使用原档 Ustar、相邻单元密度和 WallDistance 重构。'):''}
       ${T('Wall distance need not be the surface-normal distance to the centroid. The output is a conditional design, never a verified new field.',
       'WallDistance 未必等于体形心的壁面法向距离。结果是有条件的设计估算，尚未在新网格上复算。')}</p>
       ${g?.centroid_normal_m?`<p>${T('Geometric normal projection','几何法向形心距')} ${mm(g.centroid_normal_m)} · ${T('Verified full height','已核实完整层高')} ${um(g.normal_height_m)}</p>`:''}
       <p class="yp-hash">${esc(s.digest||doc.fileDigest||'')}</p>
     </div></details>`;
 }
 function packet(){return W.summary(screen,session.index)}
 function reset(){
   session.settings={...W.defaults};session.index=null;session.modified=false;paint();
 }
 function apply(ev){
   ev.preventDefault();
   const c={},before=session.settings;
   for(const k of ['target','lower','upper','fraction','rMax','H','spread']){
     const el=$('yp-'+k),v=el.value.trim();
     c[k]=k==='H'&&!v&&!el.validity.badInput?null:v?Number(v)*(k==='H'?.001:1):NaN;
   }
   c.geometric=$('yp-law').checked;
   const bad=W.invalid(c);
   if(bad){
     $('ypError').textContent=T('Trial not applied. Use a positive target within the band, 0 < f < 1, rmax ≥ 1, H > 0 and scale factor > 1.',
       '未应用本次输入。目标须为正且在区间内，0 < f < 1，r 上限 ≥ 1，H > 0，尺度倍数 > 1。');
     return;
   }
   const selectIndex=session.index;
   session.settings=c;session.modified=true;
   const next=W.evaluate(doc,c);
   session.index=next.mask[selectIndex]?selectIndex:null;
   if(before.lower!==c.lower||before.upper!==c.upper)session.index=null;
   paint();
 }
 async function exportCSV(onlyPatch){
   const screenAtStart=screen,src=screen.s,c=screen.c,indices=onlyPatch?W.members(screenAtStart,point.index):null;
   const button=$(onlyPatch?'ypPatchCsv':'ypCSV'),caption=button.textContent;
   button.disabled=true;
   const cell=x=>{
     if(x==null)return '';
     if(typeof x==='number')return Number.isFinite(x)?String(x):'';
     let v=String(x);if(/^\s*[=+@-]/.test(v))v="'"+v;return '"'+v.replaceAll('"','""')+'"';
   };
   const cols=['group','face','offset','owner','step','x_m','y_m','z_m','wall_yplus','side','patch','area_m2','distance_m','method','centre_target_m','point_h1_m','nominal_h1_m','H_m','target_yplus','fraction','r_max','trial_h1_m','trial_N','trial_r','control_face','status','source_sha256','field_sha256','rho_owner_kg_m3','ustar_m_s','mu_owner_pa_s','tau_w_pa','rho_wall_kg_m3','mu_wall_pa_s','lower','upper','scale_spread','geometric_trial','band_feasible','trial_y_min','trial_y_max','trial_last_m'];
   const chunks=['\ufeff'+cols.join(',')+'\r\n'],rows=[];
   const n=indices?indices.length:screenAtStart.s.n;
   try{
     for(let a=0;a<n;a++){
       const i=indices?indices[a]:a;
       if(!screenAtStart.mask[i])continue;
       const v=W.select(screenAtStart,i),s=v.solved,t=v.trial;
       rows.push([v.name,v.face,v.offset,v.owner,v.step,...(v.coords||[null,null,null]),v.yplus,s.anomaly,v.patchId,v.area,v.distance,s.local?.basis,s.local?.centre,s.h1,v.nominal,
         t?.H??c.H??v.H,c.target,c.fraction,c.rMax,t?.h1,t?.N,t?.r,v.controlFace,
         t?.status==='calculated'?(v.requireCheck?'inspect_first':'trial'):(t?.why||s.why||s.status),src.source,src.digest,v.ownerRho,v.ustar,v.ownerMu,v.tau,v.rho,v.mu,c.lower,c.upper,c.spread,c.geometric,v.bounds?.feasible,t?.predictedMin,t?.predictedMax,t?.hn].map(cell).join(','));
       if(rows.length>=512){
         chunks.push(rows.join('\r\n')+'\r\n');rows.length=0;
         button.textContent=T('Preparing ','正在导出 ')+Math.floor((a+1)*100/n)+'%';
         await new Promise(resolve=>setTimeout(resolve,0));
         if(screenAtStart!==screen||!button.isConnected)return;
       }
     }
     if(rows.length)chunks.push(rows.join('\r\n')+'\r\n');
     save(new Blob(chunks),onlyPatch?'CFDLens-wall-patch.csv':'CFDLens-wall-suggestions.csv','text/csv');
   }finally{
     if(button.isConnected){button.textContent=caption;button.disabled=!!$('ypError')?.textContent}
   }
 }
 function moveToMesh(){
   if(!doc.mesh||!point?.trial?.N)return;
   const result=packet();
   session.open=false;go('mesh');
   meshUI.applyFeedback(doc,result);
   $('mdTop')?.scrollIntoView({block:'start'});
 }
 function paint(){
   screen=W.evaluate(doc,session.settings);
   if(!screen||screen.invalid){root.hidden=true;return}
   if(session.index==null||session.index>=screen.s.n)session.index=screen.pick;
   point=W.select(screen,session.index);
   if(view==='mesh'&&doc.mesh)meshUI.syncFeedback(doc,packet());
   const g=screen.s,hasMap=!!g.grid.p;
   const src=T('Source','来源')+' · '+textForSource(g.model)+(doc.step!=null?' · '+T('Step ','步 ')+doc.step:'');
   root.hidden=false;
   root.innerHTML=summaryBar()+(session.open?`<div class="yp-body">
    <div class="yp-line"><div class="yp-meta">${esc(src)}${g.meta.matched!=null?' · '+g.meta.matched+'/'+g.n+T(' matched',' 已配对'):''}</div>
      <div class="yp-actions">${btn('ypJson',T('Trial JSON','反算记录 JSON'))}${point?.patchCount?btn('ypPatchCsv',T('Patch CSV','当前片区 CSV')):''}${btn('ypCSV',T('Flagged CSV','范围外逐面 CSV'))}</div></div>
    ${configForm()}
    ${g.meta.rejected?`<div class="yp-caution">${T('Wall addendum rejected. The original field remains available.','附加近壁证据校验失败，已隔离。原壁面场仍可查看。')}</div>`:''}
     ${!g.meta.rejected&&['missing','unsupported','unavailable','budget','legacy'].includes(g.meta.enhancement)?`<p class="yp-note">${T('No paired owner-cell supplement. Check the calculation basis below. Reopen a matching case in Desktop to retry.',
       '没有配对的相邻体单元补充数据。请留意下方反算口径，可在桌面端重开匹配的原档复核。')} ${esc(g.meta.reason||'')}</p>`:''}
    ${session.modified?`<div class="yp-meta">${T('Edited scenario. The original diagnostic record retains its automatic default. Transfer to Mesh design to export the edited worksheet.','当前是修改后的试算。原始诊断回执保留默认条件。联动网格设计后可导出当前计算单。')}</div>`:''}
    ${selectors()}${brief(point)}
   </div>`:'');
   $('ypToggle').setAttribute('aria-expanded',String(session.open));
   $('ypToggle').onclick=()=>{session.open=!session.open;paint()};
   if($('ypTransfer'))$('ypTransfer').onclick=moveToMesh;
   if(!session.open)return;
   const dirty=()=>{
     for(const key of ['ypTransfer','ypJson','ypCSV','ypPatchCsv','ypGroup','ypRegion','ypLocate','ypLimit','ypPatch'])if($(key))$(key).disabled=true;
     $('ypError').textContent=T('The previous result is displayed until recalculation.','输入已更改。下方仍为上次结果，请重新反算。');
   };
   $('ypConfig').oninput=dirty;
   $('ypConfig').onsubmit=apply;
   $('ypReset').onclick=reset;
   $('ypCSV').onclick=()=>exportCSV(false);
   if($('ypPatchCsv'))$('ypPatchCsv').onclick=()=>exportCSV(true);
   $('ypJson').onclick=()=>save(JSON.stringify(packet(),null,2),'CFDLens-wall-feedback.json','application/json');
   if($('ypGroup'))$('ypGroup').onchange=e=>{
     const b=screen.groups[Number(e.target.value)];session.index=b.highIndex??b.lowIndex??b.start;paint();
   };
   if($('ypRegion'))$('ypRegion').onchange=e=>{session.index=Number(e.target.value);paint()};
   const locate=(index,fitPatch=false)=>{
     if(!hasMap)return;
     const patch=W.members(screen,index);
     session.open=false;session.index=index;
     selectEvidence({target:'field',map:'wall',field:'yplus',index,patch,fitPatch});
   };
   if($('ypLocate'))$('ypLocate').onclick=()=>locate(point.index);
   if($('ypPatch'))$('ypPatch').onclick=()=>locate(point.index,true);
   if($('ypLimit'))$('ypLimit').onclick=()=>locate(point.patchLimit.index);
 }
 function render(a,page,difference=false){
   view=page;doc=a;
   disabled=!a||difference||!W.sourceFor(a)||!['overview','diagnosis','mesh'].includes(page)||page==='mesh'&&(!a.mesh||!meshUI.matches(a));
   if(disabled){root.hidden=true;root.replaceChildren();point=screen=session=null;return}
   session=get(a);
   paint();
 }
 function open(a,i){
   if(!a||!W.sourceFor(a))return;
   const z=get(a);z.index=i??null;z.open=true;go('diagnosis');
   root.scrollIntoView({block:'start'});
 }
 return {render,open};
};
