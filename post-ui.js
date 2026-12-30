/* Chinese-first offline workbench. Surfaces, planes and all reports keep separate identities. */
'use strict';
window.CFDPostUI=function({T,esc,save,go,loadSample}){
 const $=id=>document.getElementById(id),host=$('post'),M=PostMath,Data=CFDPostData;
 const fmt=(v,n=6)=>Number.isFinite(v)?String(Number(v.toPrecision(n))):'—';
 const xyz=p=>p?p.map(v=>fmt(v,8)).join(', '):'—';
 const node=(k,v)=>{if($(k))$(k).textContent=v};
 const button=(id,en,zh,extra='')=>`<button id="${id}" type="button" ${extra}>${T(en,zh)}</button>`;
 const opt=(k,v)=>`<option value="${esc(k)}">${esc(v)}</option>`;
 const title=k=>Data.meta[k]?T(Data.meta[k][1],Data.meta[k][0]):k;
 const unit=k=>Data.meta[k]?.[2]||'';
 let doc=null,data=null,engine=null,current=null,variant='scene',field='cp',hidden=new Set(),chosen=new Set();
 let epoch=0,series=[],style={},scale=null,custom=null,active=null,clip=false,lastLine=[],roi=null,pip=null,version='';
 let flight=null,session=null;
 const native=!!window.chrome?.webview&&!!$('desktop');
 function layout(){
   host.innerHTML=`<div class="pp-top">
     <div><div class="overline">${T('Post-processing','三维后处理')}　/　CFDLens 0.4.0</div><h1 id="ppName"></h1><p id="ppIdentity"></p></div>
     <div class="pp-actions">${button('ppReview','Case','工况复核')}${button('ppSave','Save PNG','导出图片')}${button('ppCSV','Field CSV','导出原值','class="solid"')}</div>
   </div><div id="ppMsg" role="status" hidden></div>
   <div class="pp-empty panel" id="ppEmpty" hidden></div>
   <div id="ppRoot">
    <div id="flDock" class="panel"></div>
    <div class="pp-toolbar panel"><div id="ppModes" class="seg">
      ${button('ppScene','Overlay','三维叠加','data-mode="scene"')}${button('ppWall','Wall','三维壁面','data-mode="wall"')}${button('ppPlane','Plane','二维截面','data-mode="plane"')}
    </div>
    <label>${T('Field','物理量')}　<select id="ppField"></select></label>
    <div class="pp-actions">${button('ppGrad','3D derivatives','计算三维梯度','class="solid"')}${button('ppFit','Fit','适应窗口')}${button('ppAll','Full extent','全域')}</div></div>
    <div class="pp-work">
     <aside class="panel pp-side">
      <details open><summary>${T('Visible parts','可见部件')}</summary>
        <div id="ppParts"></div>
        <label>${T('Wall opacity','壁面不透明度')} <output id="ppAlphaText"></output></label>
        <input id="ppAlpha" aria-label="Opacity" type="range" min="0" max="100" value="100">
        <label class="pp-line">${T('Style','显示模式')}<select id="ppStyle">${opt('solid',T('Solid','实体着色'))+opt('edge',T('With edges','带边着色'))+opt('wire',T('Wireframe','网格线'))}</select></label>
      </details>
      <details open><summary>${T('Section stack','截面列表')}</summary><div id="ppPlanes"></div>
        <div id="ppSliceOptions" hidden>
        <label class="pp-check"><input id="ppNear" type="checkbox" checked>${T('Crop to field focus','叠加时仅显示近场')}</label>
        <label>${T('Plane opacity','截面不透明度')} <output id="ppSliceText">82%</output></label>
        <input type="range" id="ppSliceAlpha" aria-label="Section opacity" min="0" max="100" value="82">
        </div>
        <p class="pp-small">${T('Select one for 2D. Check several for 3D. Up to eight cuts share a continuous scale.','点击截面名称查二维，勾选多张在三维中叠加。最多 8 张共用同一色标。')}</p>
      </details>
      <details open><summary>${T('Cut and clip','取面与剖切')}</summary>
       <div class="pp-form"><select aria-label="Axis" id="ppAxis">${['x','y','z','n'].map(x=>opt(x,x==='n'?T('Oblique','斜切'):x.toUpperCase())).join('')}</select>
       <input id="ppPos" aria-label="Position in m" type="number" step="any" value="0"></div>
       <input id="ppSlidePos" aria-label="Clip position" type="range" min="-1" max="1" step="any" value="0">
       <label id="ppVecRow" hidden>n · X, Y, Z<input id="ppVec" value="1, 0, 1"></label>
       <p class="pp-small">${T('Signed position in m. Oblique planes use a unit normal.','位置单位 m。斜切为沿单位法向的有符号距离。')}</p>
       ${button('ppCut','Add section','新增真实截面','class="pp-wide solid"')}
       <label class="pp-check"><input id="ppClip" type="checkbox">${T('Clip wall','按此位置剖开壁面')}</label>
       <label class="pp-check"><input id="ppReverse" type="checkbox">${T('Reverse side','翻转保留侧')}</label>
      </details>
      <div id="ppResource"></div>
     </aside>
     <article class="panel pp-main">
      <div class="pp-camera"><div class="pp-actions">${[['front','Front','正视'],['back','Rear','后视'],['top','Top','俯视'],['bottom','Bottom','仰视'],['side','Left','左视'],['right','Right','右视'],['iso','Iso','等轴测']].map(t=>button('pp-'+t[0],t[1],t[2],'data-camera="'+t[0]+'"')).join('')}
       <select id="ppProjection" aria-label="Projection">${opt('ortho',T('Orthographic','正交'))+opt('perspective',T('Perspective','透视'))}</select></div>
        <div class="pp-actions">${button('ppZoomOut','−','−','aria-label="Zoom out"')}${button('ppZoomIn','+','+','aria-label="Zoom in"')}${button('ppLarge','Enlarge','放大视图')}</div></div>
      <div id="ppViewport">
       <canvas id="ppCanvas" tabindex="0" aria-label="CFD 3D"></canvas><canvas id="ppLabels"></canvas>
       <div id="ppStamp"></div><div id="ppBusy" hidden role="status"></div>
       <div id="flLabels" hidden></div>
       <div id="ppLegend"><b id="ppLegendTitle"></b><div id="ppRamp"></div><div class="pp-spread"><span id="ppLow"></span><span id="ppMid"></span><span id="ppHigh"></span></div></div>
      </div>
      <div id="ppUnder"></div><div id="ppProbe" aria-live="polite"></div>
      <div class="pp-foot"><span id="ppCount"></span><span id="ppRenderer"></span></div>
     </article>
     <aside class="panel pp-side pp-color">
      <details open><summary>${T('Shared scale','统一色标')}</summary>
       <div class="seg">${button('ppAuto','Auto','自动')}${button('ppManual','Manual','手动')}</div>
       <div class="pp-two"><label>${T('Minimum','最小值')}<input type="number" step="any" id="ppMin"></label><label>${T('Maximum','最大值')}<input type="number" step="any" id="ppMax"></label></div>
       <div class="pp-two">${button('ppApply','Apply','应用范围')+button('ppMachRange','Ma 0–1.5','Ma 0–1.5')}</div>
       <label class="pp-line">${T('Palette','配色')}<select id="ppPalette">${opt('thermal',T('Spectrum','光谱'))+opt('diverge',T('Diverging','蓝白红'))+opt('teal',T('Ocean','青蓝'))}</select></label>
       <label class="pp-line">${T('Bands · 0 smooth','色阶 · 0 为连续')}<input id="ppBands" type="number" min="0" max="256" step="1" value="0"></label>
       <label class="pp-line">${T('Coloring','填色')}<select id="ppFill">${opt('cell',T('Cell / face','单元原值'))+opt('smooth',T('Continuous','连续填色'))}</select></label>
       <label class="pp-check"><input type="checkbox" id="ppIso">${T('Isolines','叠加等值线')}</label>
       <label class="pp-check"><input type="checkbox" id="ppSonic">${T('Ma = 1 sonic line','Ma = 1 声速线')}</label>
       ${button('ppLineCSV','Line CSV','导出等值线','class="pp-wide"')}
       <p class="pp-small" id="ppLineNote"></p>
      </details>
      <details open><summary>${T('Physical extrema','原始极值')}</summary>
       <div id="ppExtrema"></div><p class="pp-small" id="ppClipped"></p>
      </details>
     </aside>
    </div>
    <div class="panel pp-summary"><h2>${T('Field evidence','字段来源与适用范围')}</h2>
      <div id="ppOrigin"></div><div id="ppForces"></div>
      <details><summary>${T('Available and missing quantities','已读取、派生和缺失字段')}</summary><div id="ppInventory"></div></details>
      <details id="ppNative"><summary>${T('Optional STAR field export','可选 STAR 原生场对照')}</summary>
       <p>${T('Choose either a wall or a single plane. Export the matching template. Populate by independently verified storage keys and retain the units. Do not use row order or nearest coordinates.',
         '切换到三维壁面或单个二维截面，下载当前模板。按原始存储键关联导出值，保留 SI 单位。不要按行号或最近坐标拼接。')}</p>
       <div class="pp-actions"><select id="ppVariable" aria-label="External field"></select>${button('ppTemplate','Create template','导出索引模板')}${button('ppExternal','Import CSV','读取对照 CSV')}</div>
       <input type="file" id="ppNativeFile" accept=".csv,text/csv" hidden>
       <p id="ppImportNote">${T('Optional local comparisons do not change the original case.','导入值仅用于当前会话的显示和对照，不会覆盖原始量或改写存档。')}</p>
      </details>
    </div>
    <div id="ppModules"></div>
   </div>`;
   engine=new CFDView.View($('ppCanvas'),$('ppLabels'),readout);
   new ResizeObserver(()=>{if(!host.hidden)engine.resize()}).observe($('ppViewport'));
   bind();
 }
 function warn(msg='',good=false){
   $('ppMsg').hidden=!msg;$('ppMsg').classList.toggle('pp-good',good);
   node('ppMsg',msg);
 }
 function busy(msg){$('ppBusy').hidden=!msg;node('ppBusy',msg||'')}
 function groups(){
   const w=data.wall;
   $('ppParts').innerHTML=w?w.groups.map((g,i)=>`<label class="pp-check"><input type="checkbox" data-part="${i}" ${hidden.has(i)?'':'checked'}><span>${esc(g[0])}<small>${g[2].toLocaleString('en-US')} ${T('faces','面')}</small></span></label>`).join(''):
      `<p class="pp-small">${esc(data.notes?.wall||T('No saved walls','未取得可核实的三维壁面'))}</p>`;
   for(const el of host.querySelectorAll('[data-part]'))el.onchange=()=>{
     const i=Number(el.dataset.part);el.checked?hidden.delete(i):hidden.add(i);
     if(variant==='plane'&&el.checked)variant='scene';refresh(true);
   };
   $('ppWall').disabled=!w;$('ppPlane').disabled=!data.planes.length;
   $('ppCut').disabled=!!doc.planarSource||!native||!doc.run||!doc.identity;
   $('ppGrad').hidden=!!doc.planarSource||!native||!doc.run||!data.planes.length||doc.originalKind!=='STAR-CCM+';
   if(!native)$('ppCut').title=T('New SIM cuts require the desktop app.','新取面请在桌面版中打开原始 SIM。');
 }
 function position(g){
   if(!g||g.lazy)return;
   $('ppAxis').value=g.axis;$('ppPos').value=String(g.pos);
   $('ppVecRow').hidden=g.axis!=='n';if(g.axis==='n')$('ppVec').value=g.normal.join(', ');
   slideRange();
 }
 function slideRange(){
   const s=$('ppSlidePos');
   try{
      const n=clipping().normal,pts=data.wall?.v||[];
      if(!pts.length){s.hidden=true;return}
      let a=Infinity,b=-Infinity;
      for(const t of pts){const q=M.dot(t,n);a=Math.min(a,q);b=Math.max(b,q)}
      s.hidden=!(b>a);s.min=a;s.max=b;s.value=$('ppPos').value;
   }catch{s.hidden=true}
 }
 function list(){
   $('ppPlanes').innerHTML=data.planes.length?data.planes.map((g,i)=>`<div class="pp-plane"><input type="checkbox" data-stack="${i}" aria-label="${esc(g.label)}" ${chosen.has(g.key)?'checked':''}><button data-plane="${i}" aria-pressed="${g.key===current}">${esc(g.label)}</button></div>`).join(''):`<p class="pp-small">${esc(data.notes?.plane||'—')}</p>`;
   const select=async(i,on,solo)=>{
     const g=data.planes[i];if(!g)return;
     if(on)chosen.add(g.key);else chosen.delete(g.key);
     if(solo||on)current=g.key;
     variant=solo?'plane':'scene';await refresh(true);if(on)position(data.planes[i]);
   };
   for(const x of host.querySelectorAll('[data-stack]'))x.onchange=()=>select(+x.dataset.stack,x.checked,false);
   for(const x of host.querySelectorAll('[data-plane]'))x.onclick=()=>select(+x.dataset.plane,true,true);
 }
 function clipping(){
   const axis=$('ppAxis').value,val=$('ppPos').valueAsNumber;
   const n=axis==='n'?$('ppVec').value.trim().split(/[\s,，]+/).map(Number):['x','y','z'].map(k=>+(k===axis));
   if(!Number.isFinite(val)||n.length!==3||!n.every(Number.isFinite)||M.mag(n)<1e-14)throw Error(T('Enter a position and a non-zero normal','请填写有效坐标和非零法向量'));
   return {axis,coord:val,normal:M.unit(n)};
 }
 function activePlane(){return data.planes.find(x=>x.key===current)||data.planes[0]}
 function chooseKey(keys){
   let k=field;
   if(!keys.includes(k))k=(variant==='wall'?['cp','pressure','yplus']:['mach','cp','speed','pressure']).find(x=>keys.includes(x))||keys[0];
   if(field!==k){custom=null;field=k}
   $('ppField').innerHTML=keys.map(k=>opt(k,title(k)+'  '+(unit(k)==='1'?'':' · '+unit(k)))).join('');
   $('ppField').value=field;
 }
 function readout(v){
   active=v;
   if(!v){node('ppProbe',T('Drag to orbit, Shift-drag to pan. Click for a native value.','拖动旋转，Shift 拖动平移，滚轮缩放。点击读取原面或原单元值。'));return}
   const {g,i}=v,p=g.extra,j=g.wall?M.prepare(g).groups[i]:null;
   const rows=[[T('Clicked XYZ / m','点击位置 XYZ / m'),xyz(v.xyz)],
    [T('Discrete value','离散值')+' · '+title(v.key||field),fmt(g.f[v.key||field]?.[i],10)+' '+unit(v.key||field)]];
   if(g.wall){
      rows.push([T('Boundary','边界'),g.groups[j][0]+' · #'+(p?.groups?.[j]?.boundary??'—')],[T('Native offset','边界原面偏移'),i-g.groups[j][1]],
      [T('Owner','相邻体单元'),p?.owners?.[i]??'—'],[T('Normal','原面法向'),xyz(p?.normals?.[i])],[T('Area / m²','面积 / m²'),fmt(M.weight(g,i),9)]);
      if(g.f.tau_x)rows.push(['τw / Pa',xyz(['tau_x','tau_y','tau_z'].map(k=>g.f[k][i]))]);
      if(g.f.prism_stop)rows.push(['Y⁺',fmt(g.f.yplus?.[i])],['N',fmt(g.f.prism_n?.[i])],['h₁ / μm',fmt((g.f.prism_h?.[i]??NaN)*1e6)],
         ['H / mm',fmt((g.f.prism_H?.[i]??NaN)*1000)],[T('Trace status','柱列状态'),g.f.prism_stop[i]]);
   }else{
       if(p?.centers?.[i])rows.push([T('Volume centroid','体心 XYZ / m'),xyz(p.centers[i])]);
      rows.push([T('Piece area','片段面积 / m²'),fmt(M.weight(g,i),9)],['n',xyz(g.normal)]);
      if(p?.neighbours)rows.push([T('3D neighbours','三维邻居'),p.neighbours[i]]);
   }
   $('ppProbe').innerHTML=`<b>${g.wall?T('Face','面'):T('Cell','体单元')} #${g.ids[i]} · ${esc(g.region||'')} #${esc(g.regionId||'—')}</b>${rows.map(([k,x])=>`<span>${esc(k)} <b>${esc(x)}</b></span>`).join('')}`;
 }
 function origin(){
   const r=data.references||{},w=data.wall?.extra,s=activePlane()?.extra;
   const list=series.filter(t=>t.g.f[field]).map(t=>t.g);
   const derived=list.some(g=>g.metadata?.[field]?.derived);
   const description=list.find(g=>g.metadata?.[field]?.definition)?.metadata[field].definition||Data.meta[field]?.[3]||'';
   const rendered=series.reduce((n,t)=>n+M.prepare(t.g).lost.length,0);
   const excluded=series.reduce((n,t)=>n+(t.g.excluded||0),0);
   const sample=list.some(g=>g.preview);
   const details=[(sample?T('Example','样例'):field.startsWith('external_')?T('Imported CSV','用户导出表'):derived?T('Derived','派生场'):T('Saved','原生存档'))+' · '+title(field)+' / '+unit(field)+'　'+description];
   if(r.q)details.push(`ρref = ${fmt(r.rho,10)} kg/m³　Vref = ${fmt(r.speed,10)} m/s　qref = ${fmt(r.q,10)} Pa　p∞,g = ${fmt(r.Pg,10)} Pa　pref,abs = ${fmt(r.Pref,10)} Pa`);
   if(r.gamma)details.push(`γ = ${fmt(r.gamma,9)}　R = ${fmt(r.R,9)} J/(kg·K)　Ma = ${fmt(r.Ma)}　Re = ${fmt(r.Re,8)}　αXZ = ${fmt(r.flow_angle_xz,8)}°`);
   if(w)details.push(T('Native offsets are zero based within a boundary. A local face number is not a Prostar ID. Normals point out of the fluid.',
     '原生偏移从每个边界的 0 开始。记录内局部面号与 Prostar 原生 ID 分开，法向从流体指向壁面。')+'　'+w.count+' / '+fmt(w.area,9)+' m²');
   if(s?.stats)details.push(T('Cell-centred 3D least squares over shared faces. Insufficient rank remains blank. Severe skewness and discontinuities can bias values.',
     '当前保存截面采用三维共享面加权最小二乘。秩不足处留空，畸变和激波间断附近误差可能放大。')+
     '　'+s.stats.selected+' '+T('cells','格')+' · '+s.stats.missing+' '+T('unavailable','缺失')+' · '+fmt(s.stats.elapsed,4)+' s · '+s.stats.peakMiB+' MiB');
   if(excluded||rendered)details.push(T('Excluded volume cells / hidden degenerate polygons','截面排除的体单元 / 未绘制的退化面')+'　'+excluded+' / '+rendered);
   if(w?.forceReason)details.push(w.forceReason);
   if(doc.planeOrigin)details.push(T('Restored from a verified matching section.','本次截面来自同一存档摘要、区域及保存步的已核实历史。'));
   $('ppOrigin').innerHTML=details.map(v=>'<p>'+esc(v)+'</p>').join('');
   $('ppForces').innerHTML=w?.checks?.length?`<div class="pp-scroll"><table><thead><tr>${['STAR',T('Monitor','监视器末值'),T('Face integral','原面复积分'),T('Absolute error','绝对误差'),T('Check','核对')].map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${w.checks.map(x=>`<tr><td>${esc(x.key.toUpperCase())} · #${esc(x.report)}</td><td>${fmt(x.native,11)}</td><td>${fmt(x.recomputed,11)}</td><td>${fmt(x.absError)}</td><td>${x.passed?'≤ 1e−7':T('Review','需复核')}</td></tr>`).join('')}</tbody></table></div>`:'';
   const rows=[];
   for(const g of [data.wall,activePlane()].filter(g=>g&&!g.lazy)){
     const source=g.wall?T('Wall','壁面'):g.label;
     const need=g.wall?['pressure','cp','p_abs','shear','tau_x','tau_y','tau_z','cf','yplus','lift_density','drag_density']:
        ['pressure','cp','p_abs','temperature','mach','pt','tt','density','u','v','w','tke','entropy',...Data.more,...Data.gradientNames];
     for(const k of new Set([...need,...Object.keys(g.f)])){
        const info=g.metadata?.[k],why=['tke','omega'].includes(k)?T('Requires a saved two-equation field. SA does not solve k or omega.','需有真实求解并保存的两方程场。SA 不求解 k 或 ω。'):
          k==='entropy'?T('No entropy datum. Use Δs or export specific entropy.','缺少比熵零点。可查看相对来流熵增或导出原生比熵。'):
          ['pt','pt_gauge','pt_recovery','pt_loss','tt','delta_s'].includes(k)?T('Verify static pressure datum, constant heat capacity and inertial frame. Export native total properties for other gas laws.','核实绝压基准、定比热和参考系。变比热或真实气体需导出原生总量。'):
          Data.more.includes(k)?data.notes?.extra||T('Export the matching native cell values and references for this step.','请从同一保存步导出对应的单元场及物性参考量。'):
          Data.gradientNames.includes(k)?data.notes?.stencil||'缺少已核实的三维邻接或对应原始字段':
          g.wall?w?.forceReason||data.notes?.wall||'缺少完整同范围原始面量或载荷复核':'缺少可信的静态原量、气体模型或参考量';
        rows.push([source,title(k)+(Data.meta[k]?' / '+T(Data.meta[k][0],Data.meta[k][1]):''),unit(k),g.f[k]?info?.external?T('Imported','导入'):info?.derived?T('Derived','派生'):g.preview?T('Sample','示例'):T('Saved','存档'):T('Unavailable','不可用'),
          !g.f[k]?why:info?.definition||Data.meta[k]?.[3]||'']);
     }
   }
   $('ppInventory').innerHTML=`<div class="pp-scroll"><table><tbody>${rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
 }
 function legend(){
   const {lo,hi,info}=scale;
   const colors=CFDView.palettes[style.palette];
   const k=style.levels||48,steps=[];
   for(let i=0;i<k;i++){
     const x=CFDView.ramp(colors,i/(k-1),style.levels);
     const color='rgb('+x.join(',')+')';
     if(style.levels)steps.push(color+' '+100*Math.max(0,(i-.5)/(k-1))+'%',color+' '+100*Math.min(1,(i+.5)/(k-1))+'%');
     else steps.push(color);
   }
   $('ppRamp').style.background='linear-gradient(90deg,'+steps.join(',')+')';
   node('ppLegendTitle',title(field)+' · '+unit(field));
   node('ppLow',fmt(lo));node('ppMid',fmt(.5*(lo+hi)));node('ppHigh',fmt(hi));
   $('ppMin').value=String(lo);$('ppMax').value=String(hi);
   $('ppAuto').setAttribute('aria-pressed',String(!custom));$('ppManual').setAttribute('aria-pressed',String(!!custom));
   $('ppMachRange').hidden=!series.some(t=>t.g.f.mach);
   $('ppSonic').disabled=!series.some(t=>t.g.f.mach);
   $('ppLineCSV').disabled=!lastLine.length;
   node('ppLineNote',T('Shared-vertex area interpolation for display only. Segments','同组共享顶点按原面积加权，仅作显示。线段')+' '+lastLine.length+
     ($('ppSonic').checked?' · Ma=1 × '+lastLine.filter(x=>x.sonic).length:''));
   const stats=info.flatMap(t=>[t.s.min,t.s.max].filter(Boolean).map(x=>({...x,g:t.g})));
   const extremes=[stats.reduce((x,z)=>x.value<z.value?x:z),stats.reduce((x,z)=>x.value>z.value?x:z)];
   $('ppExtrema').innerHTML=extremes.map((p,i)=>`<button data-extreme="${i}"><small>${i?T('Max','最大值'):T('Min','最小值')}　${p.g.wall?T('Wall','壁面'):esc(p.g.label)}</small><b>${fmt(p.value,9)}</b><small>#${p.id}　${xyz(p.xyz)} m</small></button>`).join('');
   for(const b of host.querySelectorAll('[data-extreme]'))b.onclick=()=>{const x=extremes[+b.dataset.extreme];engine.focus(x.g,x.index)};
   const total=info.reduce((s,v)=>s+v.s.total,0),masked=info.reduce((s,v)=>s+v.s.masked,0);
   node('ppClipped',T('Below / above','低限 / 高限外')+'　'+scale.below+' / '+scale.above+'　·　'+T('Missing','缺失')+' '+masked);
   node('ppStamp',T('Step ','保存步 ')+(doc.step??'—')+' · '+info.map(t=>t.g.wall?T('Wall','壁面'):t.g.label).join(' / '));
   node('ppCount',T('Original samples','原始样本')+' '+total.toLocaleString('en-US')+'　·　'+T('Clipped','限色')+' '+(scale.below+scale.above));
   node('ppRenderer',engine.gl?'WebGL 2 · GPU API':'Canvas · CPU');
   const muted=series.filter(x=>!x.g.f[field]).map(x=>x.g.wall?T('Wall','壁面'):x.g.label);
   node('ppUnder',(muted.length?T('Gray context only','灰色仅为几何参照')+' · '+muted.join(' / ')+'　':'')+
      (variant==='plane'?T('Pan · wheel zoom · select cell','拖动平移 · 滚轮缩放 · 单击取值'):T('Rotate · Shift + drag to pan · wheel zoom','拖动旋转 · Shift 拖动平移 · 滚轮缩放'))+
      (clip?T(' · clipping affects visibility only',' · 剖切只改变可见范围，统计仍按完整字段'):''));
 }
 function update(reset=false){
   if(!series.length)return;
   const chosenField=$('ppField').value;
   if(field!==chosenField){custom=null;field=chosenField}
   const useOwn=variant==='scene'&&flight?.ck('Independent')&&(flight.val('WallField')!==field||!flight.ck('Share'));
   const primary=useOwn&&series.some(q=>!q.g.wall&&q.g.f[field])?series.filter(t=>!t.g.wall):series;
   const computed=M.range(primary,field,custom);
   if(!computed)throw Error('没有可用的原始场值。');
   scale=computed;
   const levels=$('ppBands').valueAsNumber;
   if(!Number.isInteger(levels)||levels===1||levels<0||levels>256)throw Error('色阶请输入 0 或 2 至 256 的整数。');
   let plane=null;clip=$('ppClip').checked;
   if(clip){const r=clipping(),a=$('ppReverse').checked?-1:1;plane=[...M.mul(r.normal,a),r.coord*a]}
   style={field,levels,palette:$('ppPalette').value,smooth:$('ppFill').value==='smooth',lo:scale.lo,hi:scale.hi,
     opacity:$('ppAlpha').valueAsNumber/100,style:$('ppStyle').value,flat:variant==='plane',clip:plane,
     crop:variant==='scene'&&$('ppNear').checked,sliceOpacity:variant==='scene'?$('ppSliceAlpha').valueAsNumber/100:1};
   const extras=flight?.overlays(series,style,variant);
   lastLine=[];
   for(const t of series){
     if(($('ppIso').checked||extras?.isoline)&&t.g.f[t.field||field]){
        const interval=t.scale||scale;
        const steps=Array.from({length:Math.min(24,levels||11)},(_,i)=>interval.lo+(i+1)*(interval.hi-interval.lo)/(Math.min(24,levels||11)+1));
        for(const line of M.isolines(t.g,t.field||field,steps,t.enabled))lastLine.push({...line,g:t.g,layer:t.g.key,colourKey:t.field||field,color:extras?.isoline?extras.lineRGB:[26,46,66],alpha:extras?.isoline?extras.lineOpacity:1,wall:t.g.wall});
     }
     if($('ppSonic').checked&&t.g.f.mach){
        for(const line of M.isolines(t.g,'mach',[1],t.enabled))lastLine.push({...line,g:t.g,layer:t.g.key,color:[255,248,254],sonic:true,wall:false});
     }
   }
   const displayLines=lastLine.slice();
   if(roi&&variant!=='plane'&&field==='cp'&&series.some(t=>t.g===data.wall)){
     for(let j=0;j<roi.points.length;j++){
       const a=roi.points[j],b=roi.points[(j+1)%roi.points.length];
       displayLines.push({layer:'wing',color:[245,38,128],p:[[a.x,roi.y,a.z],[b.x,roi.y,b.z]],g:data.wall,wall:true});
     }
   }
   engine.perspective=$('ppProjection').value==='perspective';$('ppProjection').disabled=variant==='plane';
   engine.resize();engine.display(series,style,displayLines);
   if(reset)engine.orient(variant==='plane'?'plane':'iso');
   readout(null);legend();origin();warn(data.errors?.join(' · ')||'');
   if(pip)pip.changed?.();
 }
 function guarded(fn){return (...a)=>{try{return fn(...a)}catch(e){warn(e.message)}}}
 async function refresh(reset=false){
   const id=++epoch;
   busy(T('Checking field layers…','正在核对原始面与截面…'));
   try{
    const previous=chosen;
    const layers=[];
    if(variant!=='wall'){
      for(let i=0;i<data.planes.length;i++){
        let p=data.planes[i];
        if(variant==='plane'?p.key!==current:!previous.has(p.key))continue;
        if(p.lazy){const g=await p.load();if(epoch!==id)return;p=data.planes[i]=g}
        layers.push({g:p});
      }
    }
    if(variant!=='plane'&&data.wall&&hidden.size<data.wall.groups.length){
      const g=data.wall,m=M.prepare(g),skip=new Set(hidden);
      layers.push({g,enabled:skip.size?i=>!skip.has(m.groups[i]):undefined});
    }
    for(const b of host.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===variant));
    for(const b of host.querySelectorAll('[data-camera]'))b.disabled=variant==='plane';
    data.dropDerived?.(new Set([current,...layers.map(t=>t.g.key)]));
    series=layers;list();$('ppSliceOptions').hidden=variant!=='scene';
    if(!layers.length){engine.clear();engine.canvas.width=engine.canvas.width;engine.overlay.width=engine.overlay.width;
      warn(T('Select a wall or section.','请至少选择一个部件或截面。'));return}
    const keys=Array.from(new Set(layers.flatMap(t=>Object.keys(t.g.f))));
    chooseKey(keys);
    update(reset);
   }catch(e){warn(e.message)}
   finally{if(id===epoch)busy('')}
 }
 function csv(name,rows){
    const cell=x=>{
      if(x==null||typeof x==='number'&&!Number.isFinite(x))return '';
      if(typeof x==='number')return String(x);
      const text=String(x);
      return '"'+(/^\s*[=+\-@]/.test(text)?"'":'')+text.replaceAll('"','""')+'"';
    };
    save('\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n','CFDLens-'+name+'.csv','text/csv');
 }
 function exportData(){
   const keys=Array.from(new Set(series.flatMap(t=>Object.keys(t.g.f))));
   const rows=[['source_sha256','step','location','plane','region_id','boundary','boundary_id','native_offset','id_kind','original_id','piece_index',
    'x_m','y_m','z_m','nx','ny','nz','area_m2','owner',...keys.map(k=>k+' ['+unit(k)+']')]];
   for(const t of series){
      const g=t.g,mesh=M.prepare(g);
      for(let i=0;i<g.p.length;i++){
         if(!selected(t,i))continue;
         const group=g.wall?mesh.groups[i]:null,patch=g.groups?.[group];
         const coords=M.center(g,i),normal=g.wall?g.extra?.normals?.[i]:g.normal;
         rows.push([doc.identity,doc.step,g.wall?'face':'section',g.label,g.regionId,patch?.[0],g.extra?.groups?.[group]?.boundary,
           patch?i-patch[1]:null,g.kind,g.ids[i],i,...(coords||[null,null,null]),...(normal||[null,null,null]),
           M.weight(g,i),g.extra?.owners?.[i],...keys.map(k=>g.f[k]?.[i])]);
      }
   }
   csv('original-fields',rows);
 }
 function selected(t,i){return !t.enabled||t.enabled(i)}
 function exportLines(){
   csv('isolines',[['source_sha256','step','layer','value_field','level','original_id','start_x','start_y','start_z','end_x','end_y','end_z','method'],
     ...lastLine.map(x=>[doc.identity,doc.step,x.layer,x.sonic?'mach':x.colourKey||field,x.level,x.id,...x.p[0],...x.p[1],'weighted_vertices'])]);
 }
 function png(){
   if(!scale||!series.length)return;
   engine.paint();
   const image=document.createElement('canvas'),w=image.width=engine.w,h=image.height=engine.h+142;
   const ctx=image.getContext('2d');ctx.fillStyle='#f3f8fa';ctx.fillRect(0,0,w,h);
   ctx.drawImage(engine.canvas,0,64);ctx.drawImage(engine.overlay,0,64);
   ctx.fillStyle='#143249';ctx.font='600 19px Segoe UI, Microsoft YaHei';
   ctx.fillText('CFDLens   /   '+title(field)+'  ['+unit(field)+']   ·   '+$('ppStamp').textContent,20,26,w-40);
   ctx.font='14px Segoe UI, Microsoft YaHei';ctx.fillText(doc.name+'   ·   '+$('ppCount').textContent,20,51,w-40);
   for(let j=0;j<w-40;j++){
     const rgb=CFDView.ramp(CFDView.palettes[style.palette],j/(w-41),style.levels);
     ctx.fillStyle='rgb('+rgb.join(',')+')';ctx.fillRect(j+20,h-70,1,11);
   }
   ctx.fillStyle='#143249';ctx.fillText(fmt(scale.lo),20,h-39);ctx.textAlign='right';ctx.fillText(fmt(scale.hi),w-20,h-39);
   ctx.textAlign='center';ctx.fillText(T('Physical range','实际范围')+' '+fmt(scale.min)+' — '+fmt(scale.max),w/2,h-39,w-160);
   ctx.textAlign='left';ctx.font='12px Consolas';ctx.fillText((doc.identity||'')+(lastLine.some(t=>t.sonic)?'  |  Ma = 1 · interpolated':'  |  '+(style.smooth?'smooth display':'original discrete values')),20,h-14,w-40);
   image.toBlob(b=>{if(b)save(b,'CFDLens-'+field+'.png','image/png')},'image/png');
 }
 function dispatch(operation,args={}){
    if(!native||!doc.run)return warn(T('Open the source in Desktop first.','请在桌面版打开原存档。'));
    document.dispatchEvent(new CustomEvent('cfdlens:post',{detail:{operation,id:doc.run,...args}}));
 }
 async function showField(key,wall,group=-1,index){
   field=key;variant=wall?'wall':'plane';custom=null;roi=null;hidden.clear();
   if(wall&&group>=0)for(let j=0;j<data.wall.groups.length;j++)if(j!==group)hidden.add(j);
   $('ppClip').checked=false;$('ppAlpha').value=100;node('ppAlphaText','100%');
   groups();await refresh(true);
   if(index!=null)engine.focus(wall?data.wall:activePlane(),index);
   $('ppViewport').scrollIntoView({block:'center'});
 }
 async function showSection(z){
   await showField('cp',true,z.group);
   roi=z;
   $('ppAxis').value='y';$('ppPos').value=String(z.y);$('ppVecRow').hidden=true;
   update();engine.orient('top');
   node('ppUnder',T('Original wing intersection','机翼交线')+' · Y = '+z.y+' m · '+T('Use Add section for a new volume cut.','点「新增真实截面」可在相同位置读取体网格。'));
 }
 function bind(){
   $('ppProjection').onchange=()=>{engine.perspective=$('ppProjection').value==='perspective';engine.request()};
   $('ppReview').onclick=()=>go('overview');
   for(const b of host.querySelectorAll('[data-mode]'))b.onclick=()=>{
      variant=b.dataset.mode;if(variant==='wall'&&hidden.size===data.wall.groups.length){hidden.clear();groups()}
      if(variant==='scene'&&!chosen.size&&activePlane())chosen.add(activePlane().key);
      if(variant==='plane'&&!current)current=activePlane()?.key;
      if(variant==='plane'&&activePlane()?.f?.mach){field='mach';custom=null}
      if(variant==='wall'&&data.wall?.f?.cp){field='cp';custom=null}
      refresh(true);
   };
   for(const b of host.querySelectorAll('[data-camera]'))b.onclick=()=>engine.orient(b.dataset.camera);
   for(const id of ['ppPalette','ppBands','ppStyle','ppFill','ppIso','ppSonic','ppField','ppClip','ppReverse'])$(id).onchange=guarded(()=>update());
   $('ppAlpha').oninput=()=>{node('ppAlphaText',$('ppAlpha').value+'%');style.opacity=$('ppAlpha').valueAsNumber/100;engine.request()};
   $('ppNear').onchange=guarded(()=>update());
   $('ppSliceAlpha').oninput=()=>{node('ppSliceText',$('ppSliceAlpha').value+'%');style.sliceOpacity=$('ppSliceAlpha').valueAsNumber/100;engine.request()};
   $('ppFit').onclick=()=>engine.fit();$('ppAll').onclick=()=>{
     if(variant==='scene'&&$('ppNear').checked){$('ppNear').checked=false;guarded(update)()}
     engine.fit(true);
   };
   $('ppZoomIn').onclick=()=>engine.zoom(1.25);$('ppZoomOut').onclick=()=>engine.zoom(.8);
   $('ppLarge').onclick=()=>{const large=$('ppRoot').classList.toggle('pp-large');node('ppLarge',large?T('Restore','还原布局'):T('Enlarge','放大视图'))};
   $('ppAuto').onclick=guarded(()=>{custom=null;update()});
   $('ppManual').onclick=()=>{$('ppMin').focus();$('ppMin').select()};
   $('ppApply').onclick=guarded(()=>{
      const lo=$('ppMin').valueAsNumber,hi=$('ppMax').valueAsNumber;
      if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo>=hi)throw Error(T('Enter finite increasing limits','请输入有效范围，最小值须小于最大值。'));
      custom=[lo,hi];update();
   });
   $('ppMachRange').onclick=guarded(()=>{$('ppField').value=field='mach';custom=[0,1.5];update()});
   $('ppAxis').onchange=()=>{$('ppVecRow').hidden=$('ppAxis').value!=='n';slideRange();if(clip)guarded(update)()};
   for(const x of ['ppPos','ppVec'])$(x).onchange=()=>{slideRange();if(clip)guarded(update)()};
   $('ppSlidePos').oninput=guarded(()=>{
     $('ppPos').value=$('ppSlidePos').value;$('ppClip').checked=true;clip=true;
     const r=clipping(),s=$('ppReverse').checked?-1:1;
     style.clip=[...M.mul(r.normal,s),r.coord*s];engine.request();
     node('ppUnder',T('Clip preview only. Use Add section for actual CFD values.','几何剖切预览。点「新增真实截面」才会读取该位置的新场值。'));
   });
   $('ppCut').onclick=guarded(()=>{
     const t=clipping();dispatch('cut',{axis:t.axis,coord:String(t.coord),normal:t.normal.join(',')});
   });
   $('ppGrad').onclick=()=>{
     if(current!==data.planes[0]?.key)return warn(T('Calculate derivatives on the current cut. Open the desired cut in History first.',
        '梯度按当前记录的截面计算。请先在历史中打开目标截面，或用该坐标重新取面。'));
     dispatch('gradients');
   };
   $('ppSave').onclick=guarded(()=>flight?flight.exporter.exportImage('png'):png());$('ppCSV').onclick=guarded(exportData);$('ppLineCSV').onclick=guarded(exportLines);
   const module=window.CFDAeroCore;
   $('ppVariable').innerHTML=Object.keys(module.imports).map(k=>opt(k,title(k)+' / '+unit(k))).join('');
   const target=()=>{
     if(variant==='scene'||series.length!==1)throw Error('请先单独选择三维壁面或一个截面。');
     return series[0].g;
   };
   $('ppTemplate').onclick=guarded(()=>{
      const g=target(),key=$('ppVariable').value;
      csv('STAR-'+key,module.sidecarTemplate(g,key));
      node('ppImportNote',T('Use only native IDs verified against this exact source.','模板覆盖本层全部原始实体，不受可见部件与色标影响。请按同档存储键匹配，不可使用重编号网格。'));
   });
   $('ppExternal').onclick=()=>$('ppNativeFile').click();
   $('ppNativeFile').onchange=async()=>{
     const f=$('ppNativeFile').files[0];$('ppNativeFile').value='';if(!f)return;
     try{
       if(f.size>20*1048576)throw Error('对照文件超过 20 MiB。');
       const g=target(),text=await f.text();
       if(target()!==g)throw Error('导入期间选择已变化。');
       const result=module.sidecar(g,text),key='external_'+result.key;
       Data.meta[key]=['对照表 · '+Data.meta[result.key][0],'CSV · '+Data.meta[result.key][1],Data.meta[result.key][2],'独立导出表 · '+f.name];
       g.f[key]=result.values;g.smooth=null;g.metadata[key]={external:true,definition:'外部 CSV '+f.name+' · 仅核对存储标识、单位和完整性，未认证导出来源'};
       field=key;custom=null;
       const e=result.errors;
       await refresh(false);
       node('ppImportNote',f.name+' · '+result.count+' '+T('unique records','条已匹配')+' · MAE '+fmt(e.mae)+' · RMSE '+fmt(e.rmse)+' · max |Δ| '+fmt(e.max));
     }catch(e){node('ppImportNote',T('Import rejected · ','未载入 · ')+e.message)}
   };
 }
 function mount(){
   if(!engine){
      layout();
      if(native){
         $('ppResource').innerHTML=button('ppClear','Clear 3D cache','清理体心缓存','class="pp-wide"');
         $('ppClear').onclick=()=>dispatch('cache');
      }
   }
 }
 async function show(input){
    mount();
    const other=doc!==input,old=doc;doc=input;
    const id=++epoch;
    const before=old?.identity&&old.identity===doc.identity&&doc.step===old.step;
    const n=doc.name||doc.family;
    node('ppName',n);node('ppIdentity',[(doc.mach!=null?'Ma '+fmt(doc.mach):''),doc.cells&&doc.cells.toLocaleString('en-US')+T(' cells',' 单元'),
      doc.step!=null&&T('Step ','保存步 ')+doc.step,doc.identity?.slice(0,12)].filter(Boolean).join(' · '));
    if(!doc.post){
      const all={wall:null,planes:[],errors:[],notes:{},references:{}};
      for(const k of ['wall','cut']){
         const slot=doc.cache?.[k]||(doc.maps?.[k]?await loadSample(doc,k):null);
         if(epoch!==id)return;
         if(slot){
           const g=Data.basic(slot,k==='wall',k);
           if(g.wall)all.wall=g;else all.planes.push(g);
         }
      }
      doc.post=all;
    }
    data=doc.post;
    const empty=!data.wall&&!data.planes.length;
    $('ppRoot').hidden=empty;$('ppEmpty').hidden=!empty;
    $('ppSave').disabled=$('ppCSV').disabled=empty;
    if(empty){
      engine.clear();node('ppEmpty',doc.postNote||doc.noFrame?.note||T('No verified fields. Open a SIM or a complete report.','没有可核实的几何场。请导入 SIM 或包含场数据的完整记录。'));
      return;
    }
    if(other){
       flight?.kill();flight=null;
       const grad=before&&doc.isGradient;
       const cut=before&&doc.isCut;
       current=data.planes[0]?.key;chosen=new Set(data.planes.slice(0,4).map(x=>x.key));
       variant=grad||cut?'plane':data.wall?'wall':'plane';
       field=grad&&data.planes[0]?.f?.grad_p?'grad_p':variant==='wall'?'cp':'mach';
       hidden.clear();custom=null;clip=false;roi=null;$('ppClip').checked=false;
       $('ppBands').value='0';$('ppSonic').checked=$('ppIso').checked=false;
       $('ppFill').value='cell';$('ppStyle').value='solid';$('ppAlpha').value='100';node('ppAlphaText','100%');
       position(activePlane());pip?.destroy?.();pip=null;$('ppModules').replaceChildren();
       node('ppImportNote',T('Imports are isolated to this record.','外部表仅在当前记录显示，不覆盖存档。'));
    }
    if(!flight&&window.CFDFlightUI){
       flight=window.CFDFlightUI({data,doc,T,esc,save,go,csv,fmt,xyz,title,unit,engine,dispatch,warn,showField,update,getPlane:activePlane,
         scene:()=>({series,field,scale,style,current,variant,chosen,hidden,custom,active}),
         view:async args=>{
           if(args.mode)variant=args.mode;
           if(args.planes)chosen=new Set(args.planes);
           if(args.current)current=args.current;
           if(args.hidden)hidden=new Set(args.hidden);
           if(args.field){field=args.field;custom=null}
           if(args.limits)custom=args.limits;
           if(variant==='wall'&&data.wall&&hidden.size===data.wall.groups.length)hidden.clear();
           groups();await refresh(args.reset??false);
           if(activePlane()&&!activePlane().lazy)position(activePlane());
         }});
       const op=data.operation;
       if(other&&op&&data.spatial?.[op]){
          variant='scene';chosen.clear();field=data.wall?.f?.cp?'cp':field;
          $('ppAlpha').value=op==='quality'?90:op==='iso'?88:24;node('ppAlphaText',$('ppAlpha').value+'%');
          flight.open(({quality:'quality',inspect:'quality',iso:'iso',traces:'trace'})[op]);
       }
    }
    if(flight?.ck('Isos')&&data.spatial?.iso?.loadMesh&&!data.spatial.iso.mesh){
       try{await data.spatial.iso.loadMesh()}catch(e){warn(e.message);$('flIsos').checked=false}
       if(doc!==input)return;
    }
    groups();list();await refresh(true);
    if(window.CFDAero&&!pip)pip=window.CFDAero({data,doc,T,esc,save,go,csv,fmt,xyz,engine,getPlane:activePlane,
      scene:()=>({series,field,scale,style}),showSection,showField,
      warn,dispatch,host:$('ppModules')});
 }
 function release(){
    if(!data)return;
    for(const t of series){t.g.smooth=null}
    if(flight&&doc&&series.length)doc.savedScene=flight.startView();
    flight?.release();if(engine.settings)engine.settings.overlay=[];engine.clear();series=[];lastLine=[];active=null;
    data.dropDerived?.();++epoch;
 }
 async function locate(input,location){
   if(doc!==input||!location.g||!location.field)throw Error('Spatial identity mismatch');
   const wall=location.wall;
   if(!wall)current=location.g.key;
   if((wall?data.wall:activePlane())!==location.g)throw Error('Original layer unavailable');
   await showField(location.field,wall,-1,location.i);
   if(location.note)node('ppUnder',location.note);
 }
 return {show,release,locate,get ready(){return !!data},restore:async state=>{if(!flight)throw Error('Missing scene');await flight.recover(state)}};
};
