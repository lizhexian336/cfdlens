/* Scene controls share CFDLens' validated wall and plane objects. */
'use strict';
window.CFDFlightUI=function(ctx){
 const {data,doc,engine,scene,T,esc,save,fmt,xyz,title,unit,csv,dispatch,update,view,showField,warn}=ctx;
 const M=PostMath,G=CFDFlowGeometry,Q=data.spatial||{},quality=Q.quality?.payload,wall=data.wall;
 const $=id=>document.getElementById(id),L=(zh,en)=>T(en,zh),host=$('flDock'),box=$('flPane');
 const btn=(id,c,e,s='')=>`<button type="button" id="fl${id}" ${s}>${L(c,e)}</button>`;
 const opts=(a,k)=>a.map(x=>`<option value="${esc(x[0])}"${k===x[0]?' selected':''}>${esc(L(x[1],x[2]||x[1]))}</option>`).join('');
 const fieldOpts=(keys,key)=>opts(keys.map(k=>[k,title(k)+' · '+unit(k)]),key);
 const number=(id,label,v,extra='')=>`<label>${label}<input id="fl${id}" type="number" step="any" value="${esc(v)}" ${extra}></label>`;
 const chk=(id,label,on)=>`<label class="fl-chk"><input id="fl${id}" type="checkbox" ${on?'checked':''}>${label}</label>`;
 const pick=(id,label,body)=>`<label>${label}<select id="fl${id}">${body}</select></label>`;
 const typed=(id,label,value)=>`<label class="fl-wide">${label}<input id="fl${id}" value="${esc(value)}"></label>`;
 const tag=(id,val)=>`<input type="color" aria-label="${id}" id="fl${id}" value="${val}">`;
 const val=id=>$('fl'+id)?.value;
 const ck=id=>!!$('fl'+id)?.checked;
 function num(id,min=-Infinity,max=Infinity,isInt=false){const n=$('fl'+id).valueAsNumber;if(!Number.isFinite(n)||n<min||n>max||isInt&&!Number.isInteger(n))throw Error(L('请检查数值 ','Invalid value ')+id);return n}
 const coords=(id,n=3)=>{const u=val(id).trim().split(/[\s,，]+/).map(Number);if(!val(id).trim()||u.length!==n||!u.every(Number.isFinite))throw Error(id+' · '+L('需输入有限的坐标','Finite coordinates required'));return u};
 const call=fn=>async(...args)=>{try{await fn(...args)}catch(e){warn(String(e.message||e).slice(0,250))}};
 const bind=(k,f)=>{const el=$('fl'+k);if(el)el.onclick=call(f)};
 const look=()=>$('ppViewport').scrollIntoView({block:'center'});
 const native=!doc.planarSource&&!!window.chrome?.webview&&doc.originalKind==='STAR-CCM+'&&!!doc.run;
 const requiresNative=native?'':'disabled title="'+L('需要桌面版重开原始历史','Reopen a native desktop case')+'"';
 const send=r=>{if(!native)throw Error(L('需先从桌面版历史打开原始案例','Open the saved case in Desktop first'));dispatch('spatial',{study:r})};
 const spatial=(type)=>Q[type]?.payload;
 const panels={display:['显示器','Displayers'],trace:['矢量与流线','Vectors & paths'],iso:['等值面','Isosurfaces'],
   quality:['网格体检','Mesh audit'],stack:['截面阵列','Sections'],camera:['视角与工程','Scene file']};
 const keys=g=>Object.keys(g?.f||{}).filter(k=>g.f[k]?.some(Number.isFinite));
 const snap=Q.traces?.request;
 let seedCenter=[0,0,0],seedRadius=null,seedDirection=[1,0,0];
 if(wall?.extra?.centers?.length){
   const tube=wall.groups.find(q=>/短舱内|内流道|nacelle.*inner|inner.*duct/i.test(q[0]));
   const g=tube||wall.groups[0],pts=wall.extra.centers.slice(g[1],g[1]+g[2]).filter(Array.isArray);
   if(pts.length){
      const b=[0,1,2].map(i=>{const a=pts.map(t=>t[i]);return [Math.min(...a),Math.max(...a)]});
      seedCenter=b.map(v=>(v[0]+v[1])*.5);
      const span=b.map(t=>t[1]-t[0]);seedRadius=Math.max(1e-8,.30*Math.min(...span.slice(1)));
      seedCenter[0]=b[0][0]-.09*span[0];
   }
 }
 const scaleLength=Number.isFinite(data.references?.L)?data.references.L:seedRadius?seedRadius*10:1;
 const seedR=seedRadius||scaleLength*.18;
 let timer=null,tab='',cache=null,traceCache=null,traceScale=null,seenPlane=null,tracks=[],previous=null;
 const layers=[['Bodies','几何','Geometry','#b7c9d5',true],['Scalar','标量','Scalar','#176b87',true],['Edges','网格','Mesh','#173343',false],
   ['Vector','截面矢量','Vectors','#14324c',false],['Curve','截面流线','Section paths','#214e6d',false],
   ['Surface','壁面流线','Wall paths','#25577e',false],['Traces','三维流线','Streamlines','#04a590',!!Q.traces&&data.operation==='traces'],
   ['Isos','等值面','Iso','#f0ad2c',!!Q.iso&&data.operation==='iso'],['Outline','轮廓线','Contours','#213e59',false],
   ['Cells','邻接单元','Neighbour cells','#a83028',!!Q.inspect&&data.operation==='inspect'],['Risk','异常位置','Risks','#c23926',false]];
 const baseRows=layers.map(([k,c,e,color,on])=>`<div class="fl-layer">${chk(k,L(c,e),on)}${tag(k+'Color',color)}
  <input type="range" id="fl${k}Alpha" min="0" max="100" value="${k==='Edges'?55:k==='Isos'?84:100}" aria-label="${k} opacity"></div>`).join('');
 const wallNames=wall?.groups.map((g,i)=>[String(i),g[0]])||[];
 const stage=native?L('桌面原档 · 按需计算','Verified local archive'):L('浏览器回放 · 重新提取需要桌面原档','Offline replay · Desktop needed for new extractions');
 const row=(...s)=>'<div class="fl-row">'+s.join('')+'</div>';
 host.innerHTML=`<div class="fl-nav">${Object.entries(panels).map(([id,v])=>`<button type="button" data-flight="${id}" aria-expanded="false">${L(...v)}</button>`).join('')}
  <span>${stage}</span></div><div id="flPane" hidden></div>`;
 const render=(id,html)=>{const p=document.createElement('section');p.id='fl-'+id;p.hidden=true;p.innerHTML=html;$('flPane').append(p)};
 render('display',`<div class="fl-layers">${baseRows}</div>${row(
   chk('Independent',L('壁面与截面分开着色','Independent wall field'),false),
   pick('WallField',L('三维壁面','Wall scalar'),fieldOpts(keys(wall),wall?.f.cp?'cp':keys(wall)[0])),
   chk('Share',L('同一物理量共用色标','Share scale for same field'),true),
   btn('Refresh','应用显示器','Apply','class="solid"'))}
   <p>${L('上方物理量控制主色标。独立着色时，壁面另列单位和范围。可见部件和已选截面决定输入范围。','The main field drives the primary scale. Patches and selected sections determine each layer’s inputs.')}</p>`);
 render('trace',row(
    pick('SeedType',L('种子','Seeds'),opts([['point','点','Point'],['line','线','Line'],['circle','圆周','Circle'],['disk','圆盘','Disk'],['rect','矩形','Rectangle'],['plane','平面','Plane']],'disk')),
    typed('Start',L('中心或起点 XYZ / m','Center / start XYZ · m'),xyz(seedCenter)),typed('End',L('法向或线终点','Normal / line end'),xyz(seedDirection)),
    number('Seeds',L('种子数','Count'),24),number('Radius',L('半径或半宽 m','Radius / half-width m'),fmt(seedR,6)),
    pick('Direction',L('积分方向','Direction'),opts([['1','正向','Forward'],['-1','反向','Backward'],['0','双向','Both']],'1')),
    number('Step',L('最大步长 m','Step m'),fmt(snap?.step||scaleLength/160,6)),number('Length',L('最大长度 m','Length m'),fmt(snap?.length||scaleLength*2.4,6)),
    number('Steps',L('最大步数','Steps'),snap?.maxSteps||440),btn('TraceNow','提取三维流线','Trace volume','class="solid" '+requiresNative))+
    row(pick('ColourField',L('三维流线着色','Path coloring'),opts([['4','速度','Speed'],['5','表压','Gauge pressure'],['6','温度','Temperature'],['7','马赫数','Mach'],['-1','固定色','Fixed']],'4')),
    chk('Tube',L('流线管','Tubes'),true),number('TubeR',L('显示半径 m','Draw radius m'),fmt(scaleLength/420)),number('VectorN',L('抽取矢量数','Vector count'),270),
    number('PlanarN',L('面内种子数','Surface seeds'),45),pick('SeedPart',L('壁面输入','Wall input'),opts([['all','可见壁面','Visible patches'],...wallNames])),
    btn('DisplayPaths','显示并聚焦流线','Show and fit paths'),btn('TraceCSV','导出路径','Path CSV'))+
    `<p>${L('三维使用原始体网格与速度三分量，二阶积分和跨面检查。面内使用原始多边形的投影速度或切向剪切，遇边界停止。管径和箭头仅用于显示。','3D paths use RK2 with face checks. Section paths use projected velocities and wall paths use tangential shear. Arrow and tube sizes are illustrative.')}</p><div id="flPaths"></div>`);
 const isoFields='mach speed pressure cp p_abs dynamic density temperature tt pt pt_gauge pt_recovery pt_loss delta_s re_ref u v w mu_t mu_eff tke omega enthalpy total_h wall_distance grad_p grad_rho grad_v vort qcriterion'.split(' ').concat(CFDPostData.gradientNames.filter(k=>/^(p|rho|u|v|w)_[xyz]$/.test(k)));
 render('iso',row(pick('IsoKey',L('标量','Scalar'),fieldOpts(isoFields,spatial('iso')?.field||'mach')),
    number('IsoValue',L('等值','Level'),spatial('iso')?.level??1),typed('Bounds',L('体心范围 Xmin Xmax Ymin Ymax Zmin Zmax · m，空值取全域','Cell limits in pairs / m · empty for full volume'),''),
    number('MaxFaces',L('超限预览片数','Preview triangles'),50000),btn('IsoNow','提取等值面','Extract','class="solid" '+requiresNative),
    btn('IsoDisplay','显示本次提取','Display last'),btn('IsoReset','Ma = 1','Ma = 1'))+
    `<p id="flIsoStats"></p><p>${L('基于实际体心与共享面重构，提取结果仅供显示。原始标量与插值分开。Q 与涡量需要真实三维速度邻域。若预览不完整，请缩小范围。','IDW vertices and tetrahedral interpolation over real cells. For a limited preview, use a smaller region. Q and curl require 3D velocity.')}</p>`);
 $('fl-iso').insertAdjacentHTML('beforeend',row(number('PressureRise',L('沿流压梯度下限 Pa/m · 空为 P98.5','Min ∇p along V · Pa/m'),''),number('MinMach',L('局部 Ma 下限','Minimum Mach'),.75),
   btn('PressureFind','截面压缩候选','Find compression'),btn('Reattach','分离与再附候选','Shear changes'))+'<p id="flShockStatus"></p>');
 bind('PressureFind',async()=>{
    let g=ctx.getPlane();
    if(g?.lazy){await view({mode:'plane',current:g.key,reset:true});g=ctx.getPlane()}
    if(!g?.f.p_x)throw Error(L('请先选定截面并计算三维梯度。','Compute 3D derivatives on the selected cut first.'));
    const t=CFDFlightData.compression(g,val('PressureRise').trim()?num('PressureRise',1e-14):null,num('MinMach',0));
    if(!t)throw Error(L('缺少有效速度方向、可压缩场证据或正压升样本。','No eligible compression or velocity data.'));
    await showField('cp_jump',false);
    note('ShockStatus',L('压缩候选单元 ','Candidate cells ')+t.points+' · Ma ≥ '+t.minMach+' · ∇p·eV ≥ '+fmt(t.limit)+' Pa/m · ∇·V < 0 · ∇ρ·V > 0 · '+L('需结合局部声速线和总压损失复核。','Review sonic contours and stagnation pressure loss.'));
 });
 bind('Reattach',async()=>{
    const t=wall?.f.cf_transition;
    if(!t)throw Error(L('当前记录缺少核实的摩擦投影。','Verified signed shear unavailable.'));
    note('ShockStatus',L('顺流由正变负 / 由负变正','Positive to negative / negative to positive')+' '+t.filter(v=>v<0).length+' / '+t.filter(v=>v>0).length+' · '+L('仅为候选，需排除曲率与横向流动。','Candidates only. Review curvature and crossflow.'));
    await showField('cf_transition',true);
 });
 const metricList=['orthogonal','skew_angle','face_validity','volume_change','elongation','signed_volume'];
 render('quality',row(...metricList.map((k,i)=>number('Limit'+i,title(k),quality?.stats?.[k]?.threshold??[.1,80,.99,.05,500,0][i])),
    btn('MeshNow','全体积检查','Check volume','class="solid" '+requiresNative))+
    row(pick('Metric',L('关注量','Metric'),fieldOpts(metricList,'skew_angle')),btn('RiskDisplay','标记高风险单元','Show flagged cells'),btn('RiskCSV','重点坐标 CSV','Flagged samples'),btn('FullCSV','导出全部超限单元','All flagged CSV',requiresNative),
    number('Cell',L('体网格序号（从 0 开始）','Cell index (from 0)'),spatial('inspect')?.target??''),
    btn('Inspect','提取实际邻接','Read neighbours',requiresNative),btn('Focus','聚焦单元','Focus cell'),btn('SizeBox','局部加密建议','Refinement box'))+
    row(number('WallFaces',L('壁面数','Wall faces'),wall?.p.length??''),number('DesignN',L('计划层数','Layer count'),quality?.target??''),number('UnitCost',L('自定每格字节','Assumed bytes / cell'),''),btn('Budget','估算资源','Estimate'),btn('LayersCSV','实际层柱 CSV','Prism rows'))+
    `<p id="flBoxAdvice"></p><div id="flMeshResults"></div>`);

 const planeOrder=data.planes.map((g,i)=>[String(i),g.label]);
 render('stack',row(pick('StackAxis',L('轴','Axis'),opts([['x','X'],['y','Y'],['z','Z'],['n','自定法向','Custom normal']])),
    typed('StackVec',L('斜面法向量','Normal'),'1 0 0'),number('StartPos',L('起点 m','Start m'),''),number('EndPos',L('终点 m','End m'),''),
    number('NPos',L('份数','Count'),3),typed('List',L('自定义位置 m（优先使用）','Explicit positions in m'),''),
    btn('StackBuild','批量取面','Extract set','class="solid" '+requiresNative))+
    row(pick('Current',L('已存截面','Saved'),opts(planeOrder)),btn('Select','切换并查看','Inspect'),
      '<label class="fl-wide">'+L('已存位置滑块','Step through saved cuts')+'<input type="range" min="0" max="'+
      Math.max(0,planeOrder.length-1)+'" value="0" id="flSlide"></label>',number('Delay',L('间隔 ms','Period ms'),750),
      btn('Play','播放已存截面','Play cuts'),btn('Stop','停止','Stop'))+
      `<p>${L('最多同时保留 8 个截面，按压缩数据容量限制。滑块和播放仅访问实际保存的截面。任意新位置使用左侧数值或滑块预览切割平面，再点击新增真实截面。','Up to eight planes within the memory budget. Playback uses saved planes only. A moving clip plane previews geometry, not a new CFD sample.')}</p>`);
 render('camera',row(btn('SaveCam','保存场景 JSON','Save scene','class="solid"'),btn('OpenCam','恢复场景','Load scene'),
     '<input type="file" hidden id="flCamFile" accept=".json">',btn('Remember','暂存统一视角','Remember view'),btn('Recall','复用视角和色标','Reuse camera and range'),
     pick('Size',L('图片尺寸','Image size'),opts([['1920','1080p'],['2560','2K · 2560 × 1440'],['3840','4K · 3840 × 2160']])),
     chk('Transparent',L('透明底','Transparent'),false),btn('PNG','导出 PNG','PNG'),btn('Svg','导出 SVG','SVG'),
     btn('AddFig','加入工程报告','Add to report'))+
     `<p>${L('场景保存视角、部件、色标和显示器设置，按原始文件摘要和保存步恢复。工程归档还需保留本地完整记录。','The scene records the view and layer settings, with source hash and step checks. Keep the complete source archive for reopening.')}</p>`);
 function open(k){
    if(!Object.hasOwn(panels,k))k='';
    for(const y of host.querySelectorAll('section'))y.hidden=y.id!=='fl-'+k;
    for(const b of host.querySelectorAll('[data-flight]'))b.setAttribute('aria-expanded',String(b.dataset.flight===k));
    $('flPane').hidden=!k;tab=k;
 }
 for(const b of host.querySelectorAll('[data-flight]'))b.onclick=()=>open(tab===b.dataset.flight?'':b.dataset.flight);
 const note=(id,msg)=>{$('fl'+id).textContent=msg};
 const col=k=>val(k+'Color'),alpha=k=>num(k+'Alpha',0,100)/100;
 const enabled=k=>ck(k)&&alpha(k)>0;
 const color=k=>G.glColor(col(k)).map(v=>Math.round(255*v));
 function qualityTable(){
   if(!quality){
     note('MeshResults',L('尚无通过身份核验的全体网格扫描。需在本机读入 SIM 后按需检查。','No identity-checked volume scan. Open the source in Desktop.'));return;
   }
   const t=quality,z=Q.quality.registration;
   const rows=t.keys.map(k=>{
     const s=t.stats[k];return [title(k),fmt(s.min),fmt(s.max),s.threshold==null?'—':s.operator+' '+s.threshold,s.threshold==null?'—':s.flagged,s.invalid]
   });
   $('flMeshResults').innerHTML=`<p>${z.cells.toLocaleString('en-US')} ${L('体单元','volume cells')} · ${t.prismCells??'—'} ${L('带棱柱标识','marked as prism')} · ${t.layerStatus[0]} ${L('条完整柱列','complete columns')} · ${t.layerStatus[2]} ${L('条拓扑不唯一','uncertain columns')} · ${t.negativeCount} ${L('个负有向体积','negative signed volumes')} · ${z.peakMiB} MiB</p>`+
     CFDEngineeringReport.table([L('几何派生量','Geometric measure'),'Min','Max',L('检查线','Limit'),L('越限','Flagged'),L('缺失','Missing')],rows)+
     '<p>'+L('量值按原始面连接重算，定义详见字段清单。阈值仅供复核，可编辑。最差点列表每项最多 120 个，全网格计数保留。尚未导入 STAR 原生 Cell Quality 时，不用几何指标替代它。','Geometric checks use native faces, adjustable limits and up to 120 extreme rows per metric. Original STAR Cell Quality requires a native export.')+'</p>';
   const a=spatial('inspect');
   if(a)$('flMeshResults').insertAdjacentHTML('beforeend','<p>'+L('原始体单元','Native cell')+' #'+a.target+' · '+a.adjacent+' '+L('个共面相邻单元','face neighbours')+' · '+esc(xyz(a.cells[0].center))+' m</p>');
 }
 function risk(){
    if(!quality)throw Error(L('尚未读取质量场','Run the mesh scan first'));
    const k=val('Metric'),j=quality.keys.indexOf(k),s=quality.stats[k],a=num('Limit'+metricList.indexOf(k));
    const candidates=s.worst.map(i=>quality.cellSamples.find(x=>x.cell===i)).filter(t=>t&&Number.isFinite(t.values[j]));
    const flagged=candidates.filter(t=>s.operator==='>'?t.values[j]>a:t.values[j]<a);
    return {k,j,s,flagged,candidates,threshold:a};
 }
 function pathText(){
   const u=spatial('traces');
   if(!u){note('Paths',L('没有封存的三维轨迹。选定原档后提取。','No raw pathlines. Select an archive.'));return}
   const reasons={length_limit:['达到长度','Length limit'],step_limit:['达到步数','Step limit'],outside_seed:['种子在流体外','Outside fluid'],ambiguous_seed:['种子不唯一','Ambiguous seed'],
    boundary:['到达边界','Boundary'],outside_or_degenerate:['几何定位终止','Face check stopped'],edge_ambiguity:['边缘交点歧义','Edge ambiguity'],stagnation:['低速停止','Stagnation']};
   $('flPaths').innerHTML=`<details><summary>${u.paths.length} ${L('条三维方向记录 · 查看终止原因和长度','directions · stop reasons and lengths')} · RK2 · Δs ≤ ${fmt(u.step)} m</summary>${CFDEngineeringReport.table(
      ['#',L('种子 XYZ / m','Seed XYZ / m'),L('方向','Direction'),L('点数','Samples'),'L / m',L('终止','Stop'),'Boundary'],
      u.paths.map(t=>[t.index+1,xyz(t.seed),t.sign,t.count,fmt(t.length),reasons[t.reason]?L(...reasons[t.reason]):t.reason,
      Q.traces.registration.patches.find(p=>p.id===t.boundary)?.name||'—']))}</details>`;
 }
 let iso=spatial('iso');
 if(iso){
    note('IsoStats',[title(iso.field)+' = '+fmt(iso.level)+(unit(iso.field)==='1'?'':' '+unit(iso.field)),L('真实单元范围','Cell range')+' '+fmt(iso.min)+' … '+fmt(iso.max),
       L('绘制 / 提取','Drawn / extracted')+' '+iso.shown+' / '+iso.fullCount,
       L('几何检查遗漏','Omitted tetrahedra')+' '+iso.omitted,
       iso.subset?L('仅为部分显示，需缩小范围','Subset only · select a smaller region'):L('显示完整提取结果','Full extracted geometry')].join(' · '));
 }else note('IsoStats',L('尚未提取三维等值面。缺少原始变量时将停止。','No extracted 3D surface. Missing evidence stops extraction.'));
 qualityTable();pathText();
 bind('MeshNow',()=>send({task:'quality',limits:Object.fromEntries(metricList.map((k,i)=>[k,num('Limit'+i)]))}));
 bind('Inspect',()=>send({task:'inspect',cell:num('Cell',0,doc.cells-1,true)}));
 bind('Focus',async()=>{
    const a=spatial('inspect');if(!a)throw Error('先从存档提取邻接单元 / Select an archived cell');
    $('flCells').checked=true;$('flIsos').checked=$('flTraces').checked=false;$('ppAlpha').value=12;$('ppAlphaText').textContent='12%';await view({mode:'scene',planes:[],reset:true});const t=a.cells[0];
    const radius=Math.max(...a.cells.flatMap(c=>c.faces.flatMap(f=>f.vertices.map(v=>M.dist(v,t.center)))));
    engine.center=t.center.slice();engine.radius=radius*2;engine.pan=[0,0];
    engine.scale=engine.fitScale=.43*Math.min(engine.w,engine.h)/radius;
    engine.mark={xyz:t.center};engine.request();look();
 });
 bind('RiskDisplay',async()=>{
     const r=risk();$('flRisk').checked=true;
     if(r.flagged.length)$('flCell').value=r.flagged[0].cell;
     await view({mode:'scene',field:r.k});look();
 });
 bind('RiskCSV',()=>{
    const r=risk();
    csv('quality-extremes',[['source','step','cell_index_zero_based','x_m','y_m','z_m',...quality.keys,'prism_code','criterion','limit','scope'],
      ...r.flagged.map(t=>[doc.identity,doc.step,t.cell,...t.xyz,...t.values,t.marker,r.k,r.threshold,'up to 120 worst registered cells'])]);
 });
 bind('FullCSV',()=>{const r=risk();dispatch('qualitycsv',{study:{metric:r.k,threshold:r.threshold}})});
 bind('LayersCSV',()=>{
    if(!quality?.wall?.length)throw Error('缺少已验证层柱 / No prism trace');
    csv('wall-layer-trace',[['source','step','id_kind','face_id','boundary','owner','x_m','y_m','z_m','Yplus','N_verified','h1_m','H_m','last_m','max_ratio','status','visited'],
       ...quality.wall.map((t,i)=>[doc.identity,doc.step,wall.kind,wall.ids[i],t[0],t[1],...wall.extra.centers[i],wall.f.yplus?.[i]??null,...t.slice(2)])]);
 });
 bind('SizeBox',()=>{
    const {flagged}=risk();
    if(!flagged.length)throw Error('没有越过阈值的有效点 / No flags');
    const p=flagged[0].xyz,base=Math.cbrt(flagged[0].values[0]);if(!(base>0))throw Error('Volume');
    const near=flagged.filter(t=>M.dist(t.xyz,p)<10*base);
    const b=p.flatMap((_,i)=>[Math.min(...near.map(t=>t.xyz[i]))-2*base,Math.max(...near.map(t=>t.xyz[i]))+2*base]);
    $('flBounds').value=b.map(x=>fmt(x,9)).join(' ');
    note('BoxAdvice',L('复查盒 m，按最差点附近 10 个等效格宽筛选，外扩 2 格。先核对几何与局部控制，未应用加密。','Inspection box in m, 10 equivalent widths around worst point with a 2-cell margin. No mesh changes.')+' '+$('flBounds').value);
 });
 bind('Budget',()=>{
    const layers=num('DesignN',1,100000,true),faces=num('WallFaces',1,1e9,true),prism=layers*faces;
    const core=quality?.prismCells!=null?doc.cells-quality.prismCells:null;
    const amount=core!=null?core+prism:null,bytes=val('UnitCost')?num('UnitCost',1,1e9):null;
    note('BoxAdvice',L('理想棱柱数约 ','Nominal prisms ')+prism+' · '+L('假定核心不变，总单元 ','Fixed core, total ')+(amount??'—')+' · '+
        (bytes&&amount?fmt(bytes*amount/1048576)+' MiB':L('需给定每格成本与实测核心数量','Supply per-cell bytes and core count'))+' · '+
        L('未计回缩、并行副本及求解器开销','Excludes retraction, partition copies and solver overhead'));
 });

 bind('TraceNow',()=>{
   const shape=val('SeedType'),start=coords('Start'),second=shape==='point'?[1,0,0]:coords('End');
   const seeds=G.seeds(shape,start,second,num('Seeds',1,192,true),num('Radius',1e-12));
   const n=num('Steps',1,10000,true),sign=+val('Direction');
   if(n*seeds.length*(sign===0?2:1)>90000)throw Error(L('种子 × 步数 × 方向数上限为 90000','90,000 integration step budget'));
   send({task:'traces',seeds,step:num('Step',1e-9),length:num('Length',1e-8),maxSteps:n,sign});
 });
 bind('DisplayPaths',async()=>{
    if(Q.traces){
       $('flTraces').checked=true;$('flCells').checked=false;$('ppAlpha').value=28;$('ppAlphaText').textContent='28%';
       await view({mode:'scene',planes:[],reset:true});
       const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
       let count=0;
       for(const t of spatial('traces').paths)for(const p of t.points){count++;for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k])}}
       if(count){
          engine.orient('side');engine.center=M.mul(M.plus(lo,hi),.5);
          const radius=Math.max(M.dist(hi,lo),scaleLength*.05,1e-8);engine.radius=radius;
          engine.scale=engine.fitScale=.83*engine.w/radius;
          engine.pan=[0,0];engine.request();
       }
    }
    else update();
    look();
 });
 bind('TraceCSV',()=>{
    const traces=spatial('traces');
    if(!traces&&!tracks.length)throw Error('尚无轨迹 / No paths');
    const rows=[['source','saved_step','kind','seed','direction','sequence','x','y','z','original_cell','speed','p_gauge','T','Ma','termination','boundary','face']];
    if(traces)for(const t of traces.paths){
       t.points.forEach((v,j)=>rows.push([doc.identity,doc.step,'3d',t.index,t.sign,j,...v,t.reason,t.boundary,null]));
       if(!t.points.length)rows.push([doc.identity,doc.step,'rejected',t.index,t.sign,0,...t.seed,null,null,null,null,null,t.reason,t.boundary,null]);
    }
    for(const [g,t]of tracks)t.result.forEach((v,j)=>rows.push([doc.identity,doc.step,g.wall?'wall':'2d',t.seed,t.sign,j,...v.x,
       g.wall?null:g.ids[v.i],g.f.speed?.[v.i],g.f.pressure?.[v.i],g.f.temperature?.[v.i],g.f.mach?.[v.i],t.why,null,g.wall?g.ids[v.i]:null]));
    csv('trajectories',rows);
 });
 bind('IsoNow',()=>send({task:'iso',field:val('IsoKey'),iso:num('IsoValue'),limit:num('MaxFaces',500,110000,true),box:val('Bounds').trim()?coords('Bounds',6):[]}));
 bind('IsoReset',()=>{$('flIsoKey').value='mach';$('flIsoValue').value=1});
 bind('IsoDisplay',async()=>{if(!iso?.shown)throw Error(L('未提取到等值面','No extracted isosurface'));await Q.iso.loadMesh?.();$('flIsos').checked=true;await view({mode:'scene',planes:[],reset:true});look()});
 bind('StackBuild',()=>{
    let positions;
    if(val('List').trim())positions=val('List').trim().split(/[\s,，]+/).map(Number);
    else{
       const n=num('NPos',2,7,true),a=num('StartPos'),b=num('EndPos');
       positions=Array.from({length:n},(_,i)=>a+(b-a)*i/(n-1));
    }
    if(!positions.length||positions.length>7||!positions.every(Number.isFinite)||new Set(positions).size!==positions.length)
       throw Error(L('请输入 1 至 7 个互异位置','Use 1 to 7 unique positions'));
    if(!native)throw Error('需要桌面原档 / Desktop only');
    dispatch('array',{study:{axis:val('StackAxis'),normal:coords('StackVec'),positions}});
 });
 let animating=false;
 function stop(){animating=false;if(timer)clearTimeout(timer);timer=null;$('flPlay').disabled=false}
 const activate=async j=>{
   const t=data.planes[j];if(!t)return;
   $('flCurrent').value=String(j);$('flSlide').value=j;
   await view({mode:'plane',current:t.key,reset:true});
 };
 bind('Select',async()=>{stop();await activate(+val('Current'));look()});
 $('flSlide').oninput=call(async()=>{stop();await activate(+val('Slide'))});
 bind('Play',async()=>{
    stop();if(data.planes.length<2)throw Error(L('至少需要两个真实截面','Two real sections required'));
    const period=num('Delay',180,20000);
    const all=planeOrder.map(([k])=>+k).filter(i=>data.planes[i].label?.toLowerCase().startsWith(val('StackAxis')));
    const order=all.length>=2?all:planeOrder.map(([k])=>+k);
    if(all.length>=2)order.sort((a,b)=>parseFloat(data.planes[a].label.split('=')[1])-parseFloat(data.planes[b].label.split('=')[1]));
    animating=true;$('flPlay').disabled=true;let i=0;
    const step=async()=>{
      if(!animating)return;
      try{await activate(order[i++]);if(!animating)return;
        if(i<order.length)timer=setTimeout(step,period);else stop()}
      catch(e){stop();warn(e.message)}
    };
    await step();
 });
 bind('Stop',stop);
 function startView(){
    const snapshot=scene();
    const controls={};
    for(const n of document.querySelectorAll('#flDock input,#flDock select,#ppRoot .pp-side input,#ppRoot .pp-side select,#ppProjection')){
      if(!n.id||n.type==='file'||n.id==='ppMin'||n.id==='ppMax')continue;
      controls[n.id]=n.type==='checkbox'?n.checked:n.value;
    }
    return {schema:'CFDLens.Scene/1',source:doc.identity,step:doc.step,run:doc.run||null,controls,camera:engine.camera(),title:doc.name,
      field:snapshot.field,limits:[snapshot.scale.lo,snapshot.scale.hi],mode:snapshot.variant,hidden:[...snapshot.hidden],current:snapshot.current,
      planes:[...snapshot.chosen],surfaces:wall?.groups?.map(g=>g[0])||[],spatial:Object.keys(Q)};
 }
 async function recover(state){
   if(state?.schema!=='CFDLens.Scene/1'||!state.source||state.source!==doc.identity||state.step!==doc.step||!state.controls||
      !Array.isArray(state.hidden)||!Array.isArray(state.planes)||!state.planes.every(k=>data.planes.some(g=>g.key===k))||
      state.spatial?.some(k=>!Q[k])||JSON.stringify(state.surfaces)!==JSON.stringify(wall?.groups?.map(g=>g[0])||[]))
      throw Error(L('场景与原件、保存步、部件或截面不匹配。请重开相应历史记录。','Reopen the matching history with all original layers.'));
   if(!['scene','wall','plane'].includes(state.mode)||!state.limits?.every(Number.isFinite)||!(state.limits[0]<state.limits[1]))throw Error('Scene');
   const allow=new Set(document.querySelectorAll('#flDock input,#flDock select,#ppRoot .pp-side input,#ppRoot .pp-side select,#ppProjection'));
   for(const [key,v]of Object.entries(state.controls)){
     const el=$(key);if(!allow.has(el)||el.type==='file')continue;
     if(el.type==='checkbox')el.checked=v===true;
     else if(typeof v==='string'&&v.length<=600&&(el.nodeName!=='SELECT'||Array.from(el.options).some(o=>o.value===v)))el.value=v;
   }
   if(ck('Isos'))await Q.iso?.loadMesh?.();
   await view({...state,reset:false});
   engine.restore(state.camera);look();
 }
 bind('SaveCam',()=>save(JSON.stringify(startView(),null,2),'CFDLens-scene.json','application/json'));
 bind('OpenCam',()=>$('flCamFile').click());
 $('flCamFile').onchange=call(async()=>{
   const f=$('flCamFile').files[0];$('flCamFile').value='';
   if(!f||f.size>131072)throw Error('Scene file <128 KiB');
   await recover(JSON.parse(await f.text()));
 });
 bind('Remember',()=>{window.CFDSharedCamera=startView();warn(L('已在当前会话中暂存视角。','View remembered in session.'),true)});
 bind('Recall',async()=>{
   const v=window.CFDSharedCamera;
   if(!v||v.field!==scene().field)throw Error(L('请先以同一物理量暂存视角。','Remember a view with the same scalar first.'));
   await view({limits:v.limits,field:v.field});engine.restore(v.camera);
   warn(L('统一了视角和色标。仍须检查两案几何、方向和工况。','Shared camera and scale applied. Verify geometry, frame and flow conditions.'),true);
 });
 bind('Refresh',()=>{update();look()});
 for(const el of host.querySelectorAll('.fl-layer input,#flIndependent,#flShare,#flWallField,#flColourField,#flTube,#flTubeR,#flSeedPart')){
   el.onchange=call(async()=>{
     if(ck('Isos')&&Q.iso?.loadMesh)await Q.iso.loadMesh();
     if(!ck('Isos')){cache=null;Q.iso?.dispose?.()}
     if(!ck('Traces'))traceCache=null;
     update();
   });
 }
 function paths(out,series,variant){
    tracks=[];
    for(const layer of series){
       const g=layer.g;
       if(!g.wall&&enabled('Vector')){
          const v=new G.Pack(true,col('Vector'),alpha('Vector'));
          const sel=G.select(g,num('VectorN',1,3000,true),i=>!layer.enabled||layer.enabled(i));
          let peak=0;for(const i of sel)peak=Math.max(peak,M.mag(G.vector(g,i)));
          const h=scaleLength*.065;
          for(const i of sel){
             const a=M.center(g,i),velocity=G.vector(g,i);if(!a||!velocity)continue;
             const d=M.mul(velocity,h/peak);v.arrow(a,M.plus(a,d),.25*M.mag(d),0,0,g.normal);
          }
          out.push(v.flush());
       }
       const kind=g.wall?'Surface':'Curve';
       if(!enabled(kind))continue;
       const allowed=i=>(!layer.enabled||layer.enabled(i))&&(!g.wall||val('SeedPart')==='all'||M.prepare(g).groups[i]===+val('SeedPart'));
       const l=new G.Pack(true,col(kind),alpha(kind));
       for(const i of G.select(g,num('PlanarN',1,160,true),allowed)){
          for(const sign of (+val('Direction')===0?[1,-1]:[+val('Direction')])){
            const t=G.path2D(g,i,sign,Math.min(num('Steps',1,10000,true),750),num('Length',1e-8),allowed);
            tracks.push([g,t]);
            for(let j=1;j<t.result.length;j++){
              const a=t.result[j-1].x,b=t.result[j].x;
              if(j%14===6)l.arrow(a,b,Math.min(scaleLength*.02,M.dist(a,b)*1.3),0,0,g.wall?g.extra.normals[t.result[j].i]:g.normal);
              else l.line(a,b);
            }
          }
       }
       if(l.x.length)out.push(l.flush());
    }
 }
 function overlays(series,style,variant){
    const out=[],accessory=[],legends=[],in3D=variant!=='plane';
    style.drawMesh=enabled('Edges');style.edgeAlpha=alpha('Edges');style.edgeColor=G.glColor(col('Edges'));
    const same=val('WallField')===style.field,independent=variant==='scene'&&series.some(t=>!t.g.wall&&t.g.f[style.field])&&ck('Independent')&&(!same||!ck('Share'));
    for(const t of series){
       delete t.tint;delete t.scale;delete t.field;delete t.opacity;delete t.solid;
       if(t.g.wall){
         if(independent&&t.g.f[val('WallField')]){
            t.field=val('WallField');t.scale=M.range([t],t.field,null);
            if(t.scale)legends.push(title(t.field)+' · '+fmt(t.scale.lo)+' … '+fmt(t.scale.hi)+' '+unit(t.field));
         }
         if(!enabled('Bodies'))t.opacity=0;
         else if(!enabled('Scalar')||!t.g.f[t.field??style.field]){
           t.tint=color('Bodies');t.opacity=style.opacity*alpha('Bodies');
         }else t.opacity=style.opacity*alpha('Scalar')*alpha('Bodies');
       }else t.opacity=enabled('Scalar')?alpha('Scalar')*style.sliceOpacity:0;
    }
    paths(out,series,variant);
    if(enabled('Traces')&&Q.traces&&in3D){
       const id=[val('ColourField'),col('Traces'),alpha('Traces'),val('TubeR'),ck('Tube')].join('/');
       if(traceCache?.id!==id)traceCache={id,...G.trajectory(spatial('traces').paths,+val('ColourField'),col('Traces'),alpha('Traces'),num('TubeR',1e-12),ck('Tube'))};
       out.push(...traceCache.batches);traceScale=traceCache.scale;
       if(traceScale)legends.push(L('流线 ','Paths ')+title(['speed','pressure','temperature','mach'][+val('ColourField')-4])+' '+fmt(traceScale.lo)+' … '+fmt(traceScale.hi)+' '+['m/s','Pa','K','1'][+val('ColourField')-4]);
    }
    if(enabled('Isos')&&Q.iso?.mesh&&in3D){
       if(!cache)cache=G.isosurface(Q.iso,col('Isos'),alpha('Isos'));
       for(const b of cache){b.alpha=alpha('Isos');b.color=G.glColor(col('Isos'));out.push(b)}
       legends.push(title(iso.field)+' = '+fmt(iso.level)+(unit(iso.field)==='1'?'':' '+unit(iso.field))+' · '+iso.shown.toLocaleString('en-US')+(iso.subset?' / '+iso.fullCount+' '+L('预览','subset'):''));
    }
    if(enabled('Cells')&&Q.inspect&&in3D){
       const a=spatial('inspect'),selected=new G.Pack(false,col('Cells'),alpha('Cells')),near=new G.Pack(true,'#137c85',alpha('Cells'));
       for(const c of a.cells)for(const f of c.faces){
          const ring=f.vertices;
          if(c.cell===a.target){
             const mid=ring.reduce((s,x)=>M.plus(s,M.mul(x,1/ring.length)),[0,0,0]);
             for(let i=0;i<ring.length;i++)selected.tri(mid,ring[i],ring[(i+1)%ring.length]);
          }else for(let i=0;i<ring.length;i++)near.line(ring[i],ring[(i+1)%ring.length]);
       }
       out.push(selected.flush(),near.flush());legends.push(L('邻域 ','Local mesh ')+'#'+a.target+' + '+a.adjacent);
    }
    if(enabled('Risk')&&quality&&in3D){
      const cluster=risk(),flag=new G.Pack(true,col('Risk'),alpha('Risk'));
      for(const q of cluster.flagged){
         const e=Math.max(scaleLength*.015,Math.min(scaleLength*.06,Math.cbrt(q.values[0])||0));
         for(let i=0;i<3;i++){const a=q.xyz.slice(),b=a.slice();a[i]-=e;b[i]+=e;flag.line(a,b)}
      }
      out.push(flag.flush());legends.push(L('标记 ','Marks ')+cluster.flagged.length);
    }
   if(tracks.length)legends.push(L('面内轨迹 ','Surface paths ')+tracks.length);
   for(const [id,key,label]of [['Isos','iso',L('等值面','Isosurface')],['Traces','traces',L('三维流线','3D paths')],['Cells','inspect',L('单元邻接','Cell neighbourhood')],['Risk','quality',L('网格风险','Mesh risks')]]){
      if(enabled(id)&&!Q[key])legends.push(label+' · '+L('需先从原档提取','Extract from Desktop first'));
   }
   if(enabled('Surface')&&(!wall?.f.tau_x||!series.some(t=>t.g.wall)))legends.push(L('壁面流线需显示已核实剪切力的壁面','Show a wall with verified shear first'));
   if((enabled('Vector')||enabled('Curve'))&&!series.some(t=>!t.g.wall&&t.g.f.u&&t.g.f.v&&t.g.f.w))
     legends.push(L('请选择含真实速度的截面','Select a cut with velocity'));
    if(!engine.gl&&out.length)legends.push(L('CPU 预览仅叠加抽样线框','CPU overlay is a wire preview'));
    style.overlay=out;
    $('flLabels').textContent=legends.join('　·　');$('flLabels').hidden=!legends.length;
    return {independent,wall:series.find(t=>t.g.wall),isoline:enabled('Outline'),lineRGB:color('Outline'),lineOpacity:alpha('Outline')};
 }
 const exporter=window.CFDSceneExport({...ctx,startView,ck,val});
 bind('PNG',()=>exporter.exportImage('png'));bind('Svg',()=>exporter.exportImage('svg'));bind('AddFig',()=>exporter.exportImage('figure'));
 function release(){stop();cache=null;traceCache=null;tracks=[]}
 function kill(){release();host.replaceChildren()}
 return {overlays,release,kill,startView,recover,open,paths:()=>tracks,bind,ck,val,exporter,exportSize:()=>+val('Size')};
};
