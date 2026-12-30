/* One evidence representation for the desktop, browser and command line. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const rules=node?require('./engineering-rules.js'):root.CFDEngineeringRules;
 const escape=v=>String(v??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
 const show=v=>typeof v==='number'?Number.isFinite(v)?String(Number(v.toPrecision(9))):'—':v==null?'—':String(v);
 const cell=v=>{
   if(typeof v==='number'&&Number.isFinite(v))return String(v);
   const s=String(v??'');
   return '"'+(/^[\s\u0000-\u001f]*[=+\-@]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
 };
 const csv=rows=>'\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
 function pack(input,r,extra={}){
   return {schema:'CFDLens.EngineeringEvidence/1',software:r.software,ruleVersion:r.ruleVersion,source:input.source,
    provenance:{inputSHA256:extra.digest||null,sourceSHA256:input.source?.sha256||null,record:extra.record||null,
     evidenceClass:extra.type||null,libraryCase:extra.case_id||null,scope:'Local engineering review. No solver execution.'},
    analysis:r,engineering:input,comparison:extra.comparison||null,context:extra.context||null};
 }
 function findingsCSV(report){
   const r=report.analysis;
   return csv([['rule','version','status','severity','title','kind','observation','basis','criterion','missing','limits',
      'hypotheses','confirmed_cause','recommendation','source_sha256','input_sha256'],
     ...r.checks.map(v=>{
       const rule=rules.byId[v.id];
       return [v.id,v.version,v.status,v.severity,rule.zh,v.kind,JSON.stringify(v.observation.values),rule.basis,rule.criterion,
         v.missing.join(' | '),v.reason||rule.scope,v.alert?[...rule.causes,...rule.alternatives].join(' | '):'',
         '',rule.recommendation,report.provenance.sourceSHA256,report.provenance.inputSHA256];
     })]);
 }
 function forceCSV(r){
    return csv([['index_kind','index','CD','CDp','CDf','closure_error','allowed_error','classification'],
      ...(r.drag?.rows||[]).map(z=>[r.drag.window.index,z.t,z.cd,z.cdp,z.cdf,z.residual,z.limit,r.drag.classification])]);
 }
 const colors=['#006e66','#24569a','#b64c18'];
 function plot(r){
   const rows=r.drag?.rows;
   if(!rows?.length)return '';
   const keys=['cd','cdp','cdf'],t0=rows[0].t,duration=rows.at(-1).t-t0||1;
   let out='<svg role="img" aria-label="CD CDp CDf" viewBox="0 0 820 276">';
   for(let j=0;j<3;j++){
     const k=keys[j],v=rows.map(x=>x[k]);
     let min=Infinity,max=-Infinity;
     for(const value of v){min=Math.min(min,value);max=Math.max(max,value)}
     const y=j*80+12;
     const coord=i=>[(129+(rows[i].t-t0)/duration*674).toFixed(2),(y+57-(max===min?26:(v[i]-min)/(max-min)*53)).toFixed(2)].join(',');
     const stride=Math.ceil(rows.length/1150);
     const indices=[];
     for(let i=0;i<rows.length;i+=stride){
       let a=i,b=i;const stop=Math.min(rows.length,i+stride);
       for(let m=i+1;m<stop;m++){if(v[m]<v[a])a=m;if(v[m]>v[b])b=m}
       indices.push(...[...new Set([i,a,b,stop-1])].sort((a,b)=>a-b));
     }
     out+=`<path d="M127 ${y+4}H806 M127 ${y+57}H806" stroke="#d6e1e5" fill="none"/>
       <text x="2" y="${y+13}" fill="#384b60" font-size="12">${show(max)}</text>
       <text x="2" y="${y+37}" fill="${colors[j]}" font-size="14" font-weight="700">${['CD','CDp','CDf'][j]}</text>
       <text x="2" y="${y+59}" fill="#384b60" font-size="12">${show(min)}</text>
       <polyline fill="none" stroke="${colors[j]}" stroke-width="1.8" points="${indices.map(coord).join(' ')}"/>`;
   }
   out+=`<g font-size="13" fill="#456"><text x="126" y="262">${show(t0)}</text><text x="804" text-anchor="end" y="262">${show(rows.at(-1).t)}</text></g></svg>`;
   return out;
 }
 const classNames={INSUFFICIENT_EVIDENCE:'证据不足',QUIET:'低波动',PRESSURE_DOMINANT:'压差阻力波动主导',
    FRICTION_DOMINANT:'摩擦阻力波动主导',CANCELLATION:'压差与摩擦分量抵消',JOINT:'两个分量共同波动',INCONSISTENT_DEFINITION:'分量定义或加和不一致'};
 const statusNames={PASS:'本项通过',WARNING:'复核',FAIL:'未通过',MISSING_EVIDENCE:'缺少证据',NOT_APPLICABLE:'不适用',INCONCLUSIVE:'暂不能确定'};
 function table(headers,rows){
   return '<div class="er-scroll"><table><thead><tr>'+headers.map(x=>'<th>'+escape(x)+'</th>').join('')+'</tr></thead><tbody>'+
     rows.map(row=>'<tr>'+row.map(x=>'<td>'+escape(show(x))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 }
 function force(r,zh=true){
   const d=r.drag,w=d.window,s=d.statistics,L=(cn,en)=>zh?cn:en;
   const stats=Object.entries(s).map(([k,x])=>[k.toUpperCase(),x.mean,x.min,x.max,x.range,x.sigma,x.drift,x.slope]);
   return `<h3>${escape(zh?classNames[d.classification]:d.classification)}</h3>
     <p>${w?escape(w.index)+' '+w.start+'–'+w.end+' · '+w.count+' '+L('个样本','samples')+' · '+L(w.index==='time'?'物理时间梯形加权':'按记录等权',' '+w.aggregation):''}</p>
     ${d.missing.length?'<p>'+L('需补充 ','Missing ')+escape(d.missing.join(' / '))+'</p>':''}
     ${stats.length?table(zh?['系数','均值','最小','最大','极差','总体标准差','后半均值 − 前半均值','拟合斜率']:['Term','Mean','Min','Max','Range','Population σ','Late − early','Slope'],stats):''}
     ${plot(r)}
     <p>${L('最大绝对闭合差','Peak absolute closure error')}　${show(d.worst?Math.abs(d.worst.residual):null)}
     · ${L('超限步数','Exceeded')}　${show(d.violations)} · ${L('抵消比例','Cancellation ratio')}　${show(d.cancelFraction)}
     · Corr(CDp, CD) ${show(d.sync?.p?.correlation)} · Corr(CDf, CD) ${show(d.sync?.f?.correlation)}</p>
     <p>${L('单轴独立量程。波动归类只说明数值贡献，不能证明某个物理机制或局部区域是原因。','Each strip uses its own scale. Covariation does not establish a cause or identify the source region.')}</p>`;
 }
 function diagnosis(check,zh=true){
   const v=rules.byId[check.id],L=(cn,en)=>zh?cn:en;
   const roles={CONV:['A stable short interval may not represent all active equations.','Initialization, restart or scale mismatch','Review raw equation values, the stopping conditions and another independent interval.'],
      FORCE:['Contributions cannot be attributed without common definitions.','Different selection, axis or reference denominator','Check the force option, affected parts and denominator at the same step.'],
      MESH:['Near-wall resolution and spatial uncertainty can influence the result.','Local controls, truncation or changed mesh family','Verify the achieved spacing, wall treatment and systematically refined grids.'],
      SHOCK:['Pressure changes do not by themselves confirm a shock.','Compression, numerical noise or insufficient sampling','Review the same station with off-wall velocity, density and pressure.'],
      THERMAL:['The inferred loss or thermal state may be inconsistent.','A different reference, boundary sign, source or storage term','Check the units, energy and mass balances and the pressure reference.'],
      DATA:['A numerical comparison may combine unrelated records.','An old export, incompatible index or restart boundary','Confirm the source digest, units, row key, sampling clock and saved step.'],
      BENCH:['Coverage or extrapolation is limited.','Different operating points or insufficient grid evidence','Recheck case identity, experimental support, uncertainty and the mesh family.']};
   const english=roles[v.category];
   return `<article><h3>${escape(zh?v.zh:v.en)} · ${escape(check.status)}</h3><div class="er-id">${v.id} · ${v.version} · ${escape(v.basis)}</div>
     <p><b>OBSERVATION</b>　${L('原始观测及统计','Measurements and statistics')}</p>
     <pre>${escape(JSON.stringify(check.observation.values,null,2))}</pre>
     <p><b>FINDING</b>　${escape(zh?statusNames[check.status]:check.status)} · ${escape(L(v.criterion,v.en+' · '+v.required.join(', ')))}</p>
     <p>${L('潜在影响','Impact')}　${escape(L(v.impact,english[0]))}</p>
     ${check.alert?'<p><b>HYPOTHESIS</b>　'+escape(L(v.causes.concat(v.alternatives).join(' / '),english[1]))+'</p>':''}
     <p><b>CONFIRMED_CAUSE</b>　${L('当前自动检查未确认根因','No cause certified by this check')}</p>
     <p><b>RECOMMENDATION</b>　${escape(L(v.recommendation,english[2]))}</p>
     <p>${L('缺项与限制','Limits')}　${escape([L(v.scope,v.scopeEn),...check.missing,check.reason].filter(Boolean).join(' · '))}</p></article>`;
 }
 function html(doc,zh=true){
   const a=doc.analysis,d=doc.engineering,L=(cn,en)=>zh?cn:en;
   const facts=[['Version',doc.software],['Rules',doc.ruleVersion],['Source',doc.source.id],['Solver',doc.source.solver],
      ['SHA-256',doc.provenance.sourceSHA256],['Input SHA-256',doc.provenance.inputSHA256],['Library',doc.provenance.libraryCase],['Group',doc.provenance.evidenceClass]];
   const s=a.summary;
   const body=`<header>CFDLens · ${L('工程审查记录','Engineering evidence')} · ${doc.software}</header>
    <h1>${escape(doc.source.id)}</h1>
    <p>${L('可判定','Evaluated')} ${s.evaluated}　${L('失败','Failed')} ${s.fail}　${L('复核','Review')} ${s.warn}　${L('缺证或不确定','Insufficient')} ${s.missing}　${L('不适用','N/A')} ${s.notApplicable}</p>
    <p class="note">${L('本记录区分观测、判定与假设。阈值检查不能代替实验验证，原始工程未被更改。','Checks and hypotheses are separate. No design approval or physical validation is implied. The source is unchanged.')}</p>
    ${table(['Field','Value'],facts)}
    <h2>${L('输入和换算','Inputs and units')}</h2>
    ${table(['Quantity','Raw','Unit','SI','SI unit','From','Issue'],Object.entries(d.quantities).map(([k,v])=>[k,v.value,v.unit,v.si,v.si_unit,v.from,v.problem]))}
    <h2>${L('阻力分解','Drag components')}</h2>${force(a,zh)}
    <h2>${L('诊断与复查','Findings')}</h2>
    ${a.checks.filter(v=>v.alert).map(v=>diagnosis(v,zh)).join('')}
    <h2>${L('检查清单','Coverage')}</h2>
    ${table(['Rule','Status',L('描述','Description'),L('待补证据','Evidence gaps')],a.checks.map(x=>[x.id,x.status,zh?rules.byId[x.id].zh:rules.byId[x.id].en,x.missing.concat(x.reason||[]).join(' · ')]))}
    <h2>${L('参考对照与位置证据','Reference and location evidence')}</h2>
    <pre>${escape(JSON.stringify({comparison:doc.comparison,grid:a.bench.grid,deltas:a.bench.deltas,taps:a.bench.taps?{...a.bench.taps,points:undefined}:null,
       tracking:a.tracking,sections:a.signals,locations:a.locations,forceRegions:a.forceRegions,trace:a.trace,context:doc.context},null,2))}</pre>`;
   return `<!DOCTYPE html><html lang="${zh?'zh-CN':'en'}"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'">
    <title>CFDLens · ${escape(doc.source.id)}</title><style>body{font:15px/1.65 system-ui,'Microsoft YaHei';color:#18384a;margin:auto;max-width:1140px;padding:24px;overflow-wrap:anywhere}header{font-weight:700;color:#057769}h2{border-bottom:1px solid #cedde4;margin-top:32px}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:left;border-bottom:1px solid #dce5e9;padding:7px;vertical-align:top}th{background:#e9f4f4}.er-scroll{overflow:auto}.note,article{padding:14px;background:#f0f6f8;border-left:3px solid #138479;margin:12px 0}.er-id{font:13px monospace}pre{white-space:pre-wrap;font:13px/1.55 Consolas,monospace;color:#355268}svg{max-width:840px;width:100%}@media print{.er-scroll{overflow:visible}tr{break-inside:avoid}h2,h3{break-after:avoid}}</style><body>${body}</body></html>`;
 }
 const api={pack,force,plot,diagnosis,html,csv,forceCSV,findingsCSV,table,classNames,statusNames,show,escape};
 if(node)module.exports=api;else root.CFDEngineeringReport=api;
})(globalThis);
