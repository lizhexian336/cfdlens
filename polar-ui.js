/* The session holds compact, labelled response points instead of whole meshes. */
'use strict';
window.CFDPolarUI=function({T,esc,go,save}){
 const P=CFDPolar,R=CFDEngineeringReport,host=document.getElementById('aeropolar'),L=(z,e)=>T(e,z);
 const $=k=>document.getElementById('po'+k);
 const f=(x,k=7)=>Number.isFinite(x)?String(Number(x.toPrecision(k))):'—';
 const ok=(yes,n)=>{if(!yes)throw Error(n)};
 const samples=new Map(),experiments=new Map();
 const fmt=t=>t.config+' · '+(t.type==='tunnel'?'Lot '+t.lot+' #'+t.point:t.name)+' · '+f(t.angle,6)+'°';
 const button=(key,c,e,solid=false)=>`<button id="po${key}" type="button" class="${solid?'solid':''}">${L(c,e)}</button>`;
 const note=msg=>{$('Message').textContent=msg;$('Message').hidden=!msg};
 const opts=(a,sel)=>a.map(([k,t])=>`<option value="${esc(k)}"${sel===k?' selected':''}>${esc(t)}</option>`).join('');
 const fields=[['angle','cl','CL − α'],['angle','cd','CD − α'],['angle','cm','Cm − α'],['cd','cl','CL − CD'],['angle','ld','L/D − α'],['cl2','cd','CD − CL²']];
 const vars={cl:'CL',cd:'CD',cm:'Cm',angle:'α / °',ld:'L/D',cl2:'CL²'};
 let snapshot=null,current=null,serial=0,reviewed=null;
 function add(q,external=false){
    if(!q?.source||!/^[0-9a-f]{64}$/.test(q.source)||!Number.isSafeInteger(q.step)||q.step<0)return false;
    if(q.eligible&&![q.cl,q.cd].every(Number.isFinite))return false;
    if(!['WB','WBNP','other'].includes(q.config)||q.type!=='CFD'||typeof q.name!=='string')return false;
    if(!samples.has(q.source)&&samples.size>=100)throw Error('最多暂存 100 个工况，请清理本页列表。');
    if(!external||!samples.has(q.source))samples.set(q.source,{...q,external});
    return true;
 }
 function track(d){
   if(d?.polar) add(d.polar);
 }
 function accept(set){
   ok(set?.schema==='CFDLens.PolarSet/1'&&Array.isArray(set.points)&&set.points.length<=100&&Array.isArray(set.tunnel)&&set.tunnel.length<=4096,'无效工况表');
   for(const item of set.points)ok(add(item,true),'工况摘要不完整。');
   for(const item of set.tunnel){
      ok(item?.type==='tunnel'&&['WB','WBNP'].includes(item.config)&&[item.lot,item.point,item.cd,item.cl,item.angle,item.mach,item.re].every(Number.isFinite),'无效风洞行');
      experiments.set(item.source+'|'+item.lot+'|'+item.point,item);
   }
 }
 const distinct=rows=>{
   const seen=new Set();
   return rows.filter(t=>{
      const id=[t.config,t.layout||t.mesh,t.step,t.angle,t.cl,t.cd,t.cm,t.mach,t.re].join('/');
      if(seen.has(id))return false;seen.add(id);return true;
   });
 };
 function graph(points,a,b,title){
   const list=points.filter(t=>Number.isFinite(t[a])&&Number.isFinite(t[b]));
   if(!list.length)return '<div class="po-chart"><h3>'+esc(title)+'</h3>'+L('没有可用量','No data')+'</div>';
   const limits=k=>{const u=list.map(t=>t[k]),lo=Math.min(...u),hi=Math.max(...u),s=(hi-lo||Math.max(.1,Math.abs(lo)))*.08;return [lo-s,hi+s]};
   const [x0,x1]=limits(a),[y0,y1]=limits(b);
   const X=x=>76+446*(x-x0)/(x1-x0),Y=y=>214-184*(y-y0)/(y1-y0);
   let svg=`<div class="po-chart"><h3>${title}</h3><svg role="img" aria-label="${title}" viewBox="0 0 552 266"><g font-size="11" fill="#4a6076">`;
   for(let j=0;j<=4;j++){
     const x=x0+(x1-x0)*j/4,y=y0+(y1-y0)*j/4;
     svg+=`<path d="M76 ${Y(y)}H522 M${X(x)} 30V214" fill="none" stroke="#d9e3e9"/>
      <text x="66" y="${Y(y)+4}" text-anchor="end">${f(y,4)}</text><text x="${X(x)}" y="233" text-anchor="middle">${f(x,4)}</text>`;
   }
   svg+=`<text x="16" y="18">${vars[b]}</text><text x="520" y="254" text-anchor="end">${vars[a]}</text></g>`;
   const lines=new Map();
   for(const t of list){
      const key=[t.type,t.config,t.lot||t.layout||t.mesh,t.mach,t.type==='tunnel'?'lot':t.re].join('/');
      if(!lines.has(key))lines.set(key,[]);lines.get(key).push(t);
   }
   for(const group of lines.values()){
      const p=group.sort((u,v)=>u.angle-v.angle),t=p[0],color=t.config==='WBNP'?'#b25317':t.config==='WB'?'#006c70':'#715c95';
      if(t.type==='tunnel')svg+=`<polyline points="${p.map(q=>X(q[a])+','+Y(q[b])).join(' ')}" fill="none" stroke="${color}" stroke-opacity=".62" stroke-width="1.5" stroke-dasharray="5 3"/>`;
      for(const q of p){
         const r=q.type==='CFD'?5:2.8;
         svg+=`<circle cx="${X(q[a])}" cy="${Y(q[b])}" r="${r}" fill="${q.type==='CFD'?color:'#fff'}" stroke="${color}" stroke-width="1.4">
          <title>${esc(fmt(q))} · ${vars[a]} ${f(q[a])} / ${vars[b]} ${f(q[b])}</title></circle>`;
      }
   }
   return svg+'</svg></div>';
 }
 function render(){
   const all=Array.from(samples.values()),wind=Array.from(experiments.values());
   const rows=all.filter(q=>q.eligible&&Number.isFinite(q.angle));
   const points=distinct(rows);
   const valid=points.filter(x=>x.samples>=150);
   const head=all.find(t=>t.source===current?.identity)||all.at(-1);
   const p=head?.partition;
   const ref=points.find(t=>t.config==='WB'&&t.samples>=150&&Math.abs(t.cl-.5)<.001)||points[0];
   const comp=points.find(t=>t.config==='WBNP'&&t.samples>=150&&Math.abs(t.cl-.5)<.001)||points.at(-1);
   const seriesOpts=rows.map(t=>[t.source,fmt(t)]);
   const windOpts=wind.filter(t=>Math.abs(t.cl-.5)<.00001).map(t=>[t.source+'|'+t.lot+'|'+t.point,fmt(t)]);
   const unitName=t=>t?.names?.some(v=>/短舱/.test(v))?L('含短舱内壁','Incl. internal walls'):t?.config||'—';
   host.innerHTML=`<header class="ar-head"><div><small>CFDLens / AERODYNAMICS</small><h1>${L('气动性能与构型对比','Aerodynamics and configurations')}</h1>
      <p>${L('只暂存已打开工况的标量摘要。未对齐的工况分开解释。','This session retains scalar summaries. Unmatched conditions remain separate.')}</p></div>
      <div class="ar-buttons">${button('Add','添加工况与风洞力表','Add records / balance',true)+button('Clear','清除本页暂存','Clear session')+button('CSV','导出 CSV','CSV')+button('JSON','工况 JSON','Export set')}
      <input id="poFile" type="file" multiple hidden></div></header>
      <div id="poMessage" class="ar-hint" hidden></div>
      <section class="ev-panel"><div class="du-row"><h2>${L('本机载荷与分部件积分','Saved loads and integrated components')}</h2>${button('Open','查看壁面','Show surfaces')}</div>
      <p>${esc(head?.name||L('请先读取本地工况。','Open a local case.'))}　·　${esc(unitName(head))} · ${esc(head?.source?.slice(0,12)||'—')}</p>
      <div class="ev-stats">${[['α',f(head?.angle)+'°'],['CL',f(head?.cl)],['CD',f(head?.cd)],['Cm',f(head?.cm)],['L / D',f(head?.ld)],['CDp',f(head?.cdp)],['CDf',f(head?.cdf)]].map(t=>`<div><small>${t[0]}</small><strong>${t[1]}</strong></div>`).join('')}</div>
      ${p?.parts?R.table([L('部件','Part'),L('面数','Faces'),'CL','CD','CDp','CDf','Cm','Drag counts'],
       p.parts.map(t=>[t.name,t.faces,t.cl,t.cd,t.cdp,t.cdf,t.cm,t.cd*10000])):'<p>'+esc(p?.reason||head?.reason||L('原面积分未核实','No verified surface integrals'))+'</p>'}
      ${p?.partsChecks?.length?'<details><summary>'+L('原生报告与面复积分','Native report cross-checks')+' · '+p.partsChecks.length+'</summary>'+
        R.table(['ID',L('报告','Report'),'Key','Native','Integrated','Δ'],p.partsChecks.map(t=>[t.report,t.name,t.key,t.original,t.value,t.delta]))+'</details>':''}
      </section>
      <section class="ev-panel"><h2>${L('工况清单','Operating points')}</h2>
      <p>${L('已载入','Loaded')} ${all.length} · ${L('有效角度与系数点','Distinct points')} ${points.length} · ${L('短历史','Short histories')} ${points.length-valid.length} · ${L('实验测力点','Balance observations')} ${wind.length}</p>
      ${R.table([L('工况','Record'),'α°','Ma','Re','CL','CD','Cm','L/D',L('网格量','Cells'),L('载荷 / 残差','Load / residual'),L('来源','Source'),L('状态与限制','Limits')],
        all.map(t=>[t.name,t.angle,t.mach,t.re,t.cl,t.cd,t.cm,t.ld,t.cells,[t.loads,t.residuals].join(' / '),t.source.slice(0,12),
          t.angleConflict?L('方向与攻角不一致','Direction conflict'):!t.eligible?t.reason:t.samples<150?L('短历史 · 不作稳定解','Short record'):t.external?L('导入摘要','Imported summary'):L('本机记录','Local record')]))}
      <p>${L('在桌面版中多选 SIM 可依次读取。也可添加 FoamLab 完整 JSON、工况集 JSON、DPW 16 列测力表或带列名 CSV。工况集仅作已声明数据，原件可在工程验证中复核。','Multi-select SIM files in Desktop. Accepts full local reports, polar sets, DPW balance tables and labelled CSV. Summary files are declarations, not independently authenticated.')}</p></section>
      <section class="ev-panel"><h2>${L('气动极曲线','Polars')}</h2>
        <div class="du-row"><label class="fl-chk"><input type="checkbox" id="poWind" checked>${L('叠加风洞点','Balance')}</label>
         <label class="fl-chk"><input type="checkbox" id="poShort">${L('含不足 150 步的记录','Include short histories')}</label>
         <label class="fl-chk"><input type="checkbox" id="poFiltered">${L('仅载荷和残差均满足判据的 CFD','CFD meeting both window limits only')}</label>
         <span style="color:#006c70">● WB</span><span style="color:#b25317">● WBNP</span>○ ${L('实验','Experiment')}</div>
        <div id="poGraphs" class="po-graphs"></div></section>
      <section class="ev-panel"><h2>${L('等攻角、等升力与阻力增量','Conditions and incremental drag')}</h2>
        <div class="du-row"><label>A<select id="poA">${opts(seriesOpts.concat(windOpts),ref?.source)}</select></label>
         <label>B<select id="poB">${opts(seriesOpts.concat(windOpts),comp?.source)}</select></label>
         <label>${L('比较约束','Comparison')}<select id="poMode">${opts([['lift',L('近等升力','Near equal lift')],['alpha',L('同攻角','Same angle')],['sweep',L('扫角检查','Angle sweep')]],'lift')}</select></label>
         <label>${L('允许差值 · CL 或度','Tolerance · CL or °')}<input type="number" min="0" step="any" id="poTol" value=".001"></label>
         <label>${L('目标 CL','Target CL')}<input id="poTarget" type="number" step="any" value=".5"></label>${button('Calc','核对并预测','Review / predict',true)}</div>
        <div id="poComparison"></div>
        <details><summary>${L('内阻修正和参考面积换算','Internal drag basis')}</summary>
          <p>${L('正向换算仅供明确口径后的复核。内阻修正不能由构型标签自动应用，已包含或已扣除的项目不可重复修正。','No automatic drag correction. Verify inclusion and balance procedure before applying any adjustment.')}</p>
          <div class="du-row">${[['Internal',L('单短舱内阻 CD','Per-nacelle CD')],['BenchS',L('实验参考面积 m²','Balance area m²')],['CFDS',L('计算参考面积 m²','CFD area m²')],['Pods',L('计算域短舱数','Nacelles in domain')]].map(([id,label])=>`<label>${label}<input id="po${id}" type="number" step="any"></label>`).join('')}
          ${button('DPW','填入 DPW II · Ma 0.75','Use DPW II · M 0.75')+button('Convert','换算计数','Convert counts')} </div>
          <p id="poConverted"></p><p>ONERA S4B · <a href="https://www.aiaa-dpw.org/Workshop2/wind_tunnel_data.html" target="_blank" rel="noopener noreferrer">DPW II · Internal nacelle drag</a></p>
        </details></section>`;
   $('Open').onclick=()=>go('post');
   $('Add').onclick=()=>$('File').click();
   $('Clear').onclick=()=>{samples.clear();experiments.clear();snapshot=null;track(current);render()};
   const graphUpdate=()=>{
      const entries=($('Short').checked?points:valid).filter(t=>!$('Filtered').checked||t.loads==='pass'&&t.residuals==='pass');
      const set=$('Wind').checked?entries.concat(wind):entries;
      $('Graphs').innerHTML=fields.map(t=>graph(set,...t)).join('');
   };
   const lookup=id=>samples.get(id)||experiments.get(id);
   const compare=()=>{
      reviewed=null;snapshot=null;
      if(!$('A').value||!$('B').value||$('A').value===$('B').value){$('Comparison').textContent=L('请选择两个不同工况。','Select two different records.');return}
      const a=lookup($('A').value),b=lookup($('B').value);
      const t=$('Tol').valueAsNumber,target=$('Target').valueAsNumber;let r;
      try{r=P.comparison(a,b,$('Mode').value,t)}catch(e){$('Comparison').textContent=e.message;return}
      let extrapolate,why;
      try{extrapolate=P.secant(a,b,target)}catch(e){why=e.message}
      reviewed={comparison:r,prediction:extrapolate,reason:why,sourceA:a.source,sourceB:b.source};
      snapshot={...reviewed,head,points,wind};
      const gap=Number.isFinite(r.rawInstallationCounts)?L('原始 WBNP − WB','Raw WBNP − WB')+' '+f(r.rawInstallationCounts)+' counts':L('原始 B − A','Raw B − A')+' '+f(r.count)+' counts';
      $('Comparison').innerHTML=`<p class="ar-hint"><b>${r.status}</b> · ${gap} · ΔCL = ${f(r.liftGap)}
        <br>${L('阻止','Blocked')} ${esc(r.block.join(', ')||'—')}　${L('待核实','Missing')} ${esc(r.unknown.join(', ')||'—')}　${L('条件差异','Differences')} ${esc(r.conditional.join(', ')||'—')}</p>
        <p>${L('1 count = 10⁻⁴。原始差值不代表已验证安装增阻。升力、马赫数和收敛状态不同，不能做单因素归因。半模由对称边界和单侧几何识别为候选，还需核对全模参考量。','One count = 10⁻⁴. Raw differences do not establish installation drag or single-factor causation. Check half-model reference normalization.')}</p>
        <p>${extrapolate?L('割线预测角','Secant estimate')+' '+f(extrapolate.prediction)+'° · '+(extrapolate.bracket?L('区间内','Bracketed'):L('外推，谨慎使用','Extrapolated'))+' · '+L('未启动求解，未确认最终精度。','No solve. Accuracy not established.'):L('未给割线预测 · ','No secant estimate · ')+esc(why)}</p>
        <details><summary>${L('逐项核对参考量、物理模型和工况','References and model checks')}</summary>${R.table(['Key','A','B','Check'],r.rows)}</details>`;
   };
   for(const k of ['Wind','Short','Filtered'])$(k).onchange=graphUpdate;
   for(const k of ['Mode','A','B','Tol','Target'])$(k).onchange=compare;
   $('Calc').onclick=compare;
   $('DPW').onclick=()=>{$('Internal').value=.00058;$('BenchS').value=.1454;$('CFDS').value=head?.area||'';$('Pods').value='';$('Converted').textContent=L('确认模型范围后填入计算域短舱数。','Confirm nacelle count in the model.')};
   $('Convert').onclick=()=>{
      const [i,s,a,b]=['Internal','BenchS','CFDS','Pods'].map(k=>$(k).valueAsNumber);
      $('Converted').textContent=[i,s,a,b].every(x=>Number.isFinite(x)&&x>0)&&Number.isInteger(b)?
        f(i*s*b/a*10000)+' counts · ΔCD = CDint Sexp n / Scfd · '+L('未自动扣除','Not applied'):L('需要四项正数及整数短舱数。','Enter valid data.');
   };
   $('CSV').onclick=()=>{const cols=['type','config','name','step','angle','lift','drag','cl','cd','cdp','cdf','cm','ld','cl2','area','mach','re','chord','loads','residuals','layout','mesh','source'];
     save(R.csv([cols,...all.concat(wind).map(t=>cols.map(k=>t[k]))]),'CFDLens-polars.csv','text/csv')};
   $('JSON').onclick=()=>save(JSON.stringify({schema:'CFDLens.PolarSet/1',points:all,tunnel:wind,reviewed},null,2),'CFDLens-polars.json','application/json');
   $('File').onchange=async()=>{
      const files=Array.from($('File').files);$('File').value='';
      const clicked=++serial,errors=[];
      if(files.length>12)return note(L('单批最多 12 份','12 records per batch'));
      for(const file of files){
         try{
           ok(file.size>0&&file.size<=96*1048576,'最大 96 MiB');
           note(L('读取 ','Opening ')+file.name);
           if(/\.json$/i.test(file.name)){
             const raw=JSON.parse(await file.text());if(clicked!==serial)return;
             if(raw.schema==='CFDLens.PolarSet/1')accept(raw);
             else{const x=await CFDInput.report(raw);if(clicked!==serial)return;ok(add(x.polar),'丢失工况身份或系数')}
           }else{
             ok(file.size<=5*1048576,'实验表最大 5 MiB');const bytes=await file.arrayBuffer();
             const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),t=>t.toString(16).padStart(2,'0')).join('');
             accept({schema:'CFDLens.PolarSet/1',points:[],tunnel:P.forces(new TextDecoder().decode(bytes),file.name).map(q=>({...q,source:sha}))});
           }
         }catch(e){errors.push(file.name+' · '+e.message)}
      }
      render();if(errors.length)note(errors.join(' / '));
   };
   graphUpdate();compare();
 }
 function open(a){current=a;serial++;track(a);try{if(a?.polarSet)accept(a.polarSet);render();if(a?.polarNote)note(a.polarNote)}catch(e){host.textContent=e.message}}
 return {open,track,summary:doc=>doc===current?snapshot:null};
};
