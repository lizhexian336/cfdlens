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
 function render(){
   const host=$('diagnosis');
   host.innerHTML=`<div class="titleRow dx-title"><div><span class="overline">${T('Automatic diagnosis','自动诊断')}</span><h1>${esc(label)}</h1>
    <p>${esc(report.scope)}</p></div><button id="dxBack">${T('Return to case','返回工况')}</button></div>
    ${delta?'<div class="tip">'+notice()+'</div>':''}
    ${facts()}<div class="dx-layout${report.issues.length?'':' dx-clear'}"><section class="panel" id="dxList"></section>
    <article id="dxSelected" class="panel" aria-live="polite"></article></div>
    ${partsTable()}${stamped()}`;
   $('dxBack').onclick=()=>go('overview');list();refresh();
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
   return `<h2>${T('Automatic diagnosis','自动诊断')}</h2><p>${esc(report.scope)}</p>${facts()}
     ${report.issues.length?report.issues.map(q=>'<section class="dx-export">'+detail(q,true)+'</section>').join(''):'<p>'+esc(first())+'</p>'}${partsTable()}${stamped()}`;
 }
 function saveEvidence(){
   const cell=v=>{
     if(v==null)return '""';
     const text=typeof v==='string'&&/^\s*[=+\-@]/.test(v)?"'"+v:String(v);
     return '"'+text.replaceAll('"','""')+'"';
   };
   const rows=[['rule','severity','finding','evidence','value','unit','criterion','position','source','version']];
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
