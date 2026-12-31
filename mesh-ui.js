/* Worksheet controller. Each confirmed record gets its own local editing session.
 * Only entered quantities are written back to the worksheet. A plot never changes a case. */
'use strict';
window.CFDMeshUI=function({esc,save,selectEvidence}){
 const M=window.CFDMesh,D=window.CFDMeshDesign,B=window.CFDMeshReport;
 const $=id=>document.getElementById(id);
 const root=$('mesh'),forms=new Map();
 let state,result,caseDoc,caseKey='',lang='zh',tab='flow',plot='mesh',log=false,offset=0;
 let units={},invalid={},opened=new Set(),lastForm=null,frame=0,plotMetric='r',zone=0;
 const en=()=>lang==='en',t=(a,b)=>en()?a:b;
 const txt=()=>B.text(lang);
 const val=(k,x,p=7)=>B.value(k,x,p);
 const userUnit=(group,k)=>units[group+'.'+k]||B.unitFor(k);
 const plan=()=>state.plans[state.active];
 const groupFor=k=>k==='plan'?plan():k==='zone'?state.zones[zone]:state[k];
 const tagFor=k=>k==='plan'?plan().name:k==='zone'?'zone'+zone:k;
 const places={h1:'μm',H:'mm',actual:'μm',core:'mm',x:'m',L:'m'};
 const rawUnit=k=>M.units[k]||'';
 const isZero=x=>x===0||!!x;
 const groupId=(g,k)=>g+'.'+k;
 const nameOf=(g,k)=>groupId(tagFor(g),k);
 const plotPanel=()=>$('mdPlots');
 const activeModel=()=>result.plans[result.active];
 function showNote(message,warning=false){
   const el=$('mdNotice');if(!el)return;
   el.textContent=message;el.classList.toggle('bad',warning);el.hidden=!message;
 }
 function stash(){
   if(!caseKey||!state)return;
   if(forms.has(caseKey))forms.delete(caseKey);
   forms.set(caseKey,{state,units,invalid,tab,plot,log,offset,plotMetric});
   if(forms.size>12)forms.delete(forms.keys().next().value);
 }
 function render(doc,chinese){
   const prev=caseKey;
   caseDoc=doc?.mesh?doc:null;
   const key=caseDoc?[caseDoc.run,caseDoc.mesh.source,caseDoc.fileDigest,caseDoc.mesh.digest,caseDoc.mesh.state].join('|'):'manual';
   if(prev!==key||!state){
     stash();caseKey=key;
     const saved=forms.get(key);
     state=saved?.state||(caseDoc?D.fromCase(caseDoc):D.example());
     units=saved?.units||{};invalid=saved?.invalid||{};lastForm=null;
     tab=saved?.tab||(caseDoc?'plan':'flow');plot=saved?.plot||'mesh';log=saved?.log||false;
     offset=saved?.offset||0;plotMetric=saved?.plotMetric||'r';opened.clear();zone=0;
     if(caseDoc)opened.add('mdNative');
   }
   lang=chinese?'zh':'en';
   layout();
 }
 function changeSet(next,which='flow'){
   lastForm={state,units,invalid,tab};
   state=next;tab=which;units={};invalid={};offset=0;opened.clear();plot='mesh';zone=0;
   if(state.archive)opened.add('mdNative');
   layout();
   document.dispatchEvent(new CustomEvent('cfdlens:worksheet'));
 }
 const unitChoices=(k)=>Object.hasOwn(places,k)?['m','cm','mm','μm']:['T','Tt','T0'].includes(k)?['K','℃']:['P','Pg','Pref','tau'].includes(k)?['Pa','kPa','MPa']:null;
 function displayValue(x,k,g){
   if(!Number.isFinite(x))return '';
   const u=userUnit(g,k),base=rawUnit(k);
   try{return B.num(u===base?x:M.convert(x,base,u),13)}catch{return ''}
 }
 function selectOptions(pairs,selected){
   return pairs.map(([value,label])=>' <option value="'+esc(value)+'"'+(selected===value?' selected':'')+'>'+esc(label)+'</option>').join('');
 }
 function select(g,k,label,pairs){
   return `<label class="md-select"><span>${esc(label)}</span><select data-choice="${g}" data-k="${k}" id="md-${g}-${k}">${selectOptions(pairs,groupFor(g)[k])}</select></label>`;
 }
 function box(g,k,label){
   return `<label class="md-checkbox"><input type="checkbox" id="md-${g}-${k}" data-check="${g}" data-k="${k}" ${groupFor(g)[k]?'checked':''}>${esc(label)}</label>`;
 }
 function unit(g,k){
   const all=unitChoices(k),u=userUnit(g,k);
   if(!all)return u?`<span class="md-unit">${esc(u)}</span>`:'';
   return `<select class="md-unit" id="mu-${g}-${k}" data-unit="${g}" data-k="${k}" aria-label="${esc(txt().label(k)+' '+t('unit','单位'))}">${selectOptions(all.map(z=>[z,z]),u)}</select>`;
 }
 function field(g,k,options={}){
   const id='md-'+g+'-'+k,x=groupFor(g)[k],key=nameOf(g,k);
   const {label,source}=txt(),symbol=B.symbol(k);
   const input=Object.hasOwn(invalid,key)?invalid[key]:displayValue(x,k,g);
   const showName=options.title||label(k);
   const orig=Object.hasOwn(invalid,key)?'user':isZero(x)?B.origin(state,tagFor(g),k):'';
   const slider=options.range;
   const attr=options.read?' readonly tabindex="-1"':'';
   const head=`<label for="${id}">${esc(showName)} ${symbol&&!showName.endsWith(' '+symbol)?'<i>'+esc(symbol)+'</i>':''}</label>`;
   return `<div class="md-control ${options.wide?'md-wide':''}" data-control="${g}.${k}">
     <div class="md-lab">${head}<span class="md-origin" data-origin="${orig}">${orig?source(orig):''}</span></div>
     <div class="md-input"><input id="${id}" type="text" value="${esc(input)}" inputmode="decimal" spellcheck="false" autocomplete="off" data-in="${g}" data-k="${k}"${attr}>${unit(g,k)}</div>
     ${slider?`<input class="md-range" id="mr-${g}-${k}" aria-label="${esc(showName+' '+t('slider','滑块'))}" type="range" data-range="${g}" data-k="${k}" data-log="${slider[3]?'1':'0'}" min="${slider[0]}" max="${slider[1]}" step="${slider[2]}">`:''}
   </div>`;
 }
 const grid=content=>'<div class="md-grid">'+content+'</div>';
 const hint=s=>'<p class="md-hint">'+esc(s)+'</p>';
 const details=(id,head,body,open=false)=>`<details id="${id}" ${open?'open':''}><summary>${esc(head)}</summary>${body}</details>`;
 function flowFields(){
   const v=state.flow,f=(k,opt)=>field('flow',k,opt);
   const gas=v.medium!=='fixed';
   const first=select('flow','medium',t('Fluid','流体模型'),[['gas',t('Ideal gas','理想气体')],['fixed',t('Constant density','定密度')]])+
     select('flow','viscosity',t('Viscosity','黏度模型'),[['constant',t('Constant μ','常动力黏度')],['sutherland','Sutherland']]);
   return grid(first+(gas?f('Ma',{range:[0,3,.005]}):f('V',{range:[0,350,.1]}))+f('Re')+f('L')+f('T')+
     (gas?f('P')+f('V'):'')+f('rho')+f('mu')+f('nu')+
     (v.viscosity==='sutherland'?f('mu0')+f('T0')+f('S'):'') )+
     (gas?details('mdGasConstants',t('Gas constants · R, γ','气体常数 R 与比热比 γ'),grid(f('R')+f('gamma')), !document.body.classList.contains('focusUI') || Number(v.R)!==287.05 || Number(v.gamma)!==1.4):'')+
     (gas?details('mdGas',t('Gauge pressure and total temperature','表压、参考压力与总温'),grid(f('Pg')+f('Pref')+f('Tt'))+
       hint(t('P is absolute static pressure. Enter Pg with Pref. Supply total temperature separately.','P 为绝对静压。填写静表压 Pg 时必须指定参考压力 Pref。总温与静温分列。')),v.Pg!=null||v.Tt!=null):'')+
     hint(t('Enter known values only. Calculated placeholders are not additional inputs. Clear a value to make it an unknown.','只填已知量。浅色结果为自动推算，清空输入即可改为未知量。'))+
     `<div id="mdFlowOut" class="md-mini"></div>`;
 }
 function wallFields(){
   const v=state.wall,f=(k,opt)=>field('wall',k,opt);
   return grid(select('wall','regime',t('Plate regime','平板流态'),[['turbulent',t('Turbulent','湍流 Turbulent')],['laminar',t('Laminar','层流 Laminar')]])+
     select('wall','friction',t('Friction input','摩擦来源'),[['estimate',t('Local plate Cf','平板估算 Cf')],['manual',t('Given Cf','手动输入 Cf')],['shear',t('Given shear','手动输入 τw')]])+
     f('target',{range:[-1,2.7,.01,true]})+f('fraction',{range:[.05,.95,.005]})+f('x',{read:v.useL})+f('ReX'))+
     box('wall','useL',t('Use L as local development length x','令局部发展长度 x 跟随 L'))+
     grid((v.friction==='manual'?f('cf',{wide:true}):v.friction==='shear'?f('tau',{wide:true}):'')+
       f('actual',{range:[-8,-2,.01,true]})+f('H',{range:[-6,0,.01,true]}))+
     hint(t('Use the full thickness for h₁. The local estimate uses Reₓ. No transition point is inferred.','已有首层请填完整厚度。平板估算使用局部 Reₓ，转捩位置需自行判断。'))+
     '<div id="mdWallOut" class="md-mini"></div>';
 }
 function planFields(){
   const p=plan(),f=(k,opt)=>field('plan',k,opt);
   const modes=[['H',t('Solve H · thickness','求 H · 总厚度')],['N',t('Solve N · count','求 N · 层数')],['r',t('Solve r · ratio','求 r · 增长率')],
     ['h1',t('Solve h₁ · first','求 h₁ · 首层')],['limit',t('Minimum N · limit r','限 r · 最少层数')]];
   const opts={h1:[-8,-2,.005,true],N:[1,160,1],H:[-6,0,.005,true],r:[1,2,.001],rMax:[1,2,.001]};
   const inputKeys=D.modes[p.solve];
   return grid(select('plan','model',t('Stretching function','厚度分布'),[...(p.model==='unknown'?[['unknown',t('Not identified','未识别')]]:[]),['geometric',t('Geometric','几何级数')],['tanh',t('Hyperbolic tangent','双曲正切')]])+
     select('plan','solve',t('Calculation mode','计算模式'),modes))+
     (p.model==='geometric'?grid(inputKeys.map((k,i)=>f(k,{range:opts[k],read:k==='h1'&&p.link,wide:i===2})).join(''))+
      (inputKeys.includes('h1')&&!p.calibration?box('plan','link',t('Use h₁ from target Y⁺','首层完整厚度跟随目标 Y⁺')):'')+
      hint(p.solve==='limit'?t('Keep H fixed. Round N up, then find the actual rate by bisection.','固定目标 H。先将 N 向上取整，再二分求实际增长率。'):
       p.solve==='N'?t('Keep r fixed. After rounding N up, compare actual H with its target.','保持 r 不变，向上取整后显示实际 H。另列保厚度所需的增长率。'):
       t('All heights are full thicknesses. Geometric growth uses the ratio of adjacent layers.','所有层高均为完整厚度。增长率指相邻两层厚度之比。')):'')+
       '<div id="mdPlanOut" class="md-mini"></div>'+
     `<div class="md-clone"><button data-md="clone">${t('Copy into next plan','复制到下一方案')}</button><button class="plain" data-md="clearPlan">${t('Clear this plan','清空本方案')}</button></div>`;
 }
 function policyFields(){
   const f=(k,title)=>field('policy',k,{title});
   return `<h3>${t('Mesh and resources','核心网格与资源')}</h3>`+
     grid(field('resources','core')+field('resources','faces')+field('resources','bytes',{wide:true}))+
     (state.archive?.faces?`<button class="plain" data-md="faces">${t('Use selected surface count','采用已选壁面数量')} · ${state.archive.faces}</button>`:'')+
     hint(t('Enter the face count actually receiving layers. Omit the per-cell memory cost if unknown.','只填实际铺层的壁面面数。选定壁面未必覆盖所有铺层区域。每单元内存开销未知时请留空。'))+
     `<h3>${t('Editable guides','可调提示线')}</h3>`+
     grid(f('growth')+f('coverage',t('Min H / δ₉₉','最小覆盖比例'))+f('deviation')+f('transition',t('Max spacing jump','最大过渡倍数'))+
       f('compressible')+field('flow','tolerance')+f('sonicLow')+f('sonicHigh'))+
     hint(t('Ratios use decimals. For example, 0.2 means 20%. These are project guides, not universal limits.','比例采用小数，0.2 代表 20%。提示线仅作本项目参考，可按工况修改。'))+
     `<button class="plain" data-md="resetPolicy">${t('Reset guides','恢复提示线默认值')}</button>`;
 }
 function zoneEditor(){
   const T=t,list=state.zones;
   if(zone>=list.length)zone=0;
   const a=list[zone],cur=state.archive?.groups?.[a?.group],fieldFor=(k,title)=>field('zone',k,{title});
   const choose=a?`<label class="md-select"><span>${T('Selected region','当前面组')}</span><select id="mdZoneSelect">${selectOptions(list.map((r,i)=>[String(i),r.name||'#'+(i+1)]),String(zone))}</select></label>`:'';
   const preset=`<select id="mdZonePreset" aria-label="${T('Region template','分区模板')}">
     <option value="one">${T('One region','单个区域')}</option><option value="airframe">${T('Airframe · names only','整机部件 · 仅区名')}</option><option value="vehicle">${T('Vehicle · names only','车辆部件 · 仅区名')}</option><option value="duct">${T('Duct · names only','内流道 · 仅区名')}</option></select>`;
   return `<div class="md-zonehead"><p>${T('Use existing surface groups. Combine an automated surface and volume mesh with local prism controls. No manual O- or C-grid blocking is required.',
       '沿用已有壁面分组。自动表面与核心体网格配合局部棱柱层控制，无需手工构建 O 型或 C 型拓扑。')}</p>
     <div class="md-actions">${preset}<button id="mdZoneAdd" data-md="zoneAdd">+ ${T('Add regions','添加分区')}</button></div></div>
     <div class="md-zonegrid">
       <article><h3>${T('Shared design assumptions','共用设计假设')}</h3>
         ${grid(field('zoneSetup','coverage',{title:T('Design H / δ₉₉','设计 H / δ₉₉')})+field('zoneSetup','rMax'))}
         ${box('zoneSetup','sharedX',T('Use the worksheet x where local x is empty','局部 x 留空时采用工况页的发展长度'))}
         ${hint(T('Override speed, target or core spacing locally. H defaults to δ₉₉ × coverage. Each region uses its own plate estimate unless local τw is supplied. Regions share density and viscosity. Global manual Cf and shear are not transferred.',
           '局部输入优先，其余沿用来流速度、目标 Y⁺ 和核心尺寸。H 留空时按 δ₉₉ 乘覆盖比例估算。各区共用密度和黏度，默认按局部平板式计算，也可单独指定 τw。主方案手动 Cf 和剪应力不自动套用。'))}
         <p class="md-hint">${T('Check wing leading edges, wakes, gaps and separation separately. In narrow channels, verify opposing layers, clipping and the remaining core. No topology or block labels are inferred.',
           '前缘、尾迹、窄缝和分离区需另查局部加密。内流道还要检查对侧铺层、削减和核心通道余量。模板只添加区名，不从单一面组猜部件。')}</p>
       </article>
       <article>${a?`<div class="md-zselect">${choose}${box('zone','enabled',T('Include','参与铺层'))}</div>
          ${!cur?`<label class="md-zone-name">${T('Name','区名')}<input id="mdZoneName" maxlength="80" value="${esc(a.name)}"></label>`:''}
          <div class="md-zonefields">${fieldFor('x',T('Local length','局部发展长度'))}${fieldFor('V',T('Local speed','局部参考速度'))}${fieldFor('target',T('Target Y⁺','目标 Y⁺'))}
          ${fieldFor('tau',T('Local shear','局部剪应力'))}${fieldFor('h1',T('Specified h₁','指定首层'))}${fieldFor('H',T('Specified H','指定总厚度'))}
          ${fieldFor('core',T('Core spacing','核心法向尺寸'))}${fieldFor('rMax',T('Growth limit','增长率上限'))}${fieldFor('faces',T('Faces','铺层面数'))}</div>
          <div class="md-actions">
           ${cur?.wall?`<button data-md="zonePeak">${T('Locate solved Y⁺ peak','定位该区实算 Y⁺ 峰值')}</button>`:''}
           ${cur?`<button data-md="useGroupFaces">${T('Use original faces','使用原面数')} · ${cur.count}</button>`:''}
           <button data-md="zoneCopy">${T('Copy this region','复制该区建议')}</button>
           ${cur?'':`<button data-md="zoneRemove">${T('Remove planning row','移除该估算区')}</button>`}
          </div>`:hint(T('No verified wall groups in this input. Choose a template or add a region. Provide local dimensions before using estimates.',
           '当前未读到已核验的面组。可选模板或添加单个区域，再填入已知尺寸。'))}
       </article>
     </div>
     <div id="mdZoneResults"></div>`;
 }
 function updateHead(){
   const v=$('mdZones').open?result.regions.rows[zone]:null;
   const wv=v|| (result.wall.ok?result.wall.values:{}),p=v||activeModel();
   const local=p.calibration;
   if(local&&!local.stale){
     $('mdTop').innerHTML=mini([
       ['y',local.target/local.scale,t('Selected face · target centre','选中面 · 目标中心距')],
       ['h1',p.h1,p.name+t(' · full first layer',' · 完整首层')],
       ['yPlus',p.yPlus,t('Estimated at #','预计 Y⁺ · 面 ')+local.face],
       ['yPlus',p.limitY,local.patchFace!=null?t('Limiting face #','预计 Y⁺ · 限制面 ')+local.patchFace:t('No connected patch','无连通片')]]);return;
   }
   const target=wv.target?'Y⁺ = '+B.num(wv.target,5):t('No Y⁺ target','未设目标 Y⁺');
   const label=v?v.name:t('Plan ','方案 ')+p.name;
   $('mdTop').innerHTML=mini([['y',wv.y,t('First centre y','目标首层中心距 y')],['h1',v?v.designHeight:wv.h1,target+t(' · design h₁',' · 设计完整厚度 h₁')],
     ['delta',wv.delta,t('Plate δ₉₉','平板估算 δ₉₉')],['yPlus',p.yPlus,label+t(' · estimated Y⁺',' · 预计 Y⁺')]]);
 }
 function updateZones(){
   updateHead();
   const z=result.regions,v=z.rows[zone],tree=$('mdZoneResults');
   const source=state.archive?.groups?.[state.zones[zone]?.group];
   const show=(k,value)=>{const el=$('md-zone-'+k);if(el&&!el.value&&Number.isFinite(value)){
     el.placeholder=displayValue(value,k,'zone');
     const label=el.closest('.md-control').querySelector('.md-origin');
     label.textContent=t('Shared','共用');label.dataset.origin='calculated';
   }};
   const row=root.querySelector('[data-md="zoneCopy"]');
   if(row)row.disabled=!D.copyText(result,zone)||Object.keys(invalid).length>0;
   if(v){
     for(const [k,x]of [['x',v.x],['V',v.localSpeed],['target',v.target],['rMax',v.rMax],['core',v.core]])show(k,x);
     if(source&&source.count===v.faces&&state.origins['zone'+zone+'.faces']!=='user'){
       const tag=$('md-zone-faces').closest('.md-control').querySelector('.md-origin');
       tag.textContent=t('Saved faces','面组计数');tag.dataset.origin='native';
     }
   }
   tree.innerHTML=(v?.notes?.length?`<p class="md-note">${esc(v.name)} · ${esc(v.notes.join(' '))}</p>`:'')+
     (!z.geometric?hint(t('Only an independent geometric design is eligible. Leave the original distribution intact and select a geometric plan first.','当前分布不能按几何级数反算。可在下方选择另一个几何级数方案进行独立设计，原档设置保留。')):'')+
     B.regionTable(result)+
     (v?.steps?.length?details('mdZoneSteps',t('Current region · calculations','当前区 · 代入过程'),
       (v.assumptions.H==='coverage'&&v.delta?`<p>H = ${B.num(state.zoneSetup.coverage)} × ${B.num(v.delta)} m = ${B.num(v.H)} m</p>`:'')+B.detailSteps(v.steps,lang),$('mdZoneSteps')?.open):'');
 }
 function layout(){
   cancelAnimationFrame(frame);
   const T=t;
   const names={flow:T('Flow','工况'),wall:T('First cell','首层与 Y⁺'),plan:T('Layers','棱柱层'),policy:T('Guides','校核设置')};
   const src=state.archive,ex=state.example;
   const subtitle=src?src.name:ex?T('DLR-F6 · editable reference example','DLR-F6 · 可编辑验算例'):state.restored?T('Recalculated worksheet','已导入计算单 · 本机复算'):T('Local worksheet','独立计算单');
   root.innerHTML=`<div class="titleRow md-heading">
     <div><div class="overline">${T('Pre-processing','前处理')}　/　Mesh design</div>
       <h1>${T('Mesh design and boundary layers','网格设计与边界层计算')}</h1>
       <div class="md-context"><span id="mdContext">${esc(subtitle)}</span><span>${T('SI internally · offline · read only','SI 计算 · 离线 · 原档只读')}</span></div>
     </div>
     <div class="md-actions">
      <button id="mdNew" data-md="new">${T('New worksheet','新建')}</button><button data-md="example">DLR-F6 ${T('example','验算例')}</button>
      ${caseDoc?`<button data-md="case">${T('Reload case','带入当前案例')}</button>`:''}
      ${lastForm?`<button data-md="undo">${T('Undo','撤销替换')}</button>`:''}
      <button data-md="open">${T('Open JSON','打开计算单')}</button><input id="mdFile" type="file" accept=".json" hidden>
      <button id="mdHTML" class="solid" data-md="html">${T('HTML report','导出工程报告')}</button>
     </div>
    </div>
    <div id="mdNotice" role="status" hidden></div>
    ${src?`<aside class="md-source-banner"><div><b>${(src.state==='table'?T('Wall CSV linked','已关联壁面表'):T('Case settings linked','已关联存档参数'))}</b>　${src.state==='table'?T('User rows. Topology unverified.','用户输入行，未核实面覆盖和拓扑。'):src.dirty?T('Mesh marked dirty. Verify the generated state.','网格操作待更新，实际生成状态待核实。'):src.wall?T('Saved Wall Y⁺ available','已读取求解后 Wall Y⁺ 分布'):T('No verified solved Wall Y⁺ distribution','尚无可核实的求解后 Wall Y⁺ 分布')}</div>
       <div>${src.values.L&&src.notes.includes('moment_reference')?`<button id="mdUseLength" data-md="length">${T('Adopt moment length for Re','确认用力矩参考长度计算 Re')} · ${val('L',src.values.L.value)}</button>`:''}
       <button data-md="native">${T('Inspect source','对照来源')} ↓</button></div></aside>`:''}
    <div id="mdCritical" class="md-note md-error" role="alert" hidden></div><div id="mdFeedback" hidden></div><div id="mdTop"></div>
    <details class="panel md-zones" data-keep id="mdZones"><summary>${T('Wall regions · local prism settings','壁面分区设计 · 局部棱柱层控制')}　<span>${state.zones.length?state.zones.length+T(' regions',' 个区域'):T('Add regions','可添加分区')}</span></summary>
      <div id="mdZoneEditor">${zoneEditor()}</div></details>
    <div class="md-work">
     <section class="panel md-editor">
      <div class="md-tabs">${Object.entries(names).map(([k,v])=>`<button data-tab="${k}" id="mt-${k}" aria-pressed="${tab===k}">${esc(v)}</button>`).join('')}</div>
      <div id="mdEditor" class="md-body">${({flow:flowFields,wall:wallFields,plan:planFields,policy:policyFields})[tab]()}</div>
      <div id="mdIssues" aria-live="polite"></div>
     </section>
     <section class="panel md-view">
       <div class="md-plan-head"><div class="md-plans">${state.plans.map((p,i)=>`<button id="mp-${i}" data-plan="${i}" aria-pressed="${i===state.active}">${T('Plan ','方案 ')}${p.name}</button>`).join('')}</div>
         <button id="mdCopy" data-md="copy">${T('Copy STAR-CCM+ settings','复制 STAR-CCM+ 建议参数')}</button></div>
       <div id="mdMetrics"></div><div id="mdPlanFlag"></div>
       <div id="mdPlots"></div>
       <div id="mdWarnings"></div>
     </section>
    </div>
    <section class="panel md-comparison"><div class="row"><h2>${T('Compare designs','四套网格方案对比')}</h2>
      <div class="md-actions"><button id="mdCSV" data-md="csv">${T('Layer table','逐层明细')} CSV</button><button id="mdJSON" data-md="json">${T('Worksheet','计算单')} JSON</button></div></div>
      <p class="md-swipetip">${T('Scroll the table horizontally for all four plans.','横向滑动表格可查看全部四套方案。')}</p>
      <div id="mdCompare"></div><div id="mdRisks"></div></section>
    <div class="md-lower">
     <details id="mdLayers" class="panel" data-keep><summary>${T('Layer table','逐层厚度与中心位置')} · ${plan().name}</summary><div id="mdLayerBody"></div></details>
     <details id="mdSteps" class="panel" data-keep><summary>${T('Equations and substitutions','公式、代入与中间结果')}</summary><div id="mdStepBody"></div></details>
     <details id="mdNative" class="panel" data-keep><summary>${T('Settings and solved Wall Y⁺','原生设置与求解后 Wall Y⁺ 对照')}</summary><div id="mdNativeBody"></div></details>
     <details id="mdRefs" class="panel" data-keep><summary>${T('Sources, assumptions and limitations','公式来源、适用范围和待验证项')}</summary><div id="mdRefBody"></div></details>
    </div>
    <dialog id="mdClipboard"><h2>${T('Review settings','核对建议参数')}</h2><textarea rows="10" readonly></textarea>
      <div class="md-actions"><button data-md="dismiss">${T('Close','关闭')}</button></div></dialog>`;
   for(const el of root.querySelectorAll('details[data-keep]')){
     el.open=opened.has(el.id);
     el.ontoggle=()=>{if(!el.isConnected)return;if(el.open)opened.add(el.id);else opened.delete(el.id);if(el.id==='mdZones')updateHead()};
   }
   $('mdFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(f)await loadFile(f)};
   calculate();
 }
 function mini(kv){
   return kv.map(([key,x,label])=>`<div><span>${esc(label||txt().label(key))}</span><b>${esc(val(key,x,8))}</b></div>`).join('');
 }
 function issueList(issues){return B.warnings(issues,lang)}
 function detailsBody(v,p){
   const w=result.wall;
   $('mdStepBody').innerHTML=[...[[t('Operating conditions','物理工况'),result.flow],[t('Wall design','首层与边界层'),w],
     [t('Plan ','方案 ')+p.name,p]]].map(([name,section])=>`<h3>${name}</h3>${B.detailSteps(section.steps,lang)}`).join('')+
     `<p class="md-hint">${t('All substitutions use SI. Bracketed labels point to the sources below.','所有代入采用 SI，方括号为下方资料的索引。')}</p>`;
   const m=state.archive;
   $('mdNativeBody').innerHTML=(m?.wall&&caseDoc?.mesh?.wall&&m.source===caseDoc.mesh.source?`<button data-md="wallpeak">${t('Locate solved Wall Y⁺ maximum','在云图定位 Wall Y⁺ 最大值')} →</button>`:'')+B.native(result);
   $('mdRefBody').innerHTML='<ul>'+result.applicability.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>'+B.refs(result);
   layerBody();
 }
 function layerBody(){
   const p=activeModel(),n=p.rows.length,count=40;
   if(offset>=n)offset=0;
   $('mdLayerBody').innerHTML=`<p>hᵢ = h₁ rⁱ⁻¹　·　Hᵢ = Σ hⱼ　·　yᵢ = Hᵢ₋₁ + f hᵢ　·　f = ${B.num(p.values.fraction)}</p>`+
    (n>count?`<div class="md-pages"><button data-md="prev" ${offset?'':'disabled'}>←</button><span>${offset+1}–${Math.min(offset+count,n)} / ${n}</span>
     <button data-md="next" ${offset+count<n?'':'disabled'}>→</button><button data-md="last">${t('Last page','末页')}</button></div>`:'')+
     B.layers(result,result.active,offset,count);
 }
 function resetPlaceholders(){
   const groupValue=(g,k)=>g==='flow'?(result.flow.ok?result.flow.values[k]:null):g==='wall'?(result.wall.ok?result.wall.values[k]:null):g==='plan'?activeModel()[k]:g==='policy'?result.policy[k]:null;
   const errors=[...result.issues,...result.flow.issues,...result.wall.issues,...activeModel().issues].filter(v=>v.severity==='error');
   for(const input of root.querySelectorAll('input[data-in]')){
     const g=input.dataset.in,k=input.dataset.k,area=tagFor(g),src=groupFor(g)[k],key=nameOf(g,k);
     const v=groupValue(g,k);
     const bad=Object.hasOwn(invalid,key)||errors.some(e=>e.fields.includes(k));
     const host=input.closest('.md-control'),tag=host.querySelector('.md-origin');
     const calculated=!bad&&Number.isFinite(v)&&(input.readOnly||src==null||src==='');
     const def=g==='policy'||g==='flow'&&['R','gamma','T0','S','mu0','tolerance'].includes(k)||g==='wall'&&k==='fraction';
     const origin=calculated?(def?'default':'calculated'):isZero(src)||bad?B.origin(state,area,k):'';
     input.setAttribute('aria-invalid',String(bad));tag.dataset.origin=origin;tag.textContent=origin?txt().source(origin):'';
     if(input.readOnly)input.value=displayValue(v,k,g);
     input.placeholder=calculated?displayValue(v,k,g):k==='tolerance'?'0.00001':t('Unknown','待输入');
     if(calculated)input.title=txt().label(k)+' · '+txt().source('calculated')+' · '+val(k,v,11);else input.removeAttribute('title');
     const range=host.querySelector('input[type=range]');
     if(range){
       const x=input.readOnly||src==null||src===''?v:src;
       const mapped=range.dataset.log==='1'?Math.log10(x):x;
       range.disabled=input.readOnly;
       range.classList.toggle('md-unset',!(Number.isFinite(mapped)&&mapped>=+range.min&&mapped<=+range.max));
       if(Number.isFinite(mapped))range.value=String(mapped);
       range.setAttribute('aria-valuetext',Number.isFinite(x)?val(k,x):t('No input','未输入'));
     }
   }
   const length=$('mdUseLength');
   if(length&&state.origins['flow.L']==='referenced'){length.textContent=t('Adopted L','已采用 L')+' = '+val('L',state.flow.L);length.disabled=true}
 }
 function calculate(){
   cancelAnimationFrame(frame);frame=0;
   result=D.evaluate(state,lang);
   const f=result.flow,w=result.wall,p=activeModel(),wv=w.ok?w.values:{},fv=f.ok?f.values:{},ref=state.archive;
   const invalidAny=Object.keys(invalid).length!==0;
   const title=$('mdFeedback');title.hidden=!state.feedback;
   if(state.feedback){
     const s=state.feedback.selected,rate=state.feedback.config,archived=state.plans[0].calibration;
     const names=[archived?t('A · saved','A 原档'):t('A · initial','A 初始'),t('B · keep h₁','B 保留首层'),s.scope==='patch'?t('C · patch','C 局部连通片'):t('C · trial','C 局部试算'),t('D · point only','D 峰值单点对照')];
     const affected=state.plans.map((z,i)=>z.calibration?(z.calibration.edited?z.name+t(' · edited',' 已编辑'):names[i]):'').filter(Boolean);
     const source=esc(s.name)+' · '+t('Face ','面 ')+s.face+' · Y⁺ '+B.num(s.yplus)+' · '+t('target ','试算目标 ')+rate.target;
     title.innerHTML=affected.length?`<b>${t('Linked design','诊断联动')}　${source}</b>　${esc(affected.join('　'))}
       <div>${state.plans.some(z=>z.calibration?.stale)?t('Inputs changed. Refresh the wall calculation before copying settings.','输入条件有变，需重新联动以核对局部尺度。'):
         t('The original flow remains fixed. Local limits use the stored patch. Check wall treatment before applying.',
          '沿用已存近壁尺度，局部限制只针对原连通片。先核实实际铺层和近壁模型。')}</div>`:'';
     title.hidden=!affected.length;
   }
   const invalidState=invalidAny||!f.ok||!w.ok||result.issues.some(x=>x.severity==='error')||result.plans.some(x=>!x.ok);
   $('mdCopy').disabled=!result.ready||invalidAny;
   $('mdCopy').title=t('Copy the selected plan as a manual entry checklist. No changes to the simulation.','复制当前方案的手动填写清单，不写入 SIM。');
   $('mdJSON').disabled=invalidAny;
   for(const id of ['mdHTML','mdCSV'])$(id).disabled=invalidAny;
   updateHead();
   const flowKeys=['a','V','Ma','Re','L','T','P','rho','mu','nu','q','Tt'];
   if($('mdFlowOut'))$('mdFlowOut').innerHTML=mini(flowKeys.filter(k=>['a','q','rho','V'].includes(k)||f.steps.some(x=>x.key===k)).map(k=>[k,fv[k]]));
   if($('mdWallOut'))$('mdWallOut').innerHTML=mini(['ReX','cf','tau','uTau','actualY','coverage'].map(k=>[k,wv[k]]));
   if($('mdPlanOut'))$('mdPlanOut').innerHTML=mini(['Nreal','previousH','ceilingH','rAdjusted','hn','sum'].filter(k=>p[k]!=null).map(k=>[k,p[k]]));
   let alerts=[...result.issues,...f.issues,...w.issues].filter(q=>q.severity!=='warning');
   if(invalidAny)alerts.unshift({severity:'error',message:t('Check the highlighted number and unit. Fix invalid input before exporting.','请检查已标记的数值和单位，更正后再导出。')});
   $('mdIssues').innerHTML=issueList(alerts);
   const urgent=[...result.issues,...f.issues,...w.issues,...p.issues].find(i=>i.severity==='error');
   $('mdCritical').textContent=urgent?.message||'';$('mdCritical').hidden=!urgent;
   const pct=p.coverage!=null?val('coverage',p.coverage,5):'—';
   $('mdMetrics').innerHTML=mini([['h1',p.h1,t('Plan h₁','方案首层 h₁')],['N',p.N,'N'],['H',p.H,'H'],['r',p.r,'r'],['hn',p.hn,t('Last hₙ','末层 hₙ')]])+
     `<div><span>H / δ₉₉</span><b>${esc(pct)}</b></div>`;
   const guides={BOUND:t('Trial band exceeded','预计局部仍超界'),POINT_ONLY:t('Point reference','仅作单点对照'),GROWTH:t('Fast growth','增长率偏大'),COVERAGE:t('Low coverage','覆盖不足'),HEIGHT:t('Check Y⁺ target','预计 Y⁺ 偏离目标'),
     JUMP:t('Core size jump','核心区尺寸跳变'),DECREASING:t('Shrinking layers','层厚递减'),NON_GEOMETRIC:t('Geometric model disabled','几何反算已停用')};
   const flags=p.issues.filter(x=>Object.hasOwn(guides,x.code)).map(z=>'<span>'+esc(guides[z.code])+'</span>').join('');
   $('mdPlanFlag').innerHTML=(flags?flags+'<button class="plain" data-tab="policy">'+t('Check limits','查看提示线')+'</button>':'')+
     (state.wall.target==null&&w.ok?`<button class="plain" data-md="target">${t('Plate target Y⁺ = 1','平板试算目标设为 Y⁺ = 1')}</button>`:'');
   $('mdWarnings').innerHTML=issueList([...p.issues,...w.issues.filter(q=>q.severity==='warning')])+
    (p.ok&&p.complete&&tab!=='plan'?`<button class="plain" data-tab="plan">${t('Edit plan ','修改方案 ')+p.name} →</button>`:'');
   $('mdCompare').innerHTML=B.compare(result);
   $('mdRisks').innerHTML=result.plans.map(p=>`<div><b>${p.name}</b><span>${esc(p.issues.map(x=>x.message).join(' ')||(p.complete?t('No adjustable guide was triggered with the available data.','已有数据未触发可调提示线。'):t('Inputs missing.','尚缺设计参数。')))}</span></div>`).join('')+
     hint(result.applicability[5]);
   $('mdCompare').querySelectorAll('tr').forEach(row=>row.cells[result.active+1]?.classList.add('md-current'));
   root.classList.toggle('md-problem',invalidState);
   if(!result.ready&&invalidState)$('mdCopy').title=t('Check input errors or missing geometry.','请复核输入错误及缺失的几何参数。');
   window.CFDMeshPlots.render(plotPanel(),result,{zh:!en(),kind:plot,log,key:plotMetric,onKind:k=>{plot=k},onLog:y=>{log=y}});
   detailsBody(ref,p);resetPlaceholders();updateZones();
 }
 function mark(g,k,x,bad){
   const a=groupFor(g),key=nameOf(g,k);
   if(!Object.is(x,a[k]))state.userEdited=true;
   if(!Object.is(x,a[k])&&(g==='flow'||g==='wall'&&['fraction','target'].includes(k))){
     for(const p of state.plans)if(p.calibration&&(g!=='wall'||!Object.is(p.calibration[k],x)))p.calibration.stale=true;
   }
   if(g==='plan'&&a.calibration){
     if(k==='model'||k==='link'||k==='solve'){
       delete a.calibration;a.unverifiedWall=true;
     }else if(!Object.is(x,a[k]))a.calibration.edited=true;
   }
   if(bad==null)delete invalid[key];else invalid[key]=bad;
   if(x==null)delete a[k];else a[k]=x;
   state.origins[key]='user';
   showNote('');
 }
 function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(calculate)}
 root.addEventListener('input',e=>{
   const el=e.target,d=el.dataset,k=d.k;
   if(d.in){
     const g=d.in,raw=el.value.trim();
     let x=null,bad;
     if(raw!==''){
       x=M.scalar(raw);
       try{
         const u=userUnit(g,k),base=rawUnit(k);
         if(u!==base)x=M.convert(x,u,base);
         if(!Number.isFinite(x))throw Error('input');
       }catch{x=NaN;bad=raw}
     }
     mark(g,k,x,bad);schedule();
   }else if(d.range){
     const g=d.range,val=B.num(d.log==='1'?10**Number(el.value):Number(el.value),10);
     mark(g,k,Number(val));$('md-'+g+'-'+k).value=displayValue(Number(val),k,g);schedule();
   }
 });
 root.addEventListener('change',e=>{
   const x=e.target,d=x.dataset,k=d.k;
   if(d.unit){
     const g=d.unit,key=nameOf(g,k),v=groupFor(g)[k];
     if(Object.hasOwn(invalid,key)){
       x.value=userUnit(g,k);showNote(t('Correct the invalid entry first.','请先更正无效数值。'),true);return;
     }
     units[groupId(g,k)]=x.value;
     $('md-'+g+'-'+k).value=displayValue(v,k,g);calculate();
   }else if(d.choice||d.check){
     const g=d.choice||d.check,a=groupFor(g);
     mark(g,k,d.check?x.checked:x.value);
     const clear=(...keys)=>keys.forEach(i=>mark(g,i,null));
     if(k==='useL'&&a.useL)clear('x');
     if(k==='friction')clear('tau','cf');
     if(k==='medium'&&a.medium==='fixed')clear('P','Pg','Pref','Tt','Ma');
     if(k==='viscosity'){
       if(a.viscosity==='sutherland'){clear('mu');Object.assign(a,M.air);for(const z of ['mu0','T0','S'])state.origins['flow.'+z]='default'}
       else clear('mu0','T0','S');
     }
     if(k==='link'&&a.link)clear('h1');
     if(k==='solve'){
       const v=activeModel();
       for(const i of ['N','r','h1','rMax','H']){
         if(!D.modes[a.solve].includes(i))clear(i);
         else if(a[i]==null&&Number.isFinite(v[i])&&!(a.link&&i==='h1')){
           a[i]=v[i];state.origins[nameOf('plan',i)]='calculated';
         }
       }
       if(a.solve==='h1')a.link=false;
     }
     offset=0;layout();$('md-'+g+'-'+k)?.focus({preventScroll:true});
   }else if(x.id==='mdZoneSelect'){
     zone=Number(x.value);$('mdZoneEditor').innerHTML=zoneEditor();resetPlaceholders();updateZones();
   }else if(x.id==='mdZoneName'){
     state.userEdited=true;
     const a=state.zones[zone];a.name=x.value.trim()||'#'+(zone+1);x.value=a.name;
     $('mdZoneSelect').selectedOptions[0].textContent=a.name;calculate();
   }else if(Object.hasOwn(d,'mplKey'))plotMetric=x.value;
 });
 function loadWorksheet(fresh){
   changeSet(fresh);
   showNote(t('Inputs restored and recalculated. Open the original case to verify native evidence.','已从计算单恢复输入并重新计算。需重新读取原档，才能核实原生数据。'));
 }
 async function loadFile(file){
   try{
     if(!file.size||file.size>88*1048576)throw Error('size');
     const d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
     loadWorksheet(B.restore(d));
     return true;
   }catch{
     showNote(t('Use a CFDLens SI worksheet JSON. The current inputs were preserved.','请使用 CFDLens 导出的 SI 计算单 JSON。当前输入已保留。'),true);
     return false;
   }
 }
 async function copy(s=D.copyText(result)){
   if(!s||Object.keys(invalid).length)return;
   try{
     if(!navigator.clipboard?.writeText)throw Error('clipboard');
     await navigator.clipboard.writeText(s);
   }catch{
     const dialog=$('mdClipboard'),text=dialog.querySelector('textarea');
     text.value=s;dialog.showModal();text.select();
     let ok=false;
     try{ok=document.execCommand('copy')}catch{}
     if(ok)dialog.close();else return;
   }
   showNote(t('Settings copied for review. The SIM file is unchanged.','建议参数已复制，原始 SIM 保持不变。'));
 }
 root.addEventListener('click',async e=>{
   const el=e.target.closest('button');if(!el)return;
   const d=el.dataset,act=d.md;
   if(frame)calculate();
   if(d.tab){tab=d.tab;layout();$('mt-'+tab).focus({preventScroll:true});return}
   if(d.plan!=null){state.active=+d.plan;offset=0;tab='plan';layout();$('mp-'+state.active).focus({preventScroll:true});return}
   if(!act)return;
   if(act==='case'&&caseDoc)changeSet(D.fromCase(caseDoc),'plan');
   if(act==='new')changeSet(D.empty());
   if(act==='undo'&&lastForm){
     const prev=lastForm;lastForm=null;state=prev.state;units=prev.units;invalid=prev.invalid;tab=prev.tab;offset=0;layout();
     document.dispatchEvent(new CustomEvent('cfdlens:worksheet'));
   }
   if(act==='example')changeSet(D.example(),'plan');
   if(act==='open')$('mdFile').click();
   if(act==='native'){$('mdNative').open=true;$('mdNative').scrollIntoView({block:'start'})}
   if(act==='dismiss')$('mdClipboard').close();
   if(act==='length'){
     mark('flow','L',state.archive.values.L.value);state.origins['flow.L']='referenced';layout();
   }
   if(act==='wallpeak'&&caseDoc?.mesh?.wall)await selectEvidence({target:'field',map:'wall',field:'yplus',index:caseDoc.mesh.wall.index});
   if(act==='target'){mark('wall','target',1);tab='wall';layout()}
   if(act==='faces'){mark('resources','faces',state.archive.faces);state.origins['resources.faces']='selected';layout()}
   if(act==='resetPolicy'){
     state.policy={...D.defaultPolicy};
     for(const k in state.policy){delete invalid['policy.'+k];delete state.origins['policy.'+k]}
     mark('flow','tolerance',null);layout();
   }
   if(act==='prev'||act==='next'||act==='last'){
     offset=act==='prev'?Math.max(0,offset-40):act==='next'?offset+40:Math.floor((activeModel().rows.length-1)/40)*40;
     layerBody();
   }
   if(act==='clone'||act==='clearPlan'){
     if(Object.keys(invalid).length){showNote(t('Correct invalid entries first.','请先更正无效输入。'),true);return}
     lastForm={state:structuredClone(state),units:{...units},invalid:{...invalid},tab};
     state.userEdited=true;
     const from=plan(),index=act==='clone'?(state.active+1)%4:state.active,name=state.plans[index].name;
     for(const k of Object.keys(state.origins))if(k.startsWith(name+'.'))delete state.origins[k];
     if(act==='clone'){
       state.plans[index]={...structuredClone(from),name};
       for(const k of Object.keys(from))if(k!=='name')state.origins[name+'.'+k]=B.origin(state,from.name,k);
     }else state.plans[index]=D.empty().plans[index];
     state.active=index;offset=0;layout();
   }
   if(act==='copy')await copy();
   if(act==='zonePeak'){
     const hit=result.regions.rows[zone]?.measured;
     if(hit&&caseDoc?.mesh?.source===state.archive?.source)await selectEvidence({target:'field',map:'wall',field:'yplus',index:hit.index});
   }
   if(act==='zoneCopy')await copy(D.copyText(result,zone));
   if(act==='useGroupFaces'){
     const g=state.archive?.groups?.[state.zones[zone]?.group];
     if(g){mark('zone','faces',g.count);state.origins['zone'+zone+'.faces']='selected';
       $('md-zone-faces').value=String(g.count);calculate()}
   }
   if(act==='zoneAdd'){
     const names={one:[t('Zone ','区域 ')+(state.zones.length+1)],airframe:[t('Wing','机翼'),t('Fuselage','机身'),t('Nacelle','短舱'),t('Tail','尾翼')],
       vehicle:[t('Body','车身'),t('Wheels','车轮'),t('Underbody','车底')],duct:[t('Inlet','进口段'),t('Bend','弯段'),t('Diffuser','扩压段')]}[$('mdZonePreset').value];
     if(!names||state.zones.length+names.length>160){showNote(t('Up to 160 wall regions.','最多可设 160 个区域。'),true);return}
     state.userEdited=true;zone=state.zones.length;for(const name of names)state.zones.push({name,enabled:true});
     $('mdZoneEditor').innerHTML=zoneEditor();root.querySelector('#mdZones summary span').textContent=state.zones.length+t(' regions',' 个区域');calculate();
   }
   if(act==='zoneRemove'&&state.zones[zone]?.group==null){
     const prior=zone;
     lastForm={state:structuredClone(state),units:{...units},invalid:{...invalid},tab};
     state.userEdited=true;state.zones.splice(zone,1);zone=Math.max(0,zone-1);
     for(const group of [state.origins,invalid])for(const key of Object.keys(group)){
       const m=/^zone(\d+)\.(.*)$/.exec(key);if(!m||Number(m[1])<prior)continue;
       const original=group[key];delete group[key];
       if(Number(m[1])>prior)group['zone'+(Number(m[1])-1)+'.'+m[2]]=original;
     }
     layout();
   }
   if(['html','csv','json'].includes(act)&&!Object.keys(invalid).length){
     const base='CFDLens-Mesh-'+plan().name+'.';
     try{
       const body=act==='html'?B.report(result,log):act==='csv'?B.csv(result):B.json(result);
       save(body,base+act,act==='html'?'text/html':act==='csv'?'text/csv':'application/json');
       showNote(t('Export prepared. Check the download location.','文件已生成，请查看保存位置。'));
     }catch{showNote(t('Export failed. Check layer counts and available memory.','导出失败，请检查层数与可用内存。'),true)}
   }
 });
 function applyFeedback(record,packet){
   if(!record?.mesh||record!==caseDoc||!packet?.selected)return;
   changeSet(D.fromCase(record,packet),'plan');
   showNote(t('A local comparison was generated. Undo restores your previous worksheet.',
     '已生成局部对照。点“撤销替换”可恢复联动前的计算单。'));
 }
 function syncFeedback(record,packet){
   if(record!==caseDoc||!state?.archive||!packet)return;
   const identifier=s=>s?.selected?.solved?.local?JSON.stringify([s.selected.index,s.config,s.source,s.field]):'';
   if(identifier(state.feedback)===identifier(packet))return;
   if(state.userEdited||Object.keys(invalid).length){
     showNote(t('Your edited worksheet is unchanged. Use Compare in Mesh design to open the new selection. Undo restores the worksheet.',
       '当前计算单有手动修改，已保留。点“联动网格设计”可载入新选择，随后可撤销恢复。'));
     return;
   }
   const fresh=D.fromCase(record,packet);
   const a=state.active;
   state=fresh;
   if(state.plans[a]?.calibration)state.active=a;
   else if(!state.feedback)state.active=0;
   offset=0;layout();
 }
 return {render,loadFile,loadWorksheet,applyFeedback,syncFeedback,matches:a=>!!state?.archive&&caseDoc===a};
};
