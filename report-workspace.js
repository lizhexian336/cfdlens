'use strict';
window.CFDAeroReport=function({T,go,esc,save,ductUI,polarUI,rawFor}){
 const files=CFDReportFiles,L=(c,e)=>T(e,c),host=document.getElementById('reporting'),$=k=>document.getElementById('rp'+k);
 const fmt=(x,n=8)=>typeof x==='number'?Number.isFinite(x)?String(+x.toPrecision(n)):'—':x??'—';
 const button=(k,z,e,solid=false)=>`<button id="rp${k}" type="button" class="${solid?'solid':''}">${L(z,e)}</button>`;
 const field=(k,z,e,v,type='text')=>`<label>${L(z,e||z)}<input maxlength="160" type="${type}" id="rp${k}" value="${esc(v||'')}"></label>`;
 const sections={physics:['工况及模型','Conditions'],mesh:['网格与边界层','Mesh'],forces:['气动力和收敛','Forces'],tunnel:['测孔误差','Tunnel data'],duct:['内流道','Duct'],issues:['异常与证据','Findings'],plots:['云图','Figures']};
 const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
 let owner=null,model=null,figures=[],style=null,charts=[];
 function template(){
   return {schema:'CFDLens.ReportTemplate/1',title:$('Title').value,author:$('Author').value,date:$('Date').value,notes:$('Note').value,
     enabled:Object.fromEntries(Object.keys(sections).map(k=>[k,$('Use'+k).checked]))};
 }
 function apply(t){
   if(t?.schema!=='CFDLens.ReportTemplate/1'||!t.enabled||!['author','title','date','notes'].every(k=>typeof t[k]==='string'&&t[k].length<1200))throw Error('模板结构不符 / Invalid template');
   for(const [k,v]of Object.entries({Title:t.title,Author:t.author,Date:t.date,Note:t.notes}))$(k).value=v;
   for(const k of Object.keys(sections))$('Use'+k).checked=t.enabled[k]!==false;
 }
 function plot(doc){
    const h=doc.engineering?.history;
    if(!h?.iteration?.length||h.iteration.length<2)return [];
    const rows=h.iteration;
    const series=[['CL',h.cl,false],['CD',h.cd,false],['Cm',h.cm,false],...(h.equations||[]).slice(0,8).map(t=>[t.name+' / '+t.kind,t.values,true])].filter(t=>t[1]?.length===rows.length);
    if(!series.length)return [];
    const cv=document.createElement('canvas');cv.width=1800;cv.height=182+series.length*112;
    const x=cv.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,cv.width,cv.height);
    x.font='bold 22px Segoe UI, Microsoft YaHei';x.fillStyle='#183748';x.fillText(String(doc.name||doc.family)+'   ·   '+rows.length+' '+L('个记录点','samples'),34,36,1715);
    x.font='18px Segoe UI, Microsoft YaHei';x.fillText(L('各行独立纵轴。残差按 log₁₀ 显示，仅含正值。输入定义各自保留。','Independent axes. Residuals use log10 of positive values. Series retain their normalization.'),34,69);
    for(const [j,[k,v,log]]of series.entries()){
       let low=Infinity,high=-Infinity;
       const z=v.map(y=>{if(!Number.isFinite(y)||log&&y<=0)return null;const s=log?Math.log10(y):y;low=Math.min(low,s);high=Math.max(high,s);return s});
       if(!Number.isFinite(low))continue;
       const y=96+j*112;
       x.font='bold 20px Segoe UI, Microsoft YaHei';x.fillStyle='#153c52';x.fillText(k,34,y+34,246);
       x.font='17px Consolas';x.fillText((log?'log10 ':'')+fmt(high,6),280,y+14,152);x.fillText(fmt(low,6),280,y+83,152);
       x.strokeStyle='#d6e5ec';x.strokeRect(450,y,1290,84);x.beginPath();x.strokeStyle=log?'#166e97':'#087568';x.lineWidth=2;
       let valid=false;
       const span=rows.at(-1)-rows[0];if(span<=0)continue;
       for(let i=0;i<rows.length;i++){
          if(z[i]==null||!Number.isFinite(rows[i])){valid=false;continue}
          const a=450+1290*(rows[i]-rows[0])/span,b=y+82-(high>low?80*(z[i]-low)/(high-low):40);
          if(!valid||i&&rows[i]!==rows[i-1]+1)x.moveTo(a,b);else x.lineTo(a,b);valid=true;
       }
       x.stroke();
    }
    x.font='19px Segoe UI, Microsoft YaHei';x.fillText('i = '+rows[0]+' … '+rows.at(-1)+'    ·    '+L('来源','Source')+' '+(doc.identity||doc.fileDigest||'—'),35,cv.height-26,1730);
    return [{caption:L('原始监视器窗口与方程残差','Force monitor history and equation residuals'),png:cv.toDataURL('image/png'),width:cv.width,height:cv.height}];
 }
 function build(doc){
    const cfg=template(),a=doc.engineering,p=doc.polar,g=doc.post,q=g?.spatial?.quality?.payload,r=g?.references||{};
    const diagnostic=a?CFDEngineering.evaluate(a,{lang:T('en','zh')}):null;
    const duct=ductUI.attachment(doc)||doc.projectDuct,polar=polarUI.summary(doc);
    const out={schema:'CFDLens.EngineeringReport/1',version:'0.4.1 Aero',lang:T('en','zh'),title:cfg.title||L('流场工程复核','Engineering review'),
       byline:[cfg.author,cfg.date,L('本地只读复核','Read-only review')].filter(Boolean).join('   ·   '),
       caseTitle:[doc.name||doc.family,L('保存步','Saved step')+' '+(doc.step??'—')].join('   ·   '),
       source:doc.identity||doc.fileDigest,step:doc.step,run:doc.run,
       disclaimer:L('本报告仅覆盖已保存的输入与所列检查。判据达标不能替代实验验证和工程签审。','This record describes saved inputs and listed checks. No design approval is implied.'),sections:[]};
    const add=(title,rows,note='',after='',pictures)=>out.sections.push({title,note,rows:rows?.map(row=>row.map(x=>fmt(x))),after,pictures});
    const no=L('未从当前存档核实','Unverified');
    if(cfg.notes)add(L('复核说明','Review notes'),null,cfg.notes);
    if(cfg.enabled.physics){
      add(L('工况与几何','Operating state'),[
       [L('参数','Parameter'),L('取值','Value'),L('单位或说明','Basis')],
       [L('求解器','Solver'),doc.originalKind||doc.family,doc.nativeEvidence?.version||a?.source?.version||no],
       [L('构型 / 范围','Configuration'),p?.config,p?.extent||no],
       ['Ma / Re',fmt(r.Ma??doc.mach)+' / '+fmt(r.Re),L('来流 / 参考长度','Freestream / reference length')],
       ['αXZ / β',fmt(r.flow_angle_xz)+' / '+fmt(a?.quantities?.beta?.value),'°'],
       ['ρref / Vref',fmt(r.rho)+' / '+fmt(r.speed),'kg/m³ · m/s'],
       ['S / Lref',fmt(r.area)+' / '+fmt(r.L),'m² · m'],
       ['p∞ / T∞',fmt(r.P)+' / '+fmt(r.T),'Pa abs · K'],
       ['q∞ / pref',fmt(r.q)+' / '+fmt(r.Pref),'Pa'],
       ['γ / cp',fmt(r.gamma)+' / '+fmt(r.cp_gas),'1 · J/(kg·K)'],
       [L('力矩原点','Moment origin'),p?.pivot?.join(', '),'XYZ / m'],
       [L('湍流模型','Turbulence'),p?.turbulence?.join(' / ')||no,a?.model?.regime||no],
       [L('离散格式','Discretization'),doc.nativeEvidence?.discretization||no,L('仅记录可核实设置','Verified settings only')]
      ],p?.angleConflict?L('攻角定义与方向冲突。该记录不用于自动预测。','Angle conflict. Predictions withheld.'):'');
      if(a?.boundaries?.length)add(L('边界与区域','Boundary evidence'),[[L('边界','Name'),'ID',L('类型','Type')],
        ...a.boundaries.slice(0,70).map(x=>[x.name||x.sourceKey,x.id,x.kind||x.type||no])]);
    }
    if(cfg.enabled.mesh){
       const values=doc.mesh?.values||{};
       const rows=[[L('项目','Measure'),L('值','Value'),L('属性','Provenance')],
          [L('体单元','Volume cells'),doc.cells,L('原生存储','Native')],[L('壁面原多边形','Surface polygons'),g?.wall?.p?.length,L('非显示三角片','Original faces')],
          [L('带棱柱标识单元','Marked prism cells'),q?.prismCells,L('存储标志','Storage marks')],
          [L('可唯一追踪层柱','Complete columns'),q?.layerStatus?.[0],L('拓扑复核','Topology')],
          [L('对面不唯一','Ambiguous column'),q?.layerStatus?.[2],L('保留缺口','Withheld')],
          ...Object.keys(values).filter(k=>['base','N','H','mode','r','h1','control'].includes(k)).map(k=>[k,values[k].value,values[k].unit+' · '+values[k].field])];
       add(L('网格设置和实际层柱','Mesh settings and traced columns'),rows);
       if(q)add(L('网格几何质量','Geometric quality'),[[L('指标','Metric'),'Min','Max',L('阈值','Limit'),L('数量','Flags')],...q.keys.map(k=>{
           const x=q.stats[k];return [CFDPostData.meta[k]?.[T(1,0)]||k,x.min,x.max,x.threshold==null?null:x.operator+' '+x.threshold,x.threshold==null?null:x.flagged]
       })],L('按原始拓扑重算。经验检查线可以修改。','Recomputed metrics. Review limits are configurable.'));
       if(diagnostic?.checks){
          const z=diagnostic.checks.find(t=>t.id==='MESH.YPLUS')?.observation?.values;
          if(z?.zones?.length)add(L('近壁分区','Wall zones'),[['Patch','N','Min Y⁺','Max Y⁺','Above'],...z.zones.map(v=>[v.name,v.count,v.min,v.max,v.above])]);
       }
    }
    if(cfg.enabled.forces){
      if(p?.eligible)add(L('气动力末步与窗口','Terminal forces'),[['CL','CD','Cm','CDp','CDf','L/D'],[p.cl,p.cd,p.cm,p.cdp,p.cdf,p.ld]],
       L('载荷窗口','Loads')+' '+p.loads+' · '+L('方程残差','Residuals')+' '+p.residuals+' · '+p.samples+' '+L('个样本','samples'));
      if(p?.partition?.parts?.length)add(L('原面分部件积分','Signed components'),[['Patch','CL','CD','CDp','CDf','Cm'],...p.partition.parts.map(t=>[t.name,t.cl,t.cd,t.cdp,t.cdf,t.cm])]);
      if(polar?.comparison)add(L('工况对比','Operating point comparison'),[['A','B','ΔCL','ΔCD / counts'],[polar.sourceA?.slice(0,10),polar.sourceB?.slice(0,10),polar.comparison.liftGap,polar.comparison.count]],polar.comparison.status);
      if(charts.length)add(L('收敛历史','Convergence history'),null,'','',charts);
      if(!p?.eligible&&!charts.length)add(L('气动力','Loads'),null,p?.reason||no);
    }
    if(cfg.enabled.tunnel){
      const u=doc.pressureSummary;
      if(u?.stats?.n)add(L('翼面测孔差值','Pressure taps'),[['Y / m','n','MAE','RMSE','Bias','max |Δ|'],...u.regions.map(r=>[r.y,r.metrics.n,r.metrics.mae,r.metrics.rmse,r.metrics.bias,r.metrics.max])],
        (u.experiment?.heading||L('用户导入表','Imported table'))+' · '+u.stats.n+' / '+u.stats.total+' · RMSE '+fmt(u.stats.rmse)+' · Bias '+fmt(u.stats.bias),
        L('按同一测站、同侧翼面和当地 x/c 配对。未核实等工况。其他分区未计入 ','Matched by station, side and local x/c. Conditions not proven identical. Additional excluded points ')+(u.experiment?.excludedCount||0));
      else add(L('实验复核','Experiment'),null,L('未取得配对测点。先在云图中导入风洞表，再做批量对照。','Run the comparison in the section workspace first.'));
    }
    if(cfg.enabled.duct){
      if(duct&&duct.source===doc.identity&&duct.step===doc.step){
        add(L('内流道站位','Duct stations'),[[L('参数','Parameter'),L('单位','Unit'),duct.stationA.label,duct.stationB.label],...duct.rows],
          'nA ['+duct.stationA.normal.join(', ')+']   nB ['+duct.stationB.normal.join(', ')+'] · '+duct.stationA.scope+' → '+duct.stationB.scope,
          L('净流量为正向减反向绝对量，总压和总温用正向质量流量加权。','Net = forward − reverse magnitude. Total states use forward mass weighting.'));
        add(L('内流性能与限制','Duct performance and limits'),[[L('项目','Measure'),L('单位','Unit'),L('值','Value')],...duct.diff],
         'Tref / Pref = '+fmt(duct.condition.reference_K)+' K / '+fmt(duct.condition.reference_Pa)+' Pa',duct.pair.cause.join(' '));
      }else add(L('内流分析','Duct review'),null,L('未取得本记录的两站积分。请先打开“发动机”选择通道和站位。','Open Propulsion to choose verified stations.'));
    }
    if(cfg.enabled.issues&&diagnostic){
       add(L('工程诊断','Engineering checks'),[['ID',L('状态','State'),L('可复核发现','Finding'),L('复查建议','Review')],...diagnostic.issues.map(z=>[z.id,z.status,
         CFDEngineeringRules.byId[z.id]?.[T('en','zh')]||z.id,z.recommendation?.text||z.reason])],
         L('已判定 ','Decided ')+diagnostic.summary.evaluated+' · '+L('缺证或未决 ','Withheld ')+diagnostic.summary.missing+' · '+diagnostic.ruleVersion);
       const spots=(diagnostic.locations||[]).filter((z,i,a)=>a.findIndex(t=>t.kind===z.kind)===i);
       if(spots.length)add(L('异常候选位置','Review locations'),[[L('场量','Quantity'),L('原编号与类型','Key'),L('坐标 XYZ / m','XYZ / m'),L('数值','Value')],
         ...spots.map(z=>[z.kind,z.id+' · '+z.idType,z.position?.map(x=>fmt(x,5)).join(', '),fmt(z.value)+' '+z.unit])],L('每类列一个复查点。排名和负摩擦不自动确认故障原因。','One location per type. No automatic causal claims.'));
    }
    if(cfg.enabled.plots&&figures.length)add(L('流场与网格图','Flow and mesh figures'),null,'','',figures.map((q,i)=>({
       caption:L('图 ','Figure ')+((cfg.enabled.forces?charts.length:0)+i+1)+'　'+q.caption,png:q.png,width:q.width,height:q.height})));
    if(charts.length&&cfg.enabled.forces)charts[0].caption=L('图 1　监视器历史与方程残差','Figure 1 · Monitor history and residuals');
    add(L('来源与复现','Provenance'),null,'SHA-256 '+(out.source||no)+' · '+(doc.run||'—'),
      L('原始场、派生量、图形插值分开处理。图形采样不改变原面统计，原始档案未由该复核过程改写。','Display interpolation does not alter native statistics. The archive is read-only.'));
    return out;
 }

 function info(value){
   $('Notice').hidden=!value;$('Notice').textContent=value||'';
 }
 function form(doc){
   const cfg=doc.reportStyle||style||{title:L('气动与流场复核报告','Aerodynamic review'),author:'',date:today(),notes:'',enabled:{}};
   figures=doc.figures||[];charts=plot(doc);
   host.innerHTML=`<header class="ar-head"><div><small>CFDLens / REPORT</small><h1>${L('工程报告','Engineering report')}</h1><p>${esc(doc.name||doc.family)} · ${esc(doc.identity?.slice(0,12)||'—')}</p></div>
     <div class="ar-buttons">${button('Post','添加场图','Capture fields')+button('OpenProject','打开工程','Open project')+button('Project','保存整个工程','Save project',true)}</div></header>
     <div class="ev-panel"><div class="du-row">${field('Title',L('标题','Title'),'',cfg.title)+field('Author',L('作者','Author'),'',cfg.author)+field('Date',L('日期','Date'),'',cfg.date,'date')}</div>
     <label class="rp-remark">${L('工程备注','Notes')}<textarea id="rpNote" maxlength="1100" rows="2">${esc(cfg.notes)}</textarea></label>
     <div class="rp-checks">${Object.entries(sections).map(([k,v])=>`<label><input type="checkbox" id="rpUse${k}" ${cfg.enabled[k]!==false?'checked':''}>${L(...v)}</label>`).join('')}</div>
     <div class="ar-buttons">${button('Refresh','预览','Preview',true)+button('SaveTemplate','保存模板','Save template')+button('LoadTemplate','载入模板','Load template')}
       <input type="file" id="rpTemplate" hidden accept=".json"><input type="file" id="rpFile" hidden accept=".cfdproject">
       ${button('Word','Word · DOCX','Word · DOCX')+button('PDF','导出 PDF','PDF')+button('HTML','离线 HTML','HTML')+button('CSV','工程表 CSV','CSV')+button('JSON','报告 JSON','JSON')}</div>
     <p>${L('保存工程将封装当前复核记录、相机、场景和插图。包含本地数据，请勿直接公开。新切面仍需桌面版原档。','Projects include local records, scenes and pictures. Keep them private. New extractions still require the source archive in Desktop.')}</p>
     <div id="rpNotice" class="ar-hint" hidden></div><div id="rpImages"></div></div>
     <div id="rpPreview" class="ev-panel"></div>`;
   $('Project').disabled=!rawFor(doc);
   const bind=(id,fn,event='onclick')=>$(id)[event]=async()=>{try{info('');await fn()}catch(e){info(e.message||'Read failure')}};
   const imgs=()=>{
      $('Images').innerHTML=figures.map((pic,i)=>`<div class="rp-shot"><img alt="${i+1}" src="${esc(pic.png)}"><label>${L('图注','Caption')} ${i+1}<input data-caption="${i}" maxlength="300" value="${esc(pic.caption)}"></label>
       <button data-remove-pic="${i}">${L('移除','Remove')}</button></div>`).join('');
      for(const t of host.querySelectorAll('[data-caption]'))t.oninput=()=>{figures[+t.dataset.caption].caption=t.value};
      for(const t of host.querySelectorAll('[data-remove-pic]'))t.onclick=()=>{figures.splice(+t.dataset.removePic,1);imgs();render()};
   };
   function render(){
      model=build(doc);doc.reportStyle=template();
      $('Preview').innerHTML=files.content(model);return model;
   }
   bind('Refresh',render);bind('Post',()=>go('post'));
   bind('SaveTemplate',()=>{style=template();save(JSON.stringify(style,null,2),'CFDLens-template.json','application/json')});
   bind('LoadTemplate',()=>$('Template').click());
   bind('Template',async()=>{
      const f=$('Template').files[0];$('Template').value='';if(!f)return;
      if(f.size>16384)throw Error('模板超过 16 KiB');const t=JSON.parse(await f.text());apply(t);style=template();render();
   },'onchange');
   bind('Word',()=>{save(files.docx(render()),'CFDLens-report.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document')});
   bind('PDF',()=>{
       render();
       if(window.chrome?.webview&&document.getElementById('dpdf'))document.getElementById('dpdf').click();
       else window.print();
   });
   bind('HTML',()=>save(files.html(render()),'CFDLens-report.html','text/html'));
   bind('JSON',()=>save(JSON.stringify(render(),null,2),'CFDLens-report.json','application/json'));
   bind('CSV',()=>{
      const m=render(),rows=[['CFDLens',m.version],['source',m.source],['step',m.step],['title',m.title],['by',m.byline]];
      for(const s of m.sections)rows.push([], [s.title],...[s.note,s.after].filter(Boolean).map(z=>[z]),...(s.rows||[]));
      save(CFDEngineeringReport.csv(rows),'CFDLens-report.csv','text/csv');
   });
   bind('Project',async()=>{
      const raw=rawFor(doc);if(!raw)throw Error('完整工程需本地带有身份的记录。');
      const saved={schema:'CFDLens.SavedState/1',source:doc.identity,run:doc.run,step:doc.step,
          template:template(),figures,scene:doc.savedScene||null,duct:ductUI.attachment(doc)||null,
          wind:doc.tunnelSession||null,pressure:doc.pressureSummary||null,polar:polarUI.summary(doc)?.points||[]};
      const blob=await files.archive(raw,saved);
      save(blob,'CFDLens-project.cfdproject','application/octet-stream');
      info(L('已生成完整离线工程。','Project created.')+' '+(blob.size/1048576).toFixed(1)+' MiB');
   });
   bind('OpenProject',()=>$('File').click());
   bind('File',async()=>{const f=$('File').files[0];$('File').value='';if(f)await reopen(f)},'onchange');
   imgs();render();
 }
 let reopen=async()=>{};
 function attach(loader){reopen=loader}
 function open(doc){owner=doc;form(doc)}
 function snapshot(){return files.content(build(owner))}
 function preserve(){if(owner&&$('Title'))owner.reportStyle=template();host.replaceChildren();model=null;owner=null;charts=[];figures=[]}
 return {open,snapshot,attach,preserve};
};
