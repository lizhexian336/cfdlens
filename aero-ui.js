/* Local pressure sections and oriented transport, using the same native layer identity. */
'use strict';
window.CFDAero=function({data,doc,T,esc,save,csv,fmt,xyz,engine,getPlane,scene,showSection,showField,warn,dispatch,host}){
 const B=CFDAeroCore,M=PostMath,$=id=>document.getElementById(id),set=(k,x)=>$(k).textContent=x;
 const named=(k,s)=>`<option value="${esc(k)}">${esc(s)}</option>`;
 const b=(k,t,extra='')=>`<button id="${k}" type="button" ${extra}>${t}</button>`;
 const num=Number.isFinite;
 const badge=(label,amount)=>`<div><small>${esc(label)}</small><strong>${esc(amount)}</strong></div>`;
 const table=(head,rows)=>`<div class="pp-scroll"><table><thead><tr>${head.map(x=>'<th>'+esc(x)+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
 const wall=data.wall,refs=data.references||{},stations=data.tables||[];
 let view='wing',wind=null,profile=null,values=[],rows=[],flow=null,patches=null,section=null,candidates=[],windFile='';
 const shown=k=>k==='upper'?T('Upper','上翼面'):T('Lower','下翼面');
 const mode=()=>$('acSampling').value==='segments'?'segments':'points';
 function layout(){
   const opts=wall?.groups.map((x,j)=>named(j,x[0])).join('')||'';
   host.innerHTML=`<section class="panel ac-wrap" id="acBox">
   <div class="ac-heading"><div><span class="overline">${T('Engineering sections','工程截面分析')}</span><h2 id="acName"></h2></div>
   <div class="seg"><button data-ac="wing">${T('Wing Cp','翼面 Cp')}</button><button data-ac="flux">${T('Section flux','截面通量')}</button><button data-ac="sep">${T('Wall reversal','分离候选')}</button></div></div>
   <div id="acError" hidden role="alert"></div>
   <div id="acWing">
     <div class="ac-flex"><label>${T('Wall patch','选择翼面')}<select id="acGroup">${opts}</select></label>
       <label>${T('Stations / m','展向位置 Y / m')}<select id="acWhich"></select></label>
       <label>Y / m<input id="acY" type="number" step="any"></label><label>b / 2 · m<input id="acSpan" type="number" step="any" min="0" placeholder="Auto"></label>
       <label>${T('CFD sampling','CFD 采样')}<select id="acSampling">${named('native',T('Stored vertices first','优先原生顶点'))+named('segments',T('Face segment centres','原面交段中点'))+named('independent',T('Mesh edges only','独立原面交边'))}</select></label>
       ${b('acRun',T('Extract','提取曲线'),'class="solid"')}${b('acLocate',T('Locate','定位翼面'))}
     </div>
     <div class="ac-flex ac-import">
       ${b('acOpen',T('Load tunnel data','导入风洞数据'))}
       <input type="file" id="acFile" hidden accept=".csv,.txt,.dat,text/plain,text/csv" multiple>
       <label>${T('Experiment','实验批次')} <select id="acLot" disabled></select></label>
       <label class="pp-check"><input id="acMirror" type="checkbox" checked>${T('Zone Y → −Y','原件分区 Y 取负')}</label>
       <label class="pp-check"><input id="acInvert" type="checkbox" checked>${T('Invert Cp axis','反转 Cp 纵轴')}</label>
       ${b('acDrop',T('Clear overlay','移除实验'))}${b('acCurve',T('Curve CSV','导出曲线'))}${b('acCompare',T('Tap errors','导出测孔误差'))}
     </div>
     <p class="pp-small">${T('CSV fields: section, side, x_c, Cp. Optional Y_CFD_m and tap. The original 10-column F6 zone format uses −Cp in column 7. No extrapolation.',
       'CSV 使用 section、side、x_c、Cp，可带 Y_CFD_m 和 tap。也可直接选十列 F6 原始文件，第七列 −Cp 自动反号。仅在测孔支持范围内插值。')}</p>
     <details><summary>${T('Verify column interpretation and gaps','核对列名、符号与采样间距')}</summary>
       <div class="ac-flex"><label class="ac-many">${T('Column map in file order · CSV headers','手动列名，按原表顺序填英文列名，逗号分隔')}<input id="acHeader" placeholder="section,side,x_c,Cp,Y_CFD_m,tap"></label>
       <label>${T('Maximum gap','最大插值间距')} Δx/c <input id="acGap" type="number" value="0.15" min="0.001" max="1" step="0.005"></label>
       ${b('acConfirm',T('Confirm and recompute','确认并重算'))}</div><p id="acSourceHeader"></p>
       <p>${T('One header row is required. This option only maps delimited columns. The signed ten-column DPW source is locked.','分隔文本应包含一行表头。手动映射仅适用于分隔文本。官方十列 DPW 文件按原生定义处理，不能在此改符号。')}</p></details>
     <p id="acEvidence"></p><p id="acCondition" hidden></p><div class="ac-badges" id="acCells"></div>
     <div class="ac-graphs"><div><div id="acPlot"></div><div id="acRead" class="ac-read"></div></div>
       <div id="acSide"><h3>${T('Local wing section','当地翼型轮廓')}</h3><div id="acShape"></div>
         <h3>${T('Pressure-rise candidates','激波候选区')}</h3>
         <div class="pp-two"><label>ΔCp ≥<input id="acRise" type="number" step=".01" min=".001" value=".14"></label>
           <label>Δ(x/c)<input id="acWidth" type="number" min=".01" step=".01" value=".07"></label></div>
         <div id="acShock"></div></div>
     </div>
     <details open><summary>${T('Batch review','多截面批量对照')}</summary>
       <div class="ac-flex"><label class="ac-many">${T('Station coordinates in m','截面 Y 坐标，单位 m')}<input type="text" id="acCoords" spellcheck="false"></label>${b('acBatch',T('Run batch','批量提取'))}${b('acSummary',T('Summary CSV','汇总 CSV'))}</div>
       <p id="acSummaryText"></p><div id="acBiasChart"></div><div id="acBatchTable"></div>
     </details>
     <details><summary>${T('Individual pressure taps','当前测站逐孔对照')}</summary><div id="acTapTable"></div></details>
   </div>
   <div id="acFlux" hidden>
      <div class="ac-flex"><label>${T('Positive direction','截面正向')}<select id="afDir">${named(1,T('Saved normal','按截面法向'))+named(-1,T('Reverse normal','反转法向'))}</select></label>
       <label>${T('Reference total pressure / Pa','基准总压 / Pa')}<input type="number" id="afReference" step="any" min="0"></label>
       ${b('afCalc',T('Evaluate','重新计算'),'class="solid"')}${b('afVelocity',T('Velocity','法向速度图'))}${b('afReverse',T('Reversed flow','反向区域图'))}${b('afCSV',T('Export flux','逐片流量 CSV'))}
      </div>
      <p id="afTitle"></p><div id="afNumbers" class="ac-badges"></div><div id="afRows"></div><div id="afAudit"></div>
   </div>
   <div id="acSep" hidden>
    <div class="ac-flex"><label>${T('Patch','壁面')}<select id="asGroup">${named(-1,T('All walls','全部壁面'))+opts}</select></label>
    <label>Cf &lt;<input id="asThreshold" value="0" type="number" step="0.0001"></label>
    ${b('asRun',T('Check','复查'),'class="solid"')}${b('asMap',T('Show Cf','查看 Cf 云图'))}${b('asExport',T('Export','导出候选面'))}</div>
    <div class="ac-badges" id="asNumbers"></div><div id="asAreas"></div>
    <p>${T('Connected components share original edges. Negative streamwise shear may also follow curvature, crossflow or a local facing surface. Inspect shear direction, near-wall velocities and additional sections before claiming separation.',
      '候选片按原面共享边连接。负流向摩擦也可能来自曲率、横流或局部迎风面。结合剪切方向、近壁速度和相邻截面核查，不能仅凭负 Cf 认定分离。')}</p>
   </div></section>`;
 }
 function safe(fn){return async(...args)=>{
   $('acError').hidden=true;
   try{await fn(...args)}
   catch(e){$('acError').hidden=false;set('acError',e.message||'数据不完整')}
 }}
 function change(v){
   view=v;
   for(const [k,tag]of [['wing','acWing'],['flux','acFlux'],['sep','acSep']])$(tag).hidden=k!==v;
   for(const el of host.querySelectorAll('[data-ac]'))el.setAttribute('aria-pressed',String(el.dataset.ac===v));
   set('acName',v==='wing'?T('Spanwise pressure comparison','翼型 Cp 与风洞测孔'):v==='flux'?T('Oriented flux and total pressure','有向质量流量与总压恢复'):T('Wall separation candidates','壁面分离候选区'));
   return safe(v==='wing'?solve:v==='flux'?runFlux:runSep)();
 }
 function tableList(){
   if(!wall)return [];
   const id=wall.boundaries?.[+$('acGroup').value];
   return stations.filter(t=>t.boundary===id).sort((a,b)=>Math.abs(a.y)-Math.abs(b.y));
 }
 function stationList(){
   if(!wall)return;
   const tabs=tableList(),g=+$('acGroup').value,plane=getPlane();
   const field=B.span(wall,g);
   let coords=tabs.map(x=>x.y);
   if(!coords.length&&wind?.stations.every(s=>num(s.y)))coords=wind.stations.map(v=>v.y);
   if(!coords.length)coords=[plane?.axis==='y'?plane.pos:(field.min+field.max)*.5];
   const selected=coords.findIndex(v=>plane?.axis==='y'&&Math.abs(v-plane.pos)<1e-8);
   $('acWhich').innerHTML=coords.map((v,i)=>named(v,String(i+1).padStart(2,'0')+'  /  '+fmt(v,7))).join('')+named('other',T('Custom','自定义'));
   $('acWhich').value=$('acY').value=String(coords[Math.max(0,selected)]);
   $('acCoords').value=coords.join(', ');
   $('acSpan').placeholder=fmt(field.half,7);$('acSpan').value='';
 }
 function draw(){
   const z=profile;
   if(!z)return;
   const type=mode(),paths=['upper','lower'],colors=['#006e71','#c45125'];
   const taps=B.stationLookup(wind,z.y,z.key);
   const values=[...z.upper[type],...z.lower[type],...taps].map(t=>t.cp);
   const lo=Math.floor(Math.min(...values)*5-1)/5,hi=Math.ceil(Math.max(...values)*5+1)/5;
   const flip=$('acInvert').checked;
   const X=x=>62+670*x,Y=y=>34+294*(flip?(y-lo)/(hi-lo):(hi-y)/(hi-lo));
   const axis=(x,y,s,anchor='middle')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" fill="#486174" font-size="13">${esc(s)}</text>`;
   let svg=`<svg viewBox="0 0 762 405" role="img" aria-label="Cp - x/c" id="acChart">${axis(13,19,'Cp','start')}${axis(397,370,'x / c')}`;
   for(let j=0;j<=10;j++){
     const x=X(j/10);svg+=`<path d="M${x} 34V328" stroke="#dbe6eb"/>${axis(x,348,fmt(j/10,3))}`;
   }
   for(let j=0;j<=6;j++){
     const cp=lo+(hi-lo)*j/6,y=Y(cp);
     svg+=`<path d="M62 ${y}H732" stroke="#dbe6eb"/>${axis(51,y+4,fmt(cp,3),'end')}`;
   }
   for(const t of candidates)svg+=`<rect x="${X(t.lo)}" width="${Math.max(2,X(t.hi)-X(t.lo))}" y="34" height="294" fill="#f0b447" fill-opacity=".21"/><path d="M${X(t.x)} 34V328" stroke="#996210" stroke-dasharray="5 5"/>`;
   paths.forEach((k,j)=>{
     const color=colors[j],pts=z[k][type],groups=[[]];
     for(let i=0;i<pts.length;i++){
       if(i&&Math.abs(pts[i].xc-pts[i-1].xc)>gap())groups.push([]);
       groups.at(-1).push([X(pts[i].xc),Y(pts[i].cp)].join(','));
     }
     for(const g of groups)if(g.length>1)svg+=`<polyline fill="none" stroke="${color}" points="${g.join(' ')}" stroke-width="2.3" stroke-linejoin="round" />`;
     for(const v of pts)svg+=`<circle cx="${X(v.xc)}" cy="${Y(v.cp)}" fill="${color}" r="1.7"><title>${esc(shown(k))} CFD · ${fmt(v.xc)} · ${fmt(v.cp)}</title></circle>`;
     for(const v of taps.filter(t=>t.side===k))svg+=`<circle cx="${X(v.x)}" cy="${Y(v.cp)}" fill="white" stroke="${color}" stroke-width="1.8" r="4.2"><title>${esc(shown(k)+' #'+v.tap)} · ${fmt(v.x)} · ${fmt(v.cp)}</title></circle>`;
     const a=92+j*202;svg+=`<path d="M${a} 391h23" stroke="${color}" stroke-width="3"/>${axis(a+31,396,'CFD · '+shown(k),'start')}`;
   });
   if(taps.length)svg+=`<circle cx="511" cy="391" r="4" fill="none" stroke="#314f63" stroke-width="2"/>${axis(523,396,T('Wind tunnel','风洞测孔'),'start')}`;
   $('acPlot').innerHTML=svg+'<path id="acCursor" stroke="#28435a" stroke-dasharray="3 4"/></svg>';
   const update=x=>{
     const data=paths.map(k=>shown(k)+' '+fmt(B.interpolate(z[k][type],x,gap()),7)).join('　');
     set('acRead','x/c '+fmt(x,6)+'　·　'+data+'　'+T('Linear interpolation','线性插值'));
     $('acCursor').setAttribute('d','M'+X(x)+' 34V328');
   };
   $('acChart').onpointermove=e=>{const rect=e.currentTarget.getBoundingClientRect();update(Math.min(1,Math.max(0,((e.clientX-rect.left)*762/rect.width-62)/670)))};
   update(.5);
   const zs=z.points.map(x=>x.z),bottom=Math.min(...zs),top=Math.max(...zs),c=304/z.chord;
   const y=56+(top+bottom)*.5*c;
   $('acShape').innerHTML=`<svg viewBox="0 0 330 114" role="img" aria-label="airfoil">${paths.map((k,i)=>`<polyline points="${z[k].points.map(x=>[13+x.xc*304,y-x.z*c].join(',')).join(' ')}" fill="none" stroke-width="2.5" stroke="${colors[i]}"/>`).join('')}${axis(14,105,'LE','start')}${axis(316,105,'TE','end')}</svg>`;
 }
 const batches=[];
 function gap(){
   const n=$('acGap').valueAsNumber;if(!num(n)||n<.001||n>1)throw Error('0.001 ≤ Δx/c ≤ 1');return n;
 }
 function obtain(y,i=0){
   const group=+$('acGroup').value,span=$('acSpan').value.trim()?$('acSpan').valueAsNumber:null;
   const z=B.profile(wall,group,y,stations,$('acSampling').value==='independent'?'independent':'prefer',span);
   const index=tableList().findIndex(t=>Math.abs(t.y-y)<1e-9);
   z.key=String((index>=0?index:i)+1).padStart(2,'0');
   const taps=B.stationLookup(wind,y,z.key);
   z.pair=B.compare(z,taps,mode(),gap());
   z.candidates=B.candidates(z,refs,{minRise:$('acRise').valueAsNumber,width:$('acWidth').valueAsNumber});
   z.deltaRegions=[];
   if(taps.length){
      const stations={};
      for(const side of ['upper','lower'])stations[side]={points:taps.filter(t=>t.side===side).map(t=>({xc:t.x,cp:t.cp})).sort((a,b)=>a.xc-b.xc)};
      const other=B.candidates(stations,{}, {minRise:$('acRise').valueAsNumber,width:Math.min(.18,Math.max(.1,$('acWidth').valueAsNumber))});
      for(const point of z.candidates){
         const match=other.filter(q=>q.side===point.side&&Math.abs(q.x-point.x)<.15&&q.hi-q.lo<=gap());
         if(match.length!==1||z.candidates.filter(p=>p.side===point.side&&Math.abs(p.x-match[0].x)<.15).length!==1)continue;
         z.deltaRegions.push({side:point.side,x:point.x,exp:match[0].x,delta:point.x-match[0].x,experimentalBracket:[match[0].lo,match[0].hi]});
      }
   }
   return z;
 }
 function corroborate(z,c){
   const plane=data.planes.find(g=>!g.lazy&&g.axis==='y'&&Math.abs(g.pos-z.y)<1e-8&&g.f.mach);
   if(!plane)return null;
   if(!plane.sonicLines)plane.sonicLines=M.isolines(plane,'mach',[1]);
   const vertical=z[c.side].points.map(x=>({xc:x.xc,cp:x.z}));
   const near=[];
   for(const line of plane.sonicLines){
     const v=M.mix(...line.p,.5),xc=(v[0]-z.le)/z.chord;
     if(xc<c.lo-.05||xc>c.hi+.05)continue;
     const h=B.interpolate(vertical,xc);if(h==null)continue;
     const altitude=(v[2]-h)*(c.side==='upper'?1:-1);
     if(altitude>=0&&altitude<=z.chord*.15)near.push(xc);
   }
   return {n:near.length,end:near.length?Math.max(...near):null,start:near.length?Math.min(...near):null};
 }
 function clearPlot(){
   profile=null;values=[];rows=[];candidates=[];
   for(const id of ['acEvidence','acCells','acPlot','acRead','acShape','acShock','acSummaryText','acBatchTable','acTapTable'])$(id).replaceChildren();
 }
 function solve(){
   clearPlot();
   if(!wall?.f.cp)throw Error(T('No verified wall Cp.','未读取可核实的壁面 Cp。'));
   const y=$('acY').valueAsNumber;profile=obtain(y);const z=profile;
   $('acWhich').value=[...$('acWhich').options].some(x=>+x.value===y)?String(y):'other';
   const description=z.source==='saved_vertex_table'?
       T('SIM internal vertex table #','SIM 原生顶点表 #')+z.table+T(' · extraction iteration not independently stamped',' · 表内未另存提取步号'):
       T('Offline interpolation over original face edges','按原面边与截面求交，面积加权复算顶点');
   set('acEvidence',description+' · '+z.edgeCount+T(' edge crossings',' 个原边交点')+
       (z.diagonalCount?' + '+z.diagonalCount+T(' verified diagonal points',' 个核实的面内交点'):'')+
       (mode()==='segments'?T(' · pressure per original intersected segment',' · 压力取原面交段中点值'):'')+
       (z.note?' · '+z.note:'')+T(' · η uses ',' · η 分母采用')+(z.halfSource==='geometry'?T('estimated max |Y| on this patch','当前翼面的最大 |Y| 估计值'):T('user half-span','填写的半展长'))+' '+fmt(z.halfSpan,8)+' m');
   const v=z.pair.summary;
   candidates=z.candidates;
   $('acCells').innerHTML=[['XLE / m',fmt(z.le,8)],['XTE / m',fmt(z.te,8)],['c / m',fmt(z.chord,8)],['η',fmt(z.eta,6)],
     [T('Paired taps','配对孔数'),v.n+' / '+v.total],['MAE',fmt(v.mae)],['RMSE',fmt(v.rmse)],[T('Max |ΔCp|','最大 |ΔCp|'),fmt(v.max)]].map(t=>badge(...t)).join('');
   const instructions=T('A pressure-rise bracket is only a candidate. Inspect the sonic contour, pressure gradient and total pressure loss.','压升区间仅供定位。请结合声速线、压力梯度和总压损失检查。');
   $('acShock').innerHTML=candidates.map(t=>{
     const q=corroborate(z,t);return `<div class="ac-candidate"><b>${shown(t.side)}　x/c ≈ ${fmt(t.x,5)}</b>
       <p>${fmt(t.lo,4)}–${fmt(t.hi,4)} · ΔCp ${fmt(t.rise,4)} · ${t.support.join(' + ')} ${T('samples','点')}</p>
       <p>${t.sonic?T('Straddles estimated sonic Cp','跨越估算临界 Cp'):T('Pressure recovery only','仅压升线索')}
       ${q&&q.n?'<br>Ma = 1 · x/c '+fmt(q.start,4)+'–'+fmt(q.end,4):q?T(' · No nearby sonic segment',' · 邻近未找到声速线'):T(' · No matching loaded Ma plane',' · 缺同位置已载入 Ma 面')}</p></div>`;
   }).join('')+(!candidates.length?'<p>'+T('No qualifying bracket.','未找到满足条件的压升区间。')+'</p>':'')+
   '<p class="pp-small">'+instructions+'</p>';
   $('acTapTable').innerHTML=table([T('Tap','孔号'),T('Surface','翼面'),'x/c','Cp exp','Cp CFD','ΔCp'],z.pair.rows.map(t=>[t.tap,shown(t.side),t.x,fmt(t.cp),fmt(t.calculated),fmt(t.e)]));
   draw();batch();
 }
 function batch(){
   const coords=$('acCoords').value.trim().split(/[,，;\s]+/).filter(Boolean).map(Number);
   if(!coords.length||coords.length>48||!coords.every(num)||new Set(coords).size!==coords.length)throw Error('请填写 1–48 个互不重复的 Y 坐标。');
   values=[];rows=[];
   for(let i=0;i<coords.length;i++){
     try{const z=obtain(coords[i],i);values.push(z);rows.push(...z.pair.rows)}
     catch(e){values.push({y:coords[i],error:e.message})}
   }
   const total=B.measures(rows);
   set('acSummaryText',values.filter(x=>!x.error).length+' / '+coords.length+T(' sections · ',' 个截面 · ')+
     (wind?T('No extrapolation · ','不外推 · ')+total.n+' / '+total.total+' · MAE '+fmt(total.mae)+' · RMSE '+fmt(total.rmse)+
         ' · max |ΔCp| '+fmt(total.max)+' · '+T('Bias','平均偏差')+' '+fmt(total.bias)+(total.worst?' · '+T('Station ','测站 ')+total.worst.station+' #'+total.worst.tap:''):'')+
       (wind&&total.total!==wind.rows.length?' · '+T('Other taps outside these stations ','未包括的其他测孔 ')+(wind.rows.length-total.total):''));
   const valid=values.filter(z=>!z.error&&z.pair?.summary?.n);
   const vmax=Math.max(.0001,...valid.map(z=>z.pair.summary.rmse));
   $('acBiasChart').innerHTML=valid.length?`<svg viewBox="0 0 880 ${40+valid.length*23}" style="max-width:840px;width:100%" role="img" aria-label="RMSE by station">
    <text x="6" y="15" font-size="12" fill="#325164">Y / m　·　RMSE　·　${T('Signed bias (CFD − experiment)','平均偏差（CFD − 实验）')}</text>
    ${valid.map((z,i)=>`<g transform="translate(0,${25+i*23})" font-size="12" fill="#345064">
      <text x="6" y="13">${fmt(z.y,6)}</text><rect x="98" y="2" width="${z.pair.summary.rmse/vmax*250}" height="12" fill="#087b73"/>
      <text x="363" y="13">${fmt(z.pair.summary.rmse,5)}</text><path d="M608 0V17" stroke="#829eae"/>
      <rect x="${608+Math.min(0,z.pair.summary.bias/vmax)*140}" y="2" height="12" width="${Math.abs(z.pair.summary.bias/vmax)*140}" fill="${z.pair.summary.bias>=0?'#af5215':'#285f9d'}"/>
      <text x="774" y="13">${fmt(z.pair.summary.bias,5)}</text></g>`).join('')}</svg>`:'';
   $('acBatchTable').innerHTML=table(['Y / m','XLE','XTE','c / m','η',T('U / L taps','上 / 下孔数'),T('Paired','配对'),'MAE','RMSE','max |ΔCp|','Bias',T('Pressure rise x/c','压升候选 x/c'),T('Unique rise Δx/c','唯一配对压升 Δx/c')],values.map(z=>{
     if(z.error)return [z.y,z.error];
     const v=z.pair.summary;
     return [z.y,fmt(z.le,8),fmt(z.te,8),fmt(z.chord,8),fmt(z.eta),z.pair.upper.total+' / '+z.pair.lower.total,
       v.n+' / '+v.total,fmt(v.mae),fmt(v.rmse),fmt(v.max),fmt(v.bias),z.candidates.map(t=>shown(t.side)+' '+fmt(t.x,4)).join(', ')||'—',
       z.deltaRegions.map(x=>shown(x.side)+' '+fmt(x.delta,5)).join(', ')||'—'];
   }));
   doc.pressureSummary={experiment:wind?.meta||null,stats:total,source:doc.identity,step:doc.step,regions:valid.map(z=>({y:z.y,span:z.eta,chord:z.chord,metrics:z.pair.summary,rises:z.deltaRegions}))};
 }
 function importTunnel(text,name){
   windFile=text;set('acSourceHeader',text.split(/\r?\n/).slice(0,/^\s*TITLE/i.test(text)?2:1).join(' · ').slice(0,480));
   const exp=B.tunnel(text,{mirror:$('acMirror').checked,header:$('acHeader').value.trim()});
   wind=exp;windFile=text;
   doc.tunnelSession={raw:text,name,header:$('acHeader').value,mirror:$('acMirror').checked};
   const m=exp.meta;
   $('acCondition').hidden=false;
   set('acCondition',name+' · '+exp.rows.length+T(' taps · ',' 孔 · ')+m.conversion+
    (m.mirror?' · YCFD = −Yexp':'')+' · '+exp.notes.join(' / ')+
    (num(m.mach)?'　'+T('Tunnel','风洞')+' Ma '+m.mach+' / α '+m.alpha+'° / CL '+m.cl+'　'+T('Saved case','存档')+' Ma '+fmt(refs.Ma)+' / αXZ '+fmt(refs.flow_angle_xz)+'°':'')+
    T(' · Compare descriptively. Operating-point equivalence has not been established.',' · 工况及迎角修正口径未完全对齐，误差只作描述性对照。'));
   if(!tableList().length)stationList();
   solve();
 }
 function exportCurve(){
   const target=values.filter(z=>!z.error);if(!target.length)throw Error('暂无有效截线。');
   const result=[['source','step','station','y_m','side','sampling','x_c','cp','x_m','z_m','face_id','table','vertex_index','origin']];
   for(const z of target)for(const side of ['upper','lower'])for(const k of ['points','segments']){
     for(const v of z[side][k])result.push([doc.identity,doc.step,z.key,z.y,side,k,v.xc,v.cp,v.x,v.z,v.face,z.table,v.nativeIndex,z.source]);
   }
   csv('Cp-stations',result);
 }
 function exportTaps(){
   if(!rows.length)throw Error('请先导入可匹配的测孔数据。');
   csv('Cp-errors',[['station','tap','side','x_c','Cp_tunnel','Cp_CFD','difference','status','sampling','source','X_model_m','Y_model_m','X_source','Y_source'],
     ...rows.map(t=>[t.station,t.tap,t.side,t.x,t.cp,t.calculated,t.e,t.e==null?'out_of_support':'paired',mode(),doc.identity,t.localX,t.stationY,t.sourceX,t.sourceY])]);
 }
 function exportSummary(){
   csv('Cp-summary',[['station','y','xLE','xTE','chord','eta','upper_taps','lower_taps','valid','total','MAE','RMSE','max_abs','pressure_candidates_xc','warning','bias','paired_rise_delta_xc'],
     ...values.map(z=>[z.key,z.y,z.le,z.te,z.chord,z.eta,z.pair?.upper.total,z.pair?.lower.total,z.pair?.summary.n,z.pair?.summary.total,
       z.pair?.summary.mae,z.pair?.summary.rmse,z.pair?.summary.max,z.candidates?.map(t=>t.x).join(' / '),z.error||z.note,z.pair?.summary.bias,z.deltaRegions?.map(t=>t.delta).join(' / ')])]);
 }
 function runFlux(){
   $('afRows').replaceChildren();$('afNumbers').replaceChildren();$('afAudit').replaceChildren();set('afTitle','');
   flow=null;section=getPlane();
   if(!section||section.lazy)throw Error(T('Click the desired plane first.','请从上方列表选择要分析的二维截面。'));
   const reference=$('afReference').value.trim()?$ ('afReference').valueAsNumber:null;
   if(reference!=null&&(!num(reference)||reference<=0))throw Error('请填入有效的绝对总压 Pa。');
   const z=flow=B.flux(section,+$('afDir').value,reference);
   Object.assign(section.f,z.values);
   set('afTitle',section.label+' · n = ['+xyz(z.normal)+'] · '+z.cells+T(' cells / ',' 个单元 / ')+z.pieces+T(' pieces',' 个原始片段')+
     (z.missing?T(' · Partial section only, missing cells ',' · 仅代表已覆盖区域，缺失单元 ')+z.missing:''));
   $('afNumbers').innerHTML=[
     [T('Area / m²','有效面积 / m²'),fmt(z.area,8)],[T('Net / kg·s⁻¹','净流量 kg/s'),fmt(z.net,8)],
     [T('Forward / kg·s⁻¹','正向 kg/s'),fmt(z.positive,8)],[T('Reverse magnitude','反向绝对值 kg/s'),fmt(z.negative,8)],
     [T('Reverse area','反向面积比'),fmt(100*z.reverseAreaFraction)+'%'],[T('Reverse / gross','反向流量占比'),z.reverseFlowRatio==null?'—':fmt(z.reverseFlowRatio*100)+'%'],
     [T('Recovery','总压恢复系数'),fmt(z.recovery,8)],[T('Total loss / Pa','总压损失 / Pa'),fmt(z.referenceLoss,8)]].map(t=>badge(...t)).join('');
   $('afRows').innerHTML=table([T('Quantity','物理量'),T('Area mean','面积加权平均'),T('Forward mass mean','正向质量流量加权'),T('Reverse mass mean','反向质量流量加权'),T('Area RMS deviation','面积加权标准差'),T('Uniformity','均匀性指数')],
    Object.entries(z.stats).map(([k,v])=>[k+' / '+(CFDPostData.meta[k]?.[2]||'1'),fmt(v.area,8),fmt(v.forward,8),fmt(v.reverse,8),fmt(v.rms,6),k==='speed'||k==='pt'?fmt(v.uniformity,8):'—']));
   $('afAudit').innerHTML='<p>'+T('Oriented flux uses Σρ(V·n)A. Forward and reverse means use separate absolute mass weights. A near-zero net flux is never the denominator. Reverse connected patches ',
     '有向流量取 Σρ(V·n)A。正反向分别以该方向质量流量的绝对值加权。反向连通片 ')+z.segments.length+' · '+T('Largest area ','最大面积 ')+fmt(z.segments[0]?.area)+' m²</p><p>'+
     T('Uniformity uses 1 − ΣA |φ − φ̄A| / (2 A |φ̄A|). Recovery uses forward total pressure divided by the reference. This quantity is only meaningful for a representative flow-through section.',
       '均匀性取 1 − ΣA |φ − φ̄A| / (2 A |φ̄A|)。恢复系数取正向质量加权总压除以基准总压。外流横截面的比值不能作为发动机进口或出口性能。')+'</p>'+
     '<p>'+T('Default reference is derived from static freestream pressure and Ma when available. A user-entered reference is absolute pressure.',
       '默认基准由远场静压和 Ma 等熵复算，手填值为绝对总压。')+' '+(refs.pt_infty?fmt(refs.pt_infty,9)+' Pa':'—')+'</p>';
 }
 function exportFlow(){
   if(!flow||section!==getPlane())throw Error('请重新计算当前截面。');
   const z=flow;
   csv('flux',[['source','step','plane','piece','cell','area_m2','nx','ny','nz','rho','normal_velocity','kg_s','reverse','pt_Pa','Tt_K','pt_ref_Pa'],
    ...section.ids.map((cell,i)=>[doc.identity,doc.step,section.label,i,cell,z.areas[i],...z.normal,section.f.density[i],
      z.values.vn[i],z.values.massflow[i],z.values.reverse[i],section.f.pt?.[i],section.f.tt?.[i],z.reference])]);
 }
 function runSep(){
   $('asNumbers').replaceChildren();$('asAreas').replaceChildren();patches=null;
   const k=+$('asGroup').value,s=patches=B.separation(wall,k<0?null:k,$('asThreshold').valueAsNumber);
   $('asNumbers').innerHTML=[[T('Candidate faces','候选面数'),s.count+' / '+s.n],[T('Patches','连通片'),s.regions.length],
     [T('Area / m²','候选面积 / m²'),fmt(s.area)],[T('Area fraction','面积比例'),fmt(s.fraction*100)+'%']].map(r=>badge(...r)).join('');
   $('asAreas').innerHTML=table([T('Patch','连通片'),T('Faces','原面数'),T('Area / m²','面积 m²'),T('Min Cf','最小 Cf'),T('Face ID','面号'),T('Position / m','坐标 m')],
      s.regions.slice(0,100).map((r,i)=>[i+1,r.count,fmt(r.area),fmt(r.peak),r.id,xyz(r.center)]));
 }
 function exportSep(){
   if(!patches)throw Error('缺少已核实的壁面剪切力。');
   csv('reversal',[['source','step','patch','face','group','native_offset','area_m2','Cf','tau_x','tau_y','tau_z','x_m','y_m','z_m','threshold'],
     ...patches.regions.flatMap((r,j)=>r.indices.map(i=>{
       const g=wall.groups[M.prepare(wall).groups[i]];
       return [doc.identity,doc.step,j+1,wall.ids[i],g[0],i-g[1],M.weight(wall,i),wall.f.cf[i],
               wall.f.tau_x[i],wall.f.tau_y[i],wall.f.tau_z[i],...M.center(wall,i),patches.limit];
     }))]);
 }
 function wire(){
   for(const el of host.querySelectorAll('[data-ac]'))el.onclick=()=>change(el.dataset.ac);
   const group=wall?.groups?.findIndex(g=>/机翼|主翼|(?:^|[^a-z])wing(?:$|[^a-z])/i.test(g[0]));
   if(group>=0)$('acGroup').value=String(group);
   stationList();
   $('acWhich').onchange=safe(()=>{if($('acWhich').value!=='other'){$('acY').value=$('acWhich').value;solve()}});
   $('acGroup').onchange=safe(()=>{stationList();solve()});
   $('acRun').onclick=safe(solve);$('acBatch').onclick=safe(batch);
   for(const k of ['acSampling','acSpan','acRise','acWidth'])$(k).onchange=safe(solve);
   $('acInvert').onchange=safe(draw);
   $('acOpen').onclick=()=>$('acFile').click();
   $('acFile').onchange=safe(async()=>{
     const files=Array.from($('acFile').files);$('acFile').value='';if(!files.length)return;
     if(files.length>16||files.some(f=>f.size>5*1024*1024)||files.reduce((s,f)=>s+f.size,0)>12*1024*1024)throw Error('请限定为每表 5 MiB、总计 12 MiB 和 16 份文件以内。');
     const next=[];for(const f of files)next.push({name:f.name,raw:await f.text()});
     if(!host.isConnected)return;
     batches.splice(0,batches.length,...next);
     $('acLot').innerHTML=next.map((x,j)=>named(j,x.name)).join('');$('acLot').disabled=next.length<2;
     $('acHeader').value='';importTunnel(next[0].raw,next[0].name);
   });
   $('acLot').onchange=safe(()=>{const t=batches[+$('acLot').value];$('acHeader').value='';importTunnel(t.raw,t.name)});
   $('acConfirm').onclick=safe(()=>{if(windFile)importTunnel(windFile,batches[+$('acLot').value]?.name||'data');else solve()});
   $('acGap').onchange=safe(solve);
   $('acMirror').onchange=safe(()=>{if(windFile)importTunnel(windFile,T('Local data','本地测孔'))});
   $('acDrop').onclick=safe(()=>{wind=null;windFile='';doc.tunnelSession={disabled:true};doc.pressureSummary=null;$('acCondition').hidden=true;solve()});
   $('acCurve').onclick=safe(exportCurve);$('acCompare').onclick=safe(exportTaps);$('acSummary').onclick=safe(exportSummary);
   $('acLocate').onclick=safe(()=>{if(profile)return showSection(profile)});
   $('afReference').value=refs.pt_infty||'';
   $('afCalc').onclick=safe(runFlux);$('afDir').onchange=safe(runFlux);$('afReference').onchange=safe(runFlux);
   $('afCSV').onclick=safe(exportFlow);
   $('afVelocity').onclick=safe(()=>{runFlux();showField('vn',false)});
   $('afReverse').onclick=safe(()=>{runFlux();showField('reverse',false)});
   $('asRun').onclick=safe(runSep);$('asGroup').onchange=safe(runSep);$('asThreshold').onchange=safe(runSep);
   $('asExport').onclick=safe(exportSep);
   $('asMap').onclick=safe(()=>{runSep();showField('cf',true,Number($('asGroup').value),patches.regions[0]?.index)});
   if(!wall?.f.cp)change('flux');else change('wing');
   if(doc.tunnelSession?.raw&&wall?.f.cp)safe(()=>{
      const e=doc.tunnelSession;$('acHeader').value=String(e.header||'').slice(0,500);$('acMirror').checked=e.mirror!==false;
      importTunnel(e.raw,String(e.name||'Saved data'));
   })();
   else if(!doc.tunnelSession?.disabled&&data.tunnelText&&wall?.f.cp)safe(()=>importTunnel(data.tunnelText,T('Attached tunnel file','随附风洞原件')))();
 }
 layout();wire();
 return {changed(){if(view==='flux'&&section!==getPlane())safe(runFlux)()},destroy(){wind=null;profile=null;values=[];rows=[];flow=null;patches=null}};
};
