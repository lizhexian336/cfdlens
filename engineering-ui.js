/* Read-only engineering and verification workspaces. No arbitrary file lookup,
 * scripts, remote requests, or formulas supplied by the input are executed. */
'use strict';
window.CFDEngineeringUI=function({T,esc,save,go,locate,jump}){
 const host=document.getElementById('engineering'),$=id=>document.getElementById(id);
 const E=CFDEngineering,D=CFDEngineeringData,F=CFDEngineeringImport,R=CFDEngineeringReport,Spatial=CFDSpaceAudit,rules=CFDEngineeringRules;
 const L=(cn,en)=>T(en,cn),zh=()=>document.documentElement.lang.startsWith('zh');
 const tabNames={review:['工程审查','Review'],force:['阻力分析','Forces'],shock:['压升追踪','Shocks'],map:['异常定位','Locations'],
    compare:['可比性','Compare'],library:['案例库','Library'],verify:['独立验证','Verification'],evidence:['证据','Evidence']};
 const categories={CONV:['收敛','Convergence'],FORCE:['气动力','Forces'],MESH:['网格','Mesh'],SHOCK:['压升与激波','Pressure rises'],
    THERMAL:['热力与守恒','Thermal / balance'],DATA:['数据完整性','Integrity'],BENCH:['基准','Benchmarks']};
 const levels={A:['实验对照','Experiment'],B:['真实求解器','Solver record'],C:['公开数值基准','Published benchmark'],D:['受控注入','Intervention'],
    E:['人工构造','Constructed'],F:['真实未决','Unresolved']};
 const roles={fault:['故障样本','Fault'],control:['正常对照','Control'],boundary:['判据边界','Boundary'],counterexample:['反例','Counterexample'],
   observation:['原始观测','Observation'],unlabelled:['未标注','Unlabelled'],missing:['缺失证据','Missing evidence'],benchmark:['基准','Benchmark']};
 const fmt=R.show,pct=x=>Number.isFinite(x)?(100*x).toFixed(1)+'%':'—';
 const opt=(k,n,on)=>`<option value="${esc(k)}"${on?' selected':''}>${esc(n)}</option>`;
 const btn=(id,cn,en,extra='')=>`<button type="button" id="${id}" ${extra}>${L(cn,en)}</button>`;
 const h=(id,value)=>{$(id).innerHTML=value};
 const stats=rows=>`<div class="ev-stats">${rows.map(([k,v])=>`<div><small>${esc(k)}</small><strong>${esc(v??'—')}</strong></div>`).join('')}</div>`;
 const json=x=>'<pre>'+esc(JSON.stringify(x,null,2))+'</pre>';
 const badge=v=>`<span class="ev-status ev-${['PASS','WARNING','FAIL','MISSING_EVIDENCE','INCONCLUSIVE'].includes(v)?v:'OTHER'}">${esc(zh()?R.statusNames[v]||v:v)}</span>`;
 const title=id=>{const rule=rules.byId[id];return rule?(zh()?rule.zh:rule.en):id};
 const sig=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),i=>i.toString(16).padStart(2,'0')).join('');
 const separator='  ·  ';
 let owner=null,input=null,analysis=null,reference=null,extra={},tab='review',library=null,receipt=null,packPromise=null,fieldChoice='cp',
  selectedCard=null,detailCode=null,category='',severity='alerts',activeRun=0,filters={type:'',domain:'',solver:'',role:'',search:'',level:''},windowOptions=null,stream=null;
 const require=(flag,msg)=>{if(!flag)throw Error(msg)};
 async function unpack(a){
   require(a?.bytes>0&&a.bytes<=28*1024**2&&typeof a.data==='string'&&a.data.length<=24000000&&D.sha(a.sha256),'Packet size');
   const bytes=Uint8Array.from(atob(a.data),t=>t.charCodeAt(0));
   const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
   const data=new Uint8Array(a.bytes);let j=0;
   try{for(;;){
     const {value,done}=await reader.read();if(done)break;
     require(j+value.length<=a.bytes,'Length');data.set(value,j);j+=value.length;
   }}finally{reader.cancel().catch(()=>{})}
   require(j===a.bytes&&await sig(data)===a.sha256,'Package checksum');
   return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(data));
 }
 async function loadLibrary(){
    if(library)return library;
    if(!packPromise)packPromise=unpack(window.CFDKnowledgePack?.compressed);
    const data=await packPromise;
    require(Array.isArray(data.cards)&&data.cards.length<=5000&&D.sha(data.hash),'Catalogue');
    library=data;
    if(!receipt&&data.summary)receipt=data.summary;
    return library;
 }
 async function libraryInput(c){
   const packet=window.CFDKnowledgePack.inputs[c.case_id];
   require(packet&&packet.sha256===c.checksum,L('缺少原始证据，请使用本机完整证据版。','The local evidence pack is required.'));
   return D.normalize(await unpack(packet));
 }
 function notify(msg,ok=false){
   const n=$('evAlert');if(!n)return;
   n.hidden=!msg;n.textContent=msg||'';n.classList.toggle('ok',ok);
 }
 const safe=fn=>async(...a)=>{
   try{notify('');return await fn(...a)}
   catch(e){notify(L('未完成 · ','Not completed · ')+String(e.message).slice(0,300))}
 };
 function compute(){
   analysis=input?E.evaluate(input,{window:windowOptions||{},lang:zh()?'zh':'en'}):null;
 }
 function use(next,info={},target='review'){
    const data=D.normalize(next);
    const r=E.evaluate(data,{lang:zh()?'zh':'en'});
    input=data;extra=info;analysis=r;detailCode=null;category='';severity='alerts';reference=null;windowOptions=null;tab=target;fieldChoice='cp';
 }
 function sourceLabel(){
    if(!input)return L('请选择需要复核的输入','Choose an input');
    return extra.card?extra.card.case_id+' · '+(zh()?extra.card.title:title(extra.card.target)):input.source.id;
 }
 function packet(){
   return R.pack(input,analysis,{digest:extra.digest,record:extra.live?owner?.run:null,type:extra.card?.source_type,case_id:extra.card?.case_id,
     comparison:reference?D.compare(input,reference.data,reference.purpose):null,context:extra.card?
       {source:extra.card.source_reference,anchors:extra.card.raw_evidence,confirmed_cause:extra.card.confirmed_root_cause,
        basis:extra.card.cause_evidence,limits:extra.card.limitations}:null});
 }
 function layout(){
   host.innerHTML=`<div class="ev-heading">
    <div><div class="overline">CFDLens · ${L('工程诊断与核验','Engineering diagnostics & verification')}</div><h1 id="evSource"></h1><div id="evSub"></div></div>
    <div class="ev-actions">${btn('evBack','当前工况','Current case')+btn('evOpen','导入证据','Import evidence','class="solid"')}
       <input type="file" id="evFile" accept=".json,.csv,.log,.txt,log.*" hidden></div>
   </div>
   <details id="evDataHelp"><summary>${L('导入格式及大温度场选项','Input formats and large temperature tables')}</summary>
    <div class="ev-bar"><label>${L('温度复核上限 K','Temperature review limit K')} <input id="evTempCap" type="number" step="any" min="0" placeholder="${L('可留空','Optional')}"></label>
    ${btn('evChooseField','选择温度 CSV','Select field CSV')}</div>
    <p>${L('温度场 CSV 最多 1 GiB。需要 Temperature (K)、X (m)、Y (m)、Z (m)。仅使用这四列，逐块统计整表极值与超过指定上限的行数。未填阈值时不判定超限。','Temperature CSV up to 1 GiB. Reads Temperature (K), X (m), Y (m), Z (m) only. Overall extrema and the number above an optional limit are streamed from all rows.')}</p>
    <p>${L('其他文件上限 96 MiB。支持工程 JSON、FoamLab 报告、OpenFOAM 日志，以及迭代步或时间监视器 CSV。截面 CSV 使用 section、side、x_c、Cp。','Other files up to 96 MiB. Engineering JSON, FoamLab reports, OpenFOAM logs and iteration or time CSV. Section columns are section, side, x_c, Cp.')}</p></details>
   <div class="ev-bar" id="evReading" hidden><progress id="evProgress" value="0" max="100"></progress>
       <span id="evReadStats" role="status"></span>${btn('evCancel','取消读取','Cancel')}</div>
   <div class="ev-tabs" role="navigation">${Object.entries(tabNames).map(([k,v])=>`<button type="button" data-eng="${k}">${L(...v)}</button>`).join('')}</div>
   <div id="evAlert" hidden role="alert"></div>
   <div id="evContent"></div>
   <div class="ev-bottom"><span>${L('本地规则 · 只读证据 · 不自动确认物理根因','Local rules · Read-only · No automatic physical cause claims')}</span>
     <div class="ev-actions">${btn('evCSV','检查 CSV','Findings CSV')+btn('evJSON','工程 JSON','Evidence JSON')+btn('evHTML','工程报告 HTML','Engineering HTML','class="solid"')}</div>
   </div>`;
   for(const b of host.querySelectorAll('[data-eng]'))b.onclick=()=>select(b.dataset.eng);
   $('evOpen').onclick=()=>$('evFile').click();
   $('evChooseField').onclick=()=>$('evFile').click();
   $('evCancel').onclick=()=>stream?.abort();
   $('evFile').onchange=safe(async()=>{
      const file=$('evFile').files[0];$('evFile').value='';if(!file)return;
      const id=++activeRun;
      const {record,digest}=await fileData(file);if(id!==activeRun)return;
      use(record,{digest},record.signals?.length?'shock':record.history?.cdp?'force':record.source.blockManifestSHA256?'map':'review');
      $('evDataHelp').open=false;await render();
   });
   $('evBack').onclick=safe(async()=>{
     if(!owner)return;
     ++activeRun;use(CFDEngineeringLink.sample(owner),{live:true,digest:owner.fileDigest});await render();
   });
   $('evCSV').onclick=safe(()=>save(R.findingsCSV(packet()),'CFDLens-checks.csv','text/csv'));
   $('evJSON').onclick=safe(()=>save(JSON.stringify(packet(),null,2),'CFDLens-engineering.json','application/json'));
   $('evHTML').onclick=safe(()=>save(R.html(packet(),zh()),'CFDLens-engineering.html','text/html'));
 }
 async function fileData(file){
   const table=window.CFDEngineeringTable;
   if(table&&/\.csv$/i.test(file.name)&&table.recognizes(await file.slice(0,8192).text())){
     const cap=$('evTempCap'),threshold=cap.value===''?null:cap.valueAsNumber;
     require(!cap.validity.badInput&&(threshold==null||Number.isFinite(threshold)&&threshold>0),L('温度上限必须为正数，单位 K。','Use a positive limit in K.'));
     stream?.abort();const controller=new AbortController();stream=controller;
     $('evReading').hidden=false;$('evProgress').value=0;
     try{
       const {input:record,digest}=await table.fromFile(file,{threshold,signal:controller.signal,progress:x=>{
         if(stream===controller){
           $('evProgress').value=x.bytes/x.size*100;
           $('evReadStats').textContent=Math.ceil(x.bytes/1048576)+' / '+Math.ceil(x.size/1048576)+' MiB · '+x.rows+' '+L('行','rows')+' · 1 MiB / '+L('块','block');
         }
       }});
       return {record,digest};
     }finally{if(stream===controller){stream=null;$('evReading').hidden=true}}
   }
   require(file.size>0&&file.size<=96*1024**2,L('文件大小超限。','File size'));
   const raw=new Uint8Array(await file.arrayBuffer()),digest=await sig(raw);
   return {record:await F.input(new TextDecoder('utf8',{fatal:true}).decode(raw),file.name,digest),digest};
 }
 function heading(){
   $('evSource').textContent=sourceLabel();
   const label=extra.card?L(...levels[extra.card.source_type]):L('当前输入','Current input');
   $('evSub').textContent=[input?.source?.solver,input?.source?.version,label,input?.model?.regime,analysis?.ruleVersion].filter(Boolean).join(separator);
   for(const b of host.querySelectorAll('[data-eng]'))b.setAttribute('aria-pressed',String(b.dataset.eng===tab));
   for(const b of ['evJSON','evCSV','evHTML'])$(b).disabled=!input;
 }
 function select(k){
   if(!Object.hasOwn(tabNames,k))return;tab=k;notify('');render();
 }
 async function render(){
   heading();const id=++activeRun;
   const target=$('evContent');
   target.replaceChildren();
   try{
     if(tab==='library'||tab==='verify'){
       target.textContent=L('正在校验本地索引…','Checking local library…');
       await loadLibrary();if(id!==activeRun)return;
       if(tab==='library')return showLibrary();return showVerification();
     }
     if(!analysis){target.textContent=L('请选择工况或案例。','Select a case.');return}
     if(tab==='review')review();
     if(tab==='force')forces();
     if(tab==='shock')shocks();
     if(tab==='map')spatial();
     if(tab==='compare')comparison();
     if(tab==='evidence')evidence();
   }catch(e){notify(String(e.message).slice(0,250))}
 }
 function review(){
    const s=analysis.summary,r=analysis,flags=r.checks.filter(x=>x.alert);
    const summary=stats([[L('可判定','Evaluated'),s.evaluated],[L('未通过','Failed'),s.fail],[L('需复核','Review'),s.warn],
      [L('缺证或不确定','Withheld'),s.missing],[L('不适用','Out of scope'),s.notApplicable]]);
    h('evContent',summary+`<section class="ev-panel"><div class="ev-bar">
      <label>${L('物理类别','Category')} <select id="evCategory">${opt('',L('全部','All'),!category)+Object.entries(categories).map(([k,v])=>opt(k,L(...v),category===k)).join('')}</select></label>
      <label>${L('严重程度与状态','Severity and state')} <select id="evSeverity">${opt('alerts',L('告警与未通过','Alerts'),severity==='alerts')+
         opt('',L('所有状态','All states'),severity==='')+E.states.map(k=>opt(k,zh()?R.statusNames[k]:k,k===severity)).join('')}</select></label>
      <span id="evTotal"></span>
      </div><div class="ev-columns"><div id="evList"></div><div id="evFinding"></div></div></section>`);
    const refresh=()=>{
       const rows=r.checks.filter(t=>(!category||rules.byId[t.id].category===category)&&
          (severity==='alerts'?t.alert:!severity||t.status===severity)).sort((a,b)=>Number(b.status==='FAIL')-Number(a.status==='FAIL'));
       $('evTotal').textContent=rows.length+' / '+r.checks.length;
       if(!rows.some(v=>v.id===detailCode))detailCode=rows[0]?.id;
       h('evList',rows.map(v=>`<button data-rule="${v.id}" aria-pressed="${v.id===detailCode}">${badge(v.status)} <b>${esc(title(v.id))}</b><small>${v.id}</small></button>`).join(''));
       if(!rows.length){h('evFinding','<p>'+L('当前筛选没有告警。可切换到所有状态，查看缺项和不适用项。','No matching alert. Review all states to see missing evidence.')+'</p>');return}
       for(const b of $('evList').querySelectorAll('[data-rule]'))b.onclick=()=>{detailCode=b.dataset.rule;refresh()};
       const check=rows.find(t=>t.id===detailCode);
       const current=extra.live&&owner,hasSeries=current?.values&&/^(CONV|FORCE)/.test(check.id);
       const code=check.id,candidate=code.startsWith('FORCE.')?'drag':code.startsWith('SHOCK.')?'gradient':
          code==='MESH.QUALITY'?'quality':code==='MESH.PEAK'?'cp':code==='MESH.YPLUS'?'yplus':
          code==='THERMAL.HOT'?'hot':null;
       const hasMap=candidate&&(current?.post||analysis.locations?.length);
       const canDesign=code==='MESH.YPLUS'&&current&&window.CFDWallFeedback?.sourceFor(current);
       h('evFinding',`<div class="ev-actions">${hasSeries?btn('evToCurve','查看对应曲线','See history'):''}${hasMap?btn('evToMap','定位原面或单元','Locate values'):''}
          ${canDesign?btn('evToWall','反算近壁网格','Redesign prism layers','class="solid"'):''}
          ${code.startsWith('FORCE.')&&input.history?.cd?btn('evToDrag','联查阻力','Inspect drag'):''}
          ${code.startsWith('SHOCK.')?btn('evToRise','查看压升区间','Inspect rise'):''}
          ${btn('evRuleCases','查看案例与反例','View examples')}</div>`+R.diagnosis(check,zh()));
       const values=$('evFinding').querySelector('article pre');
       if(values){
         const block=document.createElement('details'),summary=document.createElement('summary');
         summary.textContent=L('查看原始数值','Inspect raw values');
         block.open=!document.body.classList.contains('focusUI');
         block.className='ev-raw';
         values.replaceWith(block);block.append(summary,values);
       }
       if(hasSeries)$('evToCurve').onclick=()=>jump({target:check.id.startsWith('CONV')?'eq':'loads',series:check.observation?.values?.equation});
       if(hasMap)$('evToMap').onclick=()=>{fieldChoice=candidate;select('map')};
       if(canDesign)$('evToWall').onclick=()=>jump({target:'feedback'});
       if($('evToDrag'))$('evToDrag').onclick=()=>select('force');
       if($('evToRise'))$('evToRise').onclick=()=>select('shock');
       $('evRuleCases').onclick=()=>{filters.search=check.id;filters.role='';filters.solver='';filters.type='';filters.domain='';filters.level='';selectedCard=null;select('library')};
    };
    $('evCategory').onchange=e=>{category=e.target.value;refresh()};
    $('evSeverity').onchange=e=>{severity=e.target.value;refresh()};refresh();
 }
 function forces(){
    const h0=input.history,q=analysis.drag;
    h('evContent',`<div class="ev-panel"><h2>${L('有符号阻力分量','Signed drag decomposition')}</h2>
      <p>${L('迭代按样本等权。非等间距物理时间按梯形积分，半窗边界按时间中点处理。各图纵向独立缩放。','Iteration labels have equal weight. Physical time uses trapezoidal weights. Each chart has its own scale.')}</p>
      <div class="ev-bar">
      <label>${L('起点','Start')} <input type="number" step="any" id="evFrom" value="${esc(q.window?.start??'')}"></label>
      <label>${L('终点','End')} <input type="number" step="any" id="evTo" value="${esc(q.window?.end??'')}"></label>
      ${btn('evApply','更新窗口','Apply','class="solid"')+btn('evAll','全部末段','Last segment')+btn('evLast','末 50 点','Last 50')+btn('evDragExport','分量 CSV','Drag CSV')}
      </div><div id="evForcePlot">${R.force(analysis,zh())}</div>
      <details><summary>${L('定义、相关性、闭合上限与最差步','Definitions, covariance, limits and worst row')}</summary>
      ${json({references:q.refs,synchrony:q.sync,limits:q.tolerance,peak:q.worst})}</details>
      ${analysis.forceRegions?.length?'<h3>'+L('末步区域贡献 · 仅此快照','Regional contributions · one saved state')+'</h3>'+
         R.table([L('壁面','Region'),L('原面数','Faces'),'Drag / N','CD','CDp','CDf','qS / N'],analysis.forceRegions.map(t=>[t.name,t.count,t.force_N,t.value,t.cdp,t.cdf,t.scale_N])):''}
       <div id="evForceNote"></div></div>`);
    if(q.rows?.length)window.CFDEvidencePlots.drag($('evForcePlot'),q.rows,{L,fmt});
    const update=safe(async w=>{
       const data=E.evaluate(input,{window:w,lang:zh()?'zh':'en'});
       require(data.drag.window,L('该窗口没有连续、可用的原始采样。','No eligible samples in this interval.'));
       analysis=data;windowOptions=w;forces();
    });
    $('evApply').onclick=()=>{
      const from=$('evFrom').valueAsNumber,to=$('evTo').valueAsNumber;
      if(!D.finite(from)||!D.finite(to)||to<from)return notify(L('起止范围不正确。','Invalid bounds.'));
      update({from,to});
    };
    $('evLast').onclick=()=>update({count:50});$('evAll').onclick=()=>update({count:100000});
    $('evDragExport').disabled=!q.rows?.length;
    $('evDragExport').onclick=()=>save(R.forceCSV(analysis),'CFDLens-drag.csv','text/csv');
    if(!h0?.cdp||!h0?.cdf)$('evForceNote').textContent=L('需要同一时间序列的 CD、CDp、CDf、同一选面和参考量。日志中的前、后轴分配不是摩擦阻力。','Supply synchronized CD, CDp and CDf, a common load scope and reference quantities. Do not use axle splits.');
 }
 function shocks(){
   const t=analysis.tracking,summary=analysis.signals;
   const candidates=summary.rows.flatMap(v=>v.valid?[...v.candidates,...v.weak]:[]);
   const lines=candidates.map(x=>[x.station,x.side,x.x,x.bracket.map(t=>fmt(t)).join('–'),x.rise,x.width,x.support,
      x.obliqueCompatible?L('是','Yes'):'—',x.reverseShear?L('共现','Nearby'):'—',x.normal?.consistent==null?'—':L(x.normal.consistent?'相容':'不符',String(x.normal.consistent))]);
   const headings=[L('测站','Station'),L('翼面','Side'),'x/c',L('括区','Bracket'),'ΔCp',L('10–90% 宽度','10–90% width'),L('证据','Support'),L('下游超声速','Supersonic exit'),'Cf < 0',L('法向关系','Normal jump')];
   const frame=t.eligible?R.table(['Step A','Step B',L('测站','Station'),L('翼面','Side'),'x/c A','x/c B','Δx/c','Δ(ΔCp)','ΔCL','ΔCD'],
     t.pairs.map(x=>[x.from,x.to,x.station,x.side,x.x0,x.x1,x.delta,x.deltaRise,x.deltaCL,x.deltaCD])):'';
   const data=summary.rows.map(x=>[x.station,x.side,x.samples,x.valid?x.candidates.length:'—',x.weak?.length,x.noise?.length,
      x.leading?.length,x.recovery?'✓':'—',x.ignoredWallMach?L('已排除壁面 Ma','Excluded wall Ma'):(x.reason||'')]);
   h('evContent',`<section class="ev-panel"><div class="ev-bar"><h2>${L('截面压升候选与轨迹','Section pressure rises and tracking')}</h2>${btn('evShockCSV','候选 CSV','Candidates CSV')}</div>
    <p>${L('按真实 Cp 增大的物理方向计算。坐标倒置只用于绘图。候选不等于确认的激波，未使用无滑移壁面马赫数。','Positive physical Cp recovery is evaluated independently of the plotting axis. No-slip wall Mach is excluded. Candidates remain unconfirmed.')}</p>
    <div id="evPressureChart"></div>
    ${summary.rows.length?R.table([L('测站','Station'),L('侧别','Side'),L('样本','Samples'),L('有支持','Supported'),L('仅压力','Pressure only'),L('尖峰','Impulses'),L('前缘','Leading edge'),L('亚声速恢复','Recovery'),L('备注','Notes')],data):
     '<p>'+L('请用“导入证据”载入 section,side,x_c,Cp 曲线，可追加 mach,mach_source,pressure_pa,density_kg_m3,cf。','Import section, side, x_c, Cp and optional mach, mach_source, pressure_pa, density_kg_m3, cf.')+'</p>'}
    ${lines.length?R.table(headings,lines):'<p>'+L('无可定位的候选区。未据此推断无激波。','No located candidate. Their absence is not established.')+'</p>'}
    <div id="evShockLocate" class="ev-actions"></div>
    <h3>${L('多保存步','Saved frames')}</h3>
    <p>${t.eligible?L('匹配区间 ','Aligned frame pairs ')+t.pairs.length+' · '+esc(t.axis)+' · '+(t.physical?L('有物理时间标记','Physical clock supplied'):L('仅为迭代步差异，不能当作真实振荡。','Iteration changes only. No physical oscillation inferred.')):
       L('缺少至少两份身份一致、具有独立证据的场，不生成轨迹。','No trajectory without two matching snapshots with independent support.')+' '+esc(t.reason)}</p>
    ${frame}
    ${t.events?.length?R.table(['From','To','Station','Side','Event','x/c','Other'],t.events.map(z=>[z.from,z.to,z.station,z.side,z.event,z.x,z.other?.join(', ')])):''}
    <details><summary>${L('跨站核对、上下游和法向跃迁证据','Cross-station, upstream and downstream evidence')}</summary>
      ${json({candidates,stationPairs:summary.consistentPairs,tracking:t})}</details></section>`);
   window.CFDEvidencePlots.sections($('evPressureChart'),input,analysis,{L,fmt,esc});
   $('evShockCSV').disabled=!candidates.length;
   $('evShockCSV').onclick=()=>save(R.csv([headings,...lines]),'CFDLens-pressure-rises.csv','text/csv');
   if(extra.live&&owner.post?.wall){
     for(const [i,c]of candidates.slice(0,16).entries()){
       const line=input.signals.find(x=>x.station===c.station&&x.side===c.side);
       if(!line||line.source!==owner.identity||line.step!==owner.step||!line.faceOffsets)continue;
       const g=owner.post.wall,k=line.faceOffsets[c.sampleBounds[1]];
       if(g.ids[k]!==c.originalFaces?.[1]||Math.abs(g.f.cp[k]-line.cp[c.sampleBounds[1]])>1e-10)continue;
       const b=document.createElement('button');b.textContent=L('定位压升','Locate rise')+' '+c.station+' / '+c.side+' '+fmt(c.x);
       b.onclick=safe(()=>locate({g,i:k,wall:true,field:'cp',note:L('原面交段 · 压升括区 ','Native segment · rise bracket ')+c.bracket.map(t=>fmt(t)).join('–')}));
       $('evShockLocate').appendChild(b);
     }
   }
 }
 function spatial(){
   const options=Object.entries(Spatial.types).map(([k,v])=>opt(k,T(...v.label))).join('');
   const scan=input.trace.find(x=>x?.operation==='Temperature extrema');
   h('evContent',`<section class="ev-panel"><h2>${L('原面与体单元定位','Original entity locations')}</h2>
      ${scan?stats([[L('全表行数','Rows'),scan.rows],['T max / K',fmt(input.thermal?.maximum?.value)],['T min / K',fmt(input.thermal?.minimum?.value)],
        [L('复核上限 K','Limit K'),scan.threshold_K],[L('全表超过上限','Rows above'),scan.exceeded],[L('非正温度 K','Non-positive'),scan.nonpositive_K]])+
        '<p>'+L('下表为最热的记录（最多 24 行）。CSV_LINE 含标题行，仅是文件行号。阈值和计数固定于读取时，修改后请重新选取文件。','Up to 24 hottest rows. CSV_LINE includes the header and has no geometric identity. Reopen to update the limit or count.')+'</p>':''}
      <div class="ev-bar"><select id="evField" aria-label="Field">${options}</select>
      <label>${L('阈值','Threshold')}<input id="evLimit" type="number" step="any" placeholder="${L('自动','auto')}"></label>
      ${btn('evLocate','查找','Locate','class="solid"')+btn('evLocateCSV','位置 CSV','Locations CSV')}</div>
      <p class="ev-note">${L('只有同源同一步的拓扑和实体键核对成功才能跳转。未声明门槛时，高值排序仅用于巡检。始终保留原始测量值，不把显示三角形当作原始面。','A location jump requires the same verified source and step. Rank-based markers are for inspection. Display triangles never replace solver IDs.')}</p>
      <div id="evSpots"></div></section>`);
   const available=extra.live&&owner?.post;
   if(!available){
     $('evLimit').disabled=true;
     $('evLimit').placeholder=L('已封存','Archived');
   }
   const find=safe(()=>{
      const value=$('evLimit').value,field=$('evField').value,spec=Spatial.types[field];
      const ranked=available?Spatial.ranked(owner,field,value===''?{}:{threshold:Number(value)}):null;
      const picks=ranked?.locations||analysis.locations.filter(t=>t.kind===field||field==='drag'&&t.kind==='drag_density'||field==='hot'&&t.kind==='temperature');
      const columns=['ID','Type','XYZ / m','Boundary','Index','Owner','Value','Unit','Limit','Kind'];
      const rows=picks.map(t=>[t.id,t.idType,t.position?.map(v=>fmt(v)).join(', '),t.boundary||t.region,t.offset??t.index,t.owner,t.value,t.unit,t.limit,t.policy||t.method]);
      h('evSpots',`<p>${esc(ranked?.reason||spec.effect)}　${L('标记数','Marks')} ${ranked?.flagged??picks.length} · ${L('列出','Showing')} ${picks.length}
        ${ranked?.available?' · '+esc(ranked.policy)+' · '+fmt(ranked.threshold):''}</p>
        <div class="ev-actions" id="evPick"></div>${rows.length?R.table(columns,rows):'<p>'+L('该记录没有可核实的对应位置。','No registered locations available for this field.')+'</p>'}
        <details><summary>${L('原值、影响与复验方法','Original values, effects and checks')}</summary>${json(picks)}</details>`);
      for(const z of picks){
        const spot=extra.live&&Spatial.resolve(owner,z);if(!spot)continue;
        const b=document.createElement('button');b.textContent='#'+z.id+' · '+fmt(z.value);
        b.onclick=safe(()=>locate({...spot,note:spec.check+' · '+z.operator+' '+fmt(z.limit)+' · '+spec.effect}));
        $('evPick').appendChild(b);
      }
      $('evLocateCSV').disabled=!rows.length;$('evLocateCSV').onclick=()=>save(R.csv([columns,...rows]),'CFDLens-locations.csv','text/csv');
   });
   $('evField').value=fieldChoice;
   $('evField').onchange=()=>{fieldChoice=$('evField').value;$('evLimit').value='';find()};$('evLocate').onclick=find;
   if(!available&&analysis.locations.length){
     const k=analysis.locations[0].kind;
     const known=k==='temperature'?'hot':k==='drag_density'?'drag':k;
     if(Object.hasOwn(Spatial.types,known))$('evField').value=known;
   }
   find();
 }
 function comparison(){
    const bench=analysis.bench,p=reference?.purpose||'coefficient';
    h('evContent',`<section class="ev-panel"><h2>${L('两组结果是否可比','Can these results be compared?')}</h2>
     <div class="ev-bar"><select id="evPurpose" aria-label="Comparison purpose">${[['coefficient','力系数','Coefficients'],['cell','同一单元','Cell alignment'],['residual','绝对残差','Residual level'],['same_snapshot','同一存档','Same snapshot'],['attribution','单变量归因','Attribution']].map(t=>opt(t[0],L(t[1],t[2]),p===t[0])).join('')}</select>
     ${btn('evChooseRef','选择第二份证据','Select second record','class="solid"')}<input type="file" id="evRef" hidden></div>
     <div id="evPair"></div><p>${L('先确认坐标、参考量与几何。单元编号相同不证明网格顺序一致。模型不同只能在说明差异后作有限比较。','Coordinate, geometry and reference definitions must match. A cell number alone cannot prove identical mesh ordering.')}</p></section>
     <section class="ev-panel"><h2>${L('控制体与参考基准','Balances and benchmarks')}</h2>
     ${bench.taps?stats([[L('覆盖','Coverage'),bench.taps.valid+' / '+bench.taps.total],['MAE',fmt(bench.taps.mae)],['RMSE',fmt(bench.taps.rmse)],
       ['max |Δ|',fmt(bench.taps.max)],[L('最差站号','Worst station'),bench.taps.worst?.station]])+R.table(['Group','Valid','Missing','RMSE','MAE','Max'],
          bench.taps.groups.map(t=>[t.name,t.valid,t.missing,t.rmse,t.mae,t.max])):''}
       <p>${esc(input.benchmark?.label||'')} · ${L('统计量为已给参考数据下的差值，未替代不确定度评估。','Reported differences require separate uncertainty review.')}</p>
       ${json({deltas:bench.deltas,grid:bench.grid,mass:bench.mass,energy:bench.energy})}</section>`);
    const refresh=()=>{
       if(!reference){$('evPair').textContent=L('尚未选择第二份数据。','Select another record.');return}
       reference.purpose=$('evPurpose').value;
       const x=D.compare(input,reference.data,reference.purpose);
       h('evPair',`<h3>${esc(x.status)} · ${esc(reference.data.source.id)}</h3><p>${x.attributionAllowed?L('可以核查的单变量','Controlled variable')+' '+esc(x.variable):
            L('单变量归因不成立或证据不足。','A single-factor explanation is not supported.')}</p>`+
         R.table(['Key','A','B','Result'],['blocks','unknown','different','matches'].flatMap(k=>x[k].map(t=>[t.key,t.a,t.b,k]))));
    };
    $('evPurpose').onchange=refresh;
    $('evChooseRef').onclick=()=>$('evRef').click();
    $('evRef').onchange=safe(async()=>{
       const f=$('evRef').files[0];$('evRef').value='';if(!f)return;
       const mark=activeRun;reference=null;refresh();
       const rec=await fileData(f);if(mark!==activeRun)return;
       reference={data:rec.record,digest:rec.digest};refresh();
    });refresh();
 }
 function showLibrary(){
    const items=library.cards,types=Object.keys(levels);
    const selectOptions=(options,labels,selected)=>opt('',L('全部','All'),!selected)+options.map(k=>opt(k,labels?L(...labels[k]):k,k===selected)).join('');
    const choices=k=>[...new Set(items.map(t=>t[k]))].sort();
    const verified=receipt&&receipt.datasetSHA256===library.hash?new Map(receipt.results.map(t=>[t.case_id,t])):new Map();
    h('evContent',`<section class="ev-panel">
      <div class="ev-bar"><h2>${L('故障与对照','Failure cases and controls')}</h2><span>${esc(library.version)} · ${items.length} ${L('条记录','records')} · ${Object.keys(CFDKnowledgePack.inputs).length} ${L('条可离线回放','local replays')}</span></div>
      <div class="ev-filters">
       <label>${L('检索','Search')}<input type="search" id="evSearch" value="${esc(filters.search)}" placeholder="ID / Cp / DLR"></label>
       <label>${L('来源等级','Source class')}<select data-look="type">${selectOptions(types,levels,filters.type)}</select></label>
       <label>${L('场景','Role')}<select data-look="role">${selectOptions(Object.keys(roles),roles,filters.role)}</select></label>
       <label>${L('专业类别','Domain')}<select data-look="domain">${selectOptions(choices('category'),categories,filters.domain)}</select></label>
       <label>${L('求解器','Solver')}<select data-look="solver">${selectOptions(choices('solver'),null,filters.solver)}</select></label>
       <label>${L('验证状态','Validation status')}<select data-look="level">${selectOptions(choices('validation_status'),null,filters.level)}</select></label>
      </div><p id="evMatches"></p><div class="ev-columns"><div id="evRows"></div><div id="evCard"></div></div></section>`);
    const display=()=>{
       const visibles=items.filter(t=>(!filters.type||filters.type===t.source_type)&&(!filters.role||filters.role===t.role)&&(!filters.level||filters.level===t.validation_status)&&
         (!filters.domain||filters.domain===t.category)&&(!filters.solver||filters.solver===t.solver)&&
         [t.case_id,t.title,t.target,t.native_project,t.domain,t.actual_behavior,t.group,title(t.target)].join(' ').toLowerCase().includes(filters.search.trim().toLowerCase()));
       $('evMatches').textContent=visibles.length+' / '+items.length;
       if(!visibles.some(t=>t.case_id===selectedCard))selectedCard=visibles[0]?.case_id;
       h('evRows',visibles.map(t=>`<button data-id="${esc(t.case_id)}" aria-pressed="${selectedCard===t.case_id}"><small>${esc(t.case_id)}</small><b>${esc(zh()?t.title:title(t.target))}</b>
       <span>${esc(L(...levels[t.source_type]))} · ${esc(L(...roles[t.role]))}</span></button>`).join(''));
       for(const b of $('evRows').querySelectorAll('button'))b.onclick=()=>{selectedCard=b.dataset.id;for(const t of $('evRows').querySelectorAll('button'))t.setAttribute('aria-pressed',String(t===b));detail()};
       detail();
    };
    const detail=()=>{
      const t=items.find(t=>t.case_id===selectedCard);
      if(!t){$('evCard').textContent=L('没有匹配记录。','No matching record.');return}
      const onHand=Object.hasOwn(CFDKnowledgePack.inputs,t.case_id);
      const peers=items.filter(s=>s.target===t.target&&s.partition===t.partition&&s.case_id!==t.case_id&&
        (t.role==='control'?s.label==='positive'&&['observation','fault'].includes(s.role):s.role==='control')&&
        Object.hasOwn(CFDKnowledgePack.inputs,s.case_id));
      const pair=peers.find(s=>s.group===t.group&&s.source_type===t.source_type)||
        peers.find(s=>s.source_type===t.source_type)||peers[0];
      const v=verified.get(t.case_id);
      const confirmed=t.confirmed_root_cause||L('未确认，不作因果结论。','Not established.');
      h('evCard',`<div class="ev-id">${esc(t.case_id)} · ${esc(t.target)}</div>
        <h2>${esc(zh()?t.title:title(t.target))}</h2>
        <div class="ev-bar">${btn('evReplay','回放本例','Replay',onHand?'class="solid"':'disabled')+btn('evTwin','与对照比较','Compare control',pair&&onHand&&CFDKnowledgePack.inputs[pair.case_id]?'':'disabled')}</div>
        <p>${esc(L(...levels[t.source_type]))} · ${esc(t.solver)} · ${esc(t.solver_version||'—')} · ${esc(t.validation_status)} · ${esc(t.partition)}</p>
        ${pair?'<p class="ev-note">'+L('对照记录','Reference record')+'　'+esc(pair.case_id)+' · '+L(...levels[pair.source_type])+'</p>':''}
        <p>${esc(t.actual_behavior)}</p><p><b>${L('原定预期','Predeclared outcome')}</b>　${esc(t.expected_behavior)}</p>
        <p><b>${L('已确认根因','Confirmed cause')}</b>　${esc(confirmed)}</p>
        <p><b>${L('回归断言','Regression check')}</b>　${esc(v?.outcome||L('等待匹配的核验报告','Awaiting a matching report'))}</p>
        <p>${esc(t.limitations.join(' '))}</p>
        ${onHand?'':'<p>'+L('当前包仅含描述和摘要。请使用本机证据版或导入经核验的记录。','This build contains only the descriptor and digest. Use the local evidence edition.')+'</p>'}
        <div id="evTwinValues"></div>
        <details><summary>${L('原始证据、来源与校验值','Original evidence and digests')}</summary>${json(t.raw_evidence)}<div id="evOriginal"></div></details>
        <details><summary>${L('完整案例卡','Complete case card')}</summary>${json(t)}</details>`);
      const signature=activeRun;
      $('evCard').querySelector('details').ontoggle=safe(async e=>{
        if(!e.target.open||!onHand)return;
        const doc=await libraryInput(t);
        if(t.case_id===selectedCard&&signature===activeRun){
          const text=JSON.stringify(doc,null,2);
          h('evOriginal','<pre>'+esc(text.slice(0,12000))+'</pre>'+(text.length>12000?L('预览已截断，可导出完整工程 JSON。','Preview limited. Export full JSON for all values.'):''));
        }
      });
      $('evReplay').onclick=safe(async()=>{
        const doc=await libraryInput(t);if(signature!==activeRun||selectedCard!==t.case_id)return;
        use(doc,{card:t,digest:t.checksum},t.category==='BENCH'?'compare':t.category==='FORCE'?'force':t.category==='SHOCK'?'shock':'review');
        if(tab==='review'){severity='';category=t.category;detailCode=t.target}
        await render();host.scrollIntoView({block:'start'});
      });
      $('evTwin').onclick=safe(async()=>{
         if(!pair)return;
         const a=await libraryInput(t),b=await libraryInput(pair);
         if(signature!==activeRun||selectedCard!==t.case_id)return;
         const compare=[a,b].map((x,i)=>{
            const r=E.evaluate(x).checks.find(q=>q.id===t.target);
            return {id:(i?pair:t).case_id,source:(i?pair:t).source_type,status:r.status,values:r.observation.values};
         });
         h('evTwinValues',`<h3>${L('仅对照规则表现，工况未作等价假设','Compare rule behavior only, no matching CFD conditions assumed')}</h3>${
           R.table(['ID','Type','Status'],compare.map(q=>[q.id,q.source,q.status]))}${json(compare)}`);
      });
    };
    for(const b of host.querySelectorAll('[data-look]'))b.onchange=()=>{filters[b.dataset.look]=b.value;display()};
    $('evSearch').oninput=e=>{filters.search=e.target.value;display()};display();
 }
 function showVerification(){
   const v=receipt;
   const attached=v&&v.ruleVersion===E.version&&v.datasetSHA256===library.hash&&v.schema==='CFDLens.Verification/1';
   h('evContent',`<div class="ev-panel"><div class="ev-bar"><h2>${L('独立验证中心','Independent verification')}</h2>
      ${btn('evLoadVerification','载入回归报告','Read verification JSON')}<input id="evVerifyFile" type="file" accept=".json" hidden></div>
      <p>${L('测试通过表示与预先规定的行为一致。数值检查、统计性能和物理验证的口径分开。','A test pass means a declared expectation was met. This is separate from a CFD acceptance decision.')}</p>
      <code>node tools/verify.cjs --full --browser</code><p>${L('当前数据集','Current data set')} ${esc(library.version)} · ${esc(library.hash)}</p><div id="evResults"></div></div>`);
   $('evLoadVerification').onclick=()=>$('evVerifyFile').click();
   $('evVerifyFile').onchange=safe(async()=>{
      const f=$('evVerifyFile').files[0];$('evVerifyFile').value='';if(!f)return;
      require(f.size>0&&f.size<=48*1024**2,L('核验报告大小不符。','Report size'));
      const raw=await f.arrayBuffer(),q=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
      require(q?.schema==='CFDLens.Verification/1'&&q.ruleVersion===E.version&&q.datasetSHA256===library.hash&&
          Array.isArray(q.levels)&&q.levels.length===7&&q.levels.every(t=>t&&Number.isInteger(t.level))&&
          Array.isArray(q.results)&&q.results.length<=library.cards.length&&q.results.every(t=>library.cards.some(x=>x.case_id===t.case_id&&x.checksum===t.input))&&
          Array.isArray(q.metrics?.byOrigin)&&q.metrics.byOrigin.length<128&&q.summary?.cases?.total===q.results.length&&q.time?.utc,
          L('报告版本、数据集或证据身份不匹配。','Unmatched report or input identity.'));
      require(q.summary.cases.pass===q.results.filter(x=>x.outcome==='PASS').length&&q.summary.cases.fail===q.results.filter(x=>x.outcome==='FAIL').length&&
        new Set(q.results.map(x=>x.case_id)).size===q.results.length&&Array.isArray(q.failures),'Inconsistent counts');
      q.fileSHA256=await sig(new Uint8Array(raw));q.loaded=true;receipt=q;
      if(tab==='verify')showVerification();
   });
   if(!attached){$('evResults').textContent=L('暂无与本版本匹配的回归回执。运行上面的命令，再载入 report.json。','No matching receipt. Run the displayed command and load report.json.');return}
   const t=v.summary.cases;
   const values=v.metrics.byOrigin;
   h('evResults',`<p class="ev-note">${v.loaded?L('用户载入的结果，仅做身份与数量核查','User supplied results, identifiers and counts checked only'):
     L('本构建随附的外部回归快照','External regression snapshot supplied with this build')} · ${esc(v.time.utc)} · Git ${esc(v.git?.commit?.slice(0,12))}</p>
     ${stats([[L('运行结果','State'),v.state],[L('测试记录','Cases'),t.total],[L('通过','Passed'),t.pass],[L('失败','Failed'),t.fail],
       [L('缺失 / 跳过','Missing / skipped'),t.missing+' / '+t.skipped],[L('运行时间','Elapsed'),fmt(v.elapsedMs/1000)+' s']])}
     <h3>${L('七层结果','Seven distinct verification layers')}</h3>
     ${R.table(['Level','Status','Pass','Fail','Missing','Skipped',L('核查范围','Scope')],v.levels.map(t=>['L'+t.level,t.state,t.pass,t.fail,t.missing,t.skipped,t.scope]))}
     <h3>${L('按来源、划分和任务统计','Source, partition and task')}</h3>
     ${R.table(['Set','Type','Task','N','Labels','TP','TN','FP','FN','Precision','Recall','F1','FPR','FNR',L('覆盖','Coverage'),L('弃判','Abstain')],values.map(t=>
       [t.partition,t.type,t.measurement,t.records,t.labelled,t.TP,t.TN,t.FP,t.FN,pct(t.precision),pct(t.recall),pct(t.f1),pct(t.falsePositiveRate),pct(t.falseNegativeRate),pct(t.evidenceCoverage),pct(t.abstentionRate)]))}
     <p>${L('只评价预先指定的单条规则。未标注项不计入准确率，不同来源不合并。由少量同族样本无法推断实际工程总体误报率。','Only pre-labelled targets are scored. Sources are never pooled. These data do not establish a field-wide false-positive rate.')}</p>
     ${v.offTarget?'<p>'+esc(L('对照中的其他规则提示','Additional alerts on controls'))+' · '+esc(v.offTarget.map(x=>x.partition+' / '+x.type+' '+x.withOtherAlerts+' / '+x.controls).join(' · '))+'</p>':''}
     <details><summary>${L('失败与跳过项目','Failures and missing checks')}</summary>${json(v.failures.slice(0,200))}</details>
     <details><summary>${L('历史版本对照','Version comparisons')}</summary>${json(v.historical)}</details>
     <details><summary>${L('运行记录与归档摘要','Receipt and digest')}</summary>${json({source:v.git,ruleVersion:v.ruleVersion,environment:v.environment,receipt:v.fileSHA256,externalMesh:v.externalMesh?.overall,peakMiB:v.peakRSSMiB})}</details>`);
 }
 function evidence(){
   const c=extra.card;
   h('evContent',`<div class="ev-panel"><h2>${L('来源、量纲和处理记录','Provenance and unit conversion')}</h2>
     ${R.table(['ID','Source','Raw','Unit','SI','SI unit','Transform','Issue'],Object.entries(input.quantities)
          .map(([k,q])=>[k,q.from,q.value,q.unit,q.si,q.si_unit,q.conversion?'× '+q.conversion.scale+' + '+q.conversion.offset:null,q.problem]))}
     ${json({source:input.source,archive:extra.digest||null,geometry:input.geometry,model:input.model,mesh:input.mesh?.id,
          reference:input.reference,axes:input.axes,boundaries:input.boundaries,trace:input.trace,identity:input.integrity})}
     ${c?'<h3>'+L('案例证据与根因审核','Case evidence and adjudication')+'</h3>'+json({evidence:c.raw_evidence,controlledChange:c.injection,root:c.confirmed_root_cause,
        basis:c.cause_evidence,limits:c.limitations}):''}
     <details><summary>${L('原始序列预览','Sample preview')}</summary>
       ${json(Object.fromEntries(Object.entries(input.history||{}).filter(([k])=>k!=='equations').map(([k,v])=>[k,Array.isArray(v)?v.slice(-15):v])))}</details>
     <p>${L('工程 JSON 导出完整输入和分析，可离线重放。摘要提供内容一致性检查，不能认证来源作者。','JSON exports include the input and analysis for offline replay. Digests do not authenticate an author.')}</p>
     <details><summary>${L('数据接口与边界','Input capabilities')}</summary>${json(D.providers)}</details></div>`);
 }
 async function open(record,options={}){
   if(record!==owner||options.reset||options.input){
      owner=record;reference=null;windowOptions=null;analysis=null;input=null;extra={};
      if(options.input)use(options.input,{digest:options.digest},options.tab||'review');
      else if(record)use(CFDEngineeringLink.sample(record),{live:true,digest:record.fileDigest||null},options.tab||'review');
   }else if(options.tab)tab=options.tab;
   if(!input&&tab!=='verify')tab='library';
   layout();compute();await render();
 }
 function invalidate(){stream?.abort();++activeRun}
 return {open,invalidate,select,pack:packet,get selected(){return extra.card?.case_id}};
};
