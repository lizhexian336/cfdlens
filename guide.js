/* Read-only diagnostic centre. UI labels go through esc and the numerical
 * results are always recalculated from the selected record, including exports. */
'use strict';
window.CFDGuide=function({T,esc,fieldName,selectEvidence,go,save}){
 const $=id=>document.getElementById(id);
 let record=null,report=null,selected=0,filter='all',label='',delta=false;
 const n=x=>typeof x==='number'?Number(x.toPrecision(8)).toString():String(x??'—');
 const sev=k=>({fail:T('Failed','未通过'),warning:T('Review','需复核'),missing:T('Missing','缺证'),all:T('All','全部')})[k]||k;
 const badge=k=>`<span class="dx-tag dx-${esc(k)}">${esc(sev(k))}</span>`;
 const readable=v=>esc(n(v));


 function first(){
   if(!report)return '';
   const issue=report.issues[0];
   return issue?.symptom||T('No further alert within these checks','当前可检查范围内未触发额外异常');
 }
 function counts(){
   return ['fail','warning','missing'].map(severity=>({severity,count:report.issues.filter(q=>q.severity===severity).length}));
 }
 function notice(){
   return delta?T('The selected field shows 6° minus 4°. All diagnoses refer to the 4° baseline only.',
     '当前场图为 6° 减 4°，全部诊断只对应 4° 基准工况。'):'';
 }
 function facts(){
   const rows=[...report.facts];
   if(record.values&&record.values.length){
     const v=CFDReview.summarize(record);
     rows.unshift({label:T('Mean CL / CD','平均 CL / CD'),value:n(v.cl.mean)+' / '+n(v.cd.mean)});
     if(v.residuals.length)rows.unshift({label:T('Over-limit equations','超限方程'),value:v.n===50?v.failed+' / '+v.residuals.length:T('Incomplete','样本不足')});
   }
   if(record.pressure?.spatial?.size)rows.push({label:T('Peak patch / all flagged faces','峰值连通片 / 全部超限面'),value:record.pressure.spatial.size+' / '+record.pressure.above_gate});
   if(Number.isFinite(record.mass))rows.push({label:T('Boundary imbalance','边界不平衡比'),value:n(record.mass)});
   if(report.window)rows.unshift({label:T('Final window','末窗步号'),value:report.window.first+' – '+report.window.last});
   if(record.section)rows.push({label:T('Saved cut','保存截面'),value:record.section.axis.toUpperCase()+' = '+n(record.section.distance)+' m'});
   return rows.length?`<div class="dx-facts">${rows.map(x=>`<div><small>${esc(x.label)}</small><b>${esc(x.value)}</b></div>`).join('')}</div>`:'';
 }
 function evidenceRows(issue){
   return `<div class="dx-proof">${issue.evidence.map(x=>
     `<div class="dx-cell"><span>${esc(x.label)}</span><b>${readable(x.value)}${x.unit?' '+esc(x.unit):''}</b>${x.limit!=null?`<small>${T('Criterion','判据')}　${typeof x.limit==='number'?'≤ ':''}${readable(x.limit)}</small>`:''}${x.at||x.source?`<small>${[x.at,x.source].filter(Boolean).map(esc).join(' · ')}</small>`:''}</div>`).join('')}</div>`;
 }
 function stamped(){
   const infos=[
     [T('Input SHA-256','输入文件摘要'),record.fileDigest],
     [T('Source digest in report','报告所列源摘要'),record.identity||record.replay?.source],
     [T('Saved cut digest','封存截面摘要'),record.planeDigest||record.maps?.cut?.hash],
     [T('Wall data digest','壁面数据摘要'),record.fieldDigest||record.maps?.wall?.hash],
     [T('Record ID','记录编号'),record.run]
   ].filter(r=>r[1]);
   const msg=T('Digests identify the supplied records. They do not authenticate the author or establish physical accuracy.',
     '摘要用于核对输入记录的一致性，不能证明作者身份或物理预测精度。');
   return `<div class="dx-origin"><b>${T('Basis and scope','依据与适用范围')}</b><p>${esc(report.scope)} · ${T('Rules','规则版本')} ${esc(report.version)}</p>
     ${infos.map(([k,v])=>`<p>${k}　<code>${esc(v)}</code></p>`).join('')}
     <p>${infos.length?msg+' ':''}${esc(report.disclaimer)}</p></div>`;
 }
 function spark(q){
   if(!record.values||!['eq','loads'].includes(q.target)||!q.series)return '';
   const col=q.target==='eq'?record.equations.indexOf(q.series)+3:({CL:1,CD:2})[q.series];
   if(!col||col<1||q.target==='eq'&&col<3)return '';
   const end=q.windowEnd==null?record.values.length:record.values.findIndex(r=>r[0]===q.windowEnd)+1;
   if(end<1)return '';
   const x=record.values.slice(Math.max(0,end-(q.windowSize||50)),end),s=x.map(a=>q.target==='eq'?Math.abs(a[col]):a[col]);
   if(!s.length||!s.every(Number.isFinite))return '';
   const scale=q.target==='eq',transform=v=>scale?Math.log10(Math.max(v,1e-16)):v;
   const y=s.map(transform),h=transform(CFDReview.limits.residual);
   let lo=Math.min(...y),hi=Math.max(...y);
   if(scale){lo=Math.min(lo,h);hi=Math.max(hi,h)}
   const peak=x.findIndex(row=>row[0]===q.step);
   const X=i=>28+i*476/Math.max(1,x.length-1);
   const Y=v=>hi===lo?53:91-(v-lo)*72/(hi-lo);
   const points=y.map((v,i)=>X(i)+','+Y(v)).join(' ');
   const marked=peak>=0?`<line x1="${X(peak)}" y1="12" x2="${X(peak)}" y2="96" stroke="#c06329" stroke-dasharray="3 3"/>
      <circle cx="${X(peak)}" cy="${Y(y[peak])}" r="4.5" fill="#bb4e21" stroke="white" stroke-width="1.5"/>`:'';
   const gate=scale?`<path d="M28 ${Y(h)}H504" stroke="#bb4e21" stroke-dasharray="6 3"/>`:'';
   const unit=scale?T('absolute · log scale, floor 10⁻¹⁶ · dashed limit 0.001','绝对值 · 对数轴，显示下限 10⁻¹⁶ · 虚线为 0.001'):T('coefficient · linear scale','系数 · 线性轴');
   const label=esc(q.series);
   const loLabel=scale?10**lo:lo,hiLabel=scale?10**hi:hi;
   return `<figure class="dx-trace"><figcaption><b>${label}</b> · ${unit}</figcaption>
    <svg viewBox="0 0 548 123" class="dx-chart" aria-label="${label}" role="img">
     <g stroke="#c9dce2" stroke-width="1"><path d="M28 19H504 M28 55H504 M28 91H504"/></g>
     ${gate}<polyline points="${points}" stroke="#007c77" stroke-width="2.1" stroke-linejoin="round" fill="none"/>${marked}
     <g fill="#365567" font-size="12"><text x="28" y="115">${x[0][0]}</text><text x="504" y="115" text-anchor="end">${x.at(-1)[0]}</text>
     <text x="28" y="12">${readable(hiLabel)}</text><text x="265" y="108" text-anchor="middle">${readable(loLabel)}</text></g>
    </svg>
    ${peak<0?'':`<div class="dx-neighbors">${x.map((row,i)=>Math.abs(i-peak)>2?'':`<div class="${peak===i?'dx-here':''}"><small>${T('Step ','第 ')}${row[0]}${T('',' 步')}</small><b>${readable(row[col])}</b></div>`).join('')}</div>`}</figure>`;
 }
 function detail(issue,print=false){
   let target='';
   if(issue.target==='peak'&&hasMap('wall'))target=T('Locate Cp peak','定位 Cp 峰值');
   else if(issue.target==='feedback')target=T('Review local sizing','查看局部反算');
   else if(issue.target==='field'&&hasMap(issue.map))target=T('Locate ','定位 ')+fieldName(issue.field);
   else if(['loads','eq'].includes(issue.target)&&record.values)target=issue.windowSize?T('View full history','查看全程曲线'):T('Inspect final window','查看末窗曲线');
   const order=issue.causes.length?`<section class="dx-reasons"><h3>${T('Hypotheses in inspection order','可能原因与排查顺序')}</h3>
       <p class="dx-reasonHint">${T('Inspection order reflects the evidence available. Each hypothesis still needs a test.','按现有证据安排排查优先级，各项假设仍需验证。')}</p><ol>${issue.causes.map(h=>`<li><strong>${esc(h.hypothesis)}</strong><p>${esc(h.reason)}</p></li>`).join('')}</ol></section>`:'';
   return `<div class="dx-head"><div>${badge(issue.severity)} <code>${esc(issue.code)}</code></div>
    ${target&&!print?`<button class="dx-action" id="dxLocate">${esc(target)}</button>`:''}</div>
    <h2>${esc(issue.symptom)}</h2><p class="dx-impact">${esc(issue.impact)}</p>
    ${!print&&issue.actions.length?`<div class="dx-next"><strong>${T('First check','先查这里')}</strong><span>${esc(issue.actions[0])}</span></div>`:''}
    ${evidenceRows(issue)}
    ${print?'':spark(issue)}
    ${order}
    <section class="dx-steps"><h3>${T('Recommended checks','建议操作')}</h3><ol>${issue.actions.map(x=>'<li>'+esc(x)+'</li>').join('')}</ol></section>
    <div class="dx-retest"><strong>${T('How to recheck','复验方法')}</strong><p>${esc(issue.retest)}</p></div>`;
 }
 function hasMap(k){return Boolean(record.cache?.[k]||record.maps?.[k])}
 function partsTable(){
   if(!report.components?.length)return '';
   const rows=report.components.map(r=>{
      if(r.axis==='CM')return `<p>CM　${T('mean','均值')} ${readable(r.mean)} · ${T('range','极差')} ${readable(r.range)} · ${T('signed drift','有符号漂移')} ${readable(r.drift)} · ${T('No moment threshold supplied','未指定力矩阈值')}</p>`;
      return `<div class="dx-proof"><div class="dx-cell"><b>${esc(r.axis)}</b><small>${T('Max sum error','最大加和偏差')}　${readable(r.maxAbsError)}</small></div>
      <div class="dx-cell"><span>${T('Pressure','压力')}</span><b>${readable(r.pressureMean)}</b><small>Δ ${readable(r.pressureDrift)}</small></div>
      <div class="dx-cell"><span>${T('Shear','剪切')}</span><b>${readable(r.frictionMean)}</b><small>Δ ${readable(r.frictionDrift)}</small></div></div>`;
   }).join('');
   return `<article class="dx-parts"><h3>${T('Signed force components','带符号载荷分项')}</h3><p>${T('Window means and changes (last 25 minus first 25). A failed sum blocks attribution.','数值为窗口均值，Δ 为后 25 步减前 25 步。若加和不一致，不能用来归因。')}</p>${rows}</article>`;
 }
 function issuesList(){
   const available=report.issues.map((q,i)=>({i,q})).filter(v=>filter==='all'||v.q.severity===filter);
   if(available.length&&!available.some(x=>x.i===selected))selected=available[0].i;
   const filterLine=[{severity:'all',count:report.issues.length},...counts()].filter(x=>x.count>0)
     .map(x=>`<button data-severity="${x.severity}" aria-pressed="${x.severity===filter}">${sev(x.severity)} ${x.count}</button>`).join('');
   return `<div class="dx-filter">${filterLine}</div><p class="dx-countNote">${T('Findings are grouped by issue. Several can refer to one check.','此处按诊断提示计数，一项检查可对应多条提示。')}</p><div class="dx-index">${available.map(({i,q})=>`<button data-issue="${i}" aria-pressed="${i===selected}">
      <div>${badge(q.severity)}<span>${q.step!=null?T('Step ','步 ')+esc(q.step):q.face!=null?T('Face ','面 ')+esc(q.face):''}</span></div>
      <strong>${esc(q.symptom)}</strong></button>`).join('')}</div>`;
 }
 function locate(){
   const issue=report.issues[selected];if(!issue)return;
   selectEvidence(issue);
 }
 function refresh(scroll=false){
   const q=report.issues[selected],host=$('dxSelected');
   host.innerHTML=q?detail(q):`<h2>${esc(first())}</h2><p>${T('These checks cover only the data supplied. Check the active equations and physical assumptions before relying on this run.',
      '当前检查仅覆盖已提供的数据。仍需确认方程是否齐全、物理假设是否适用。')}</p>`;
   if($('dxLocate'))$('dxLocate').onclick=locate;
   for(const b of $('dxList').querySelectorAll('[data-issue]'))b.setAttribute('aria-pressed',String(+b.dataset.issue===selected));
   if(scroll&&innerWidth<860)host.scrollIntoView({block:'start'});
   if(scroll&&innerWidth>=860&&host.getBoundingClientRect().top<0)host.scrollIntoView({block:'start'});
 }
 function list(){
   const l=$('dxList');l.innerHTML=issuesList();l.hidden=!report.issues.length;
   for(const b of l.querySelectorAll('[data-issue]'))b.onclick=()=>{selected=+b.dataset.issue;refresh(true)};
   for(const b of l.querySelectorAll('[data-severity]'))b.onclick=()=>{filter=b.dataset.severity;list();refresh()};
 }
 function monitorPanel(print=false){
   const m=report.monitorHistory;
   if(!m)return '';
   const status=k=>({
     absent:T('No saved history','历史不存在'),excluded:T('Excluded','已有记录被排除'),
     representation_unverified:T('Unverified representation','表征未核实'),unpaired:T('Not paired','历史未配对'),
     component:T('Component','分部件保留'),paired:T('Paired','已配对'),observed:T('Other report','其他报告'),
     projection:T('Projection only','只保留投影')
   })[k]||'—';
   const blocked=m.inventory.filter(x=>['excluded','representation_unverified','unpaired','absent','projection'].includes(x.status));
   const mesh=m.mesh,fmt=x=>Number.isFinite(x)?(Math.abs(x)<1e-8&&x!==0||Math.abs(x)>=1e5?x.toExponential(8):x.toFixed(9)):'—';
   const lines=rows=>rows.map(t=>`<tr><td><b>#${t.id} ${esc(t.name)}</b><br><small>${T('Report','报告')} #${t.report} · ${esc(t.reportName)}</small></td>
      <td>${t.samples?esc(t.start+'–'+t.end)+'<br><small>'+esc(t.samples+' / '+t.total)+'</small>':'—'}</td>
      <td>${esc(status(t.status))}${t.reason?'<br>'+esc(t.reason):''}${t.recovery?'<div class="mh-fix">'+esc(t.recovery)+'</div>':''}</td></tr>`).join('');
   const table=rows=>`<div class="mh-scroll"><table><thead><tr><th>${T('Monitor / report','监视器与报告')}</th>
     <th>${T('Steps · read / saved','步号 · 已读 / 已存')}</th><th>${T('Handling and recovery','处理依据与恢复方法')}</th></tr></thead><tbody>${lines(rows)}</tbody></table></div>`;
   const coeff={cl:'CL',cd:'CD',cm:'Cm',cdp:'CD,p',cdf:'CD,f'};
   const detail=(title,body,expand=false)=>print?`<h3>${title}</h3>${body}`:`<details${expand?' open':''}><summary>${title}</summary>${body}</details>`;
   const verified=mesh?`<p class="mh-link">${esc(mesh.kind)} <strong>#${mesh.reference} ${esc(mesh.name)}</strong>
      ${mesh.kind==='LatestMeshProxyRepresentation'?' → FvRepresentation <strong>#'+mesh.representation+' '+esc(mesh.target_name)+'</strong>':''}
      · ${mesh.cells.toLocaleString('en-US')} ${T('cells','个单元')}</p>`:'';
   const chain=mesh?`<p>${T('Representation manager','表征管理器')} #${mesh.manager} ${mesh.source?' · '+T('Mesh source','网格来源')+' #'+mesh.source:''}</p>
     ${mesh.sides.map(x=>`<p>${esc(x.name)} #${x.boundary_id} → FvBoundary #${x.fv_boundary_id} · FvRegion #${x.fv_region_id} · ${x.face_count.toLocaleString('en-US')} ${T('faces','个面')}</p>`).join('')}
     <p>${T('Report references','报告参考值')}　S = ${n(m.reference.area_m2)} m²　ρ = ${n(m.reference.density_kg_m3)} kg/m³　V = ${m.reference.velocity_m_s} m/s　P = ${n(m.reference.pressure_Pa)} Pa</p>
     <p>${T('Axis check','方向核对')}　${m.axisCheck==='flow_cross_pitch'?T('flow × pitch axis = lift axis','来流方向 × 俯仰轴 = 升力轴'):T('XY positive normal','XY 平面内正升力方向')}　${m.series.slice(0,3).map(x=>esc(coeff[x.key]+' ['+x.axis.map(n).join(', ')+']')).join('　')}</p>
     <p>${T('The current definitions and saved values were checked. Past definition changes and an independent surface integration require separate evidence.',
     '已核对当前报告定义及存档值。历史期间的定义变更、独立壁面载荷积分仍需另行核实。')}</p>`:'';
   const inspect=m.paired?`<div class="mh-values">${m.series.map(t=>`<div><small>${esc(coeff[t.key])}　#${t.id}</small><strong data-quantity="${t.key}">${fmt(t.last)}</strong></div>`).join('')}</div>
     ${!print&&m.paired>1?`<div class="mh-range"><label for="mhStep">${T('Inspect step','逐步核对')}</label><input id="mhStep" type="range" min="${m.start}" max="${m.end}" value="${m.end}" step="1">
      <input id="mhNumber" aria-label="${T('Iteration','迭代步号')}" type="number" step="1" min="${m.start}" max="${m.end}" value="${m.end}"></div>`:''}`:'';
   return `<article id="dxMonitors" class="mh-panel panel">
     <div class="mh-head"><h2>${T('STAR monitor history','STAR 监视器历史')}</h2>
     <b class="${m.paired?'mh-ok':'mh-hold'}">${esc(status(m.state))}${m.paired?'　'+m.start+'–'+m.end+' · '+m.paired+T(' pairs',' 步'):''}</b></div>
     <p>${m.time==='steady'?'Steady · '+T('Saved step ','保存步 ')+m.step+'　':''}${T('Report monitors','报告监视器')} ${m.count??'—'} · ${T('Coefficient histories read','已读系数历史')} ${m.available??'—'} · ${T('Paired CL / CD steps','升阻力配对步数')} <b>${m.paired}</b></p>
     ${m.reason?`<p class="mh-hold">${esc(m.reason)}</p><p class="mh-fix">${esc(m.recovery)}</p>`:''}
     ${inspect}${verified}
     ${blocked.length?detail(T('Reasons and recovery','排除原因与恢复方法')+' · '+blocked.length,table(blocked),!m.paired):''}
     ${mesh?detail(T('Mesh link, axes and references','网格关联、力轴与参考量'),chain):''}
     ${m.inventory.length?detail(T('Report inventory','全部报告监视器')+' · '+m.inventory.length,table(m.inventory)):''}
     </article>`;
 }
 function bindMonitor(){
   const s=$('mhStep'),input=$('mhNumber'),m=report.monitorHistory;
   if(!s||!input||!record.values)return;
   const update=value=>{
     if(!Number.isInteger(value)||value<m.start||value>m.end)return;
     const i=value-m.start,r=record.values[i];
     if(r?.[0]!==value)return;
     s.value=input.value=value;
     const at={cl:r[1],cd:r[2],cm:record.components?.CM?.[i],cdp:record.components?.CDp?.[i],cdf:record.components?.CDf?.[i]};
     for(const cell of $('dxMonitors').querySelectorAll('[data-quantity]')){
       const v=at[cell.dataset.quantity];
       cell.textContent=Number.isFinite(v)?(Math.abs(v)<1e-8&&v!==0||Math.abs(v)>=1e5?v.toExponential(8):v.toFixed(9)):'—';
     }
   };
   s.oninput=()=>update(s.valueAsNumber);
   input.oninput=()=>update(input.valueAsNumber);
   input.onchange=()=>{if(!input.validity.valid||!input.value)input.value=s.value};
 }
 function render(){
   const host=$('diagnosis');
   host.innerHTML=`<div class="titleRow dx-title"><div><span class="overline">${T('Automatic diagnosis','自动诊断')}</span><h1>${esc(label)}</h1>
    <p>${esc(report.scope)}</p></div><button id="dxBack">${T('Return to case','返回工况')}</button></div>
    ${delta?'<div class="tip">'+notice()+'</div>':''}
    ${monitorPanel()}${facts()}<div class="dx-layout${report.issues.length?'':' dx-clear'}"><section class="panel" id="dxList"></section>
    <article id="dxSelected" class="panel" aria-live="polite"></article></div>
    ${partsTable()}${stamped()}`;
   $('dxBack').onclick=()=>go('overview');bindMonitor();list();refresh();
 }
 function audit(a,language,name,difference){
   if(a!==record){selected=0;filter='all'}
   record=a;label=name;delta=difference;
   report=CFDDiagnostics.diagnose(a,language);
   if(selected>=report.issues.length)selected=0;
   return report;
 }
 function open(code){
   if(code){selected=Math.max(0,report.issues.findIndex(x=>x.code===code));filter='all'}
   go('diagnosis');
 }
 function exportHtml(){
   return `<h2>${T('Automatic diagnosis','自动诊断')}</h2><p>${esc(report.scope)}</p>${monitorPanel(true)}${facts()}
     ${report.issues.length?report.issues.map(q=>'<section class="dx-export">'+detail(q,true)+'</section>').join(''):'<p>'+esc(first())+'</p>'}${partsTable()}${stamped()}`;
 }
 function saveEvidence(){
   const cell=v=>{
     if(v==null)return '""';
     const text=typeof v==='string'&&/^\s*[=+\-@]/.test(v)?"'"+v:String(v);
     return '"'+text.replaceAll('"','""')+'"';
   };
   const rows=[['rule','severity','finding','evidence','value','unit','criterion','position','source','version']];
   for(const t of report.monitorHistory?.inventory||[])
     rows.push(['MONITOR_INVENTORY',t.status,t.name,t.reason||t.reportName,t.samples,'samples',t.recovery,t.samples?t.start+'–'+t.end:'','#'+t.id+' / #'+t.report,report.version]);
   for(const issue of report.issues)for(const e of issue.evidence)rows.push([issue.code,issue.severity,issue.symptom,e.label,e.value,e.unit,e.limit,e.at,e.source,report.version]);
   save('\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n','CFDLens-diagnostic-evidence.csv','text/csv');
 }
 function rejection(e,name,lang){
   const diagnosis=CFDDiagnostics.invalid(e,lang);
   const x=diagnosis.issues[0];
   const host=$('alert');
   host.innerHTML=`<div class="row"><strong>${T('Input rejected','未载入')} · ${esc(name||'')}</strong><button id="dxDismiss">${T('Dismiss','关闭提示')}</button></div>
    <h3>${esc(x.symptom)}</h3>${evidenceRows(x)}<p>${esc(x.actions[0])}</p>
    <p>${T('The previous selection remains visible. No new engineering result was created.','下方仍是此前的选择。本次未生成新的工程结果。')}</p>
    <button id="dxInvalid">${T('Save this error','保存本次错误记录')}</button>`;
   host.hidden=false;
   $('dxDismiss').onclick=()=>{host.hidden=true};
   $('dxInvalid').onclick=()=>save(JSON.stringify(diagnosis,null,2),'CFDLens-input-error.json','application/json');
 }
 return {audit,open,render,first,exportHtml,saveEvidence,rejection,get report(){return report}};
};
