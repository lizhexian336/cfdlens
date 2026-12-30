'use strict';
window.CFDEngineRoom=function({T,esc,save,go}){
 const D=CFDDuct,report=CFDEngineeringReport,M=PostMath,host=document.getElementById('propulsion');
 const L=(c,e)=>T(e,c), $=id=>document.getElementById('du'+id),n=report.show;
 const fmt=(v,k=7)=>Number.isFinite(v)?String(Number(v.toPrecision(k))):'—';
 const pct=x=>Number.isFinite(x)?fmt(x*100,6)+'%':'—';
 const roles=[['inlet','进口','Inlet'],['outlet','出口','Outlet'],['fan-a','风扇前','Before fan'],['fan-b','风扇后','After fan'],
   ['comp-a','压气机进口','Compressor inlet'],['comp-b','压气机出口','Compressor exit'],['noz-a','喷管入口','Nozzle inlet'],
   ['noz-b','喷管出口','Nozzle exit'],['local','内部站位','Internal station']];
 const options=(rows,key)=>rows.map(row=>`<option value="${esc(row[0])}"${String(key)===String(row[0])?' selected':''}>${esc(L(row[1],row[2]||row[1]))}</option>`).join('');
 const pick=(key,label,rows,value)=>`<label>${label}<select id="du${key}">${options(rows,value)}</select></label>`;
 const field=(key,label,value='',type='number')=>`<label>${label}<input type="${type}" step="any" id="du${key}" value="${esc(value??'')}"></label>`;
 const action=(id,c,e,solid=false)=>`<button id="du${id}" class="${solid?'solid':''}" type="button">${L(c,e)}</button>`;
 let seq=0,current=null,attachment=null,manual=null,loaded=[],state=null;
 const title=()=>`<header class="ar-head"><div><small>CFDLens / PROPULSION</small><h1>${L('发动机性能分析','Engine performance')}</h1><p>${esc(current?.name||current?.family)} · ${esc(current?.identity?.slice(0,12)||'—')} · ${L('保存步','Step')} ${esc(current?.step??'—')}</p></div>
     <div class="ar-buttons">${action('Post','云图与取面','Sections')}${action('Export','导出站位 CSV','Stations CSV')}${action('JSON','导出明细 JSON','Full JSON',true)}</div></header>`;
 function warn(m){$('Status').textContent=m;$('Status').hidden=!m}
 function value(k,positive=false){
    const z=$(k);
    if(z.validity.badInput)throw Error('请输入有效数值 / Input '+k);
    if(!z.value.trim())return null;
    if(!Number.isFinite(z.valueAsNumber)||positive&&z.valueAsNumber<=0)throw Error(L('需输入正的有限参考量 · ','Positive value required · ')+k);
    return z.valueAsNumber;
 }
 function numbers(k,count){
    const z=$(k).value.trim();if(!z)return null;
    const a=z.split(/[,\s，]+/).map(Number);if(a.length!==count||!a.every(Number.isFinite))throw Error(k+' · '+L('坐标必须完整','Missing coordinate'));return a;
 }
 function stat(rows){
   return '<div class="ev-stats">'+rows.map(([k,v,u])=>`<div><small>${esc(k)}</small><strong>${esc(v)}</strong><small>${esc(u||'')}</small></div>`).join('')+'</div>';
 }
 function renderChart(station,id,k){
    const root=$(id+'Plot'),f=station.fields;
    const data=k==='vn'?station.flux.values.vn:k==='massflow'?station.flux.values.massflow:f[k];
    if(!data||!data.every(Number.isFinite)){root.textContent=L('当前数据未提供此量。','Unavailable field.');return}
    const slice=station._geometry;
    const vertices=slice.v;let left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity;
    for(const p of slice.p)for(const j of p){
       const [u,v]=vertices[j];left=Math.min(left,u);right=Math.max(right,u);bottom=Math.min(bottom,v);top=Math.max(top,v);
    }
    const a=Math.min(...data),b=Math.max(...data),palette=CFDView.palettes.thermal,s=274/Math.max(right-left,top-bottom);
    const px=u=>212+s*(u-(left+right)/2),py=v=>158-s*(v-(top+bottom)/2);
    const chart=document.createElement('canvas');chart.width=860;chart.height=670;
    const ctx=chart.getContext('2d');ctx.scale(2,2);
    for(let i=0;i<slice.p.length;i++){
       const p=slice.p[i];
       const vv=data[i],c=CFDView.ramp(palette,(vv-a)/(b-a||1),0);ctx.beginPath();
       for(const j of p)ctx.lineTo(px(vertices[j][0]),py(vertices[j][1]));
       ctx.closePath();ctx.fillStyle='rgb('+c.join(',')+')';ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=.46;ctx.stroke();ctx.fill();
    }
    ctx.fillStyle='#39546b';ctx.font='12px Segoe UI';ctx.fillText('U →   V ↑',6,17);
    const grad=ctx.createLinearGradient(50,0,375,0);palette.forEach((c,i)=>grad.addColorStop(i/(palette.length-1),'rgb('+c.join(',')+')'));
    ctx.fillStyle=grad;ctx.fillRect(50,309,325,7);ctx.fillStyle='#39546b';ctx.fillText(fmt(a),50,330);ctx.textAlign='right';ctx.fillText(fmt(b),375,330);
    root.replaceChildren(chart);chart.title=station.label+' · '+k;
    chart.onpointermove=e=>{
      const rc=chart.getBoundingClientRect(),u=(430*(e.clientX-rc.left)/rc.width-212)/s+(left+right)/2,
        v=(158-335*(e.clientY-rc.top)/rc.height)/s+(bottom+top)/2;
      for(let i=0;i<slice.p.length;i++){
        const p=slice.p[i];let inside=false;
        for(let j=0,r=p.length-1;j<p.length;r=j++){
          const a=vertices[p[j]],b=vertices[p[r]];
          if((a[1]>v)!==(b[1]>v)&&u<(b[0]-a[0])*(v-a[1])/(b[1]-a[1])+a[0])inside=!inside;
        }
        if(inside){$(id+'Probe').textContent='#'+slice.ids[i]+'   '+M.world(slice,[u,v]).map(t=>fmt(t,6)).join(', ')+' m · '+fmt(data[i])+' '+(CFDPostData.meta[k]?.[2]||'');return}
      }
      $(id+'Probe').textContent='—';
    };
 }
 function clean(st){
    const {fields,positive,ids,_geometry,zones,flux,...rest}=st;
    const {values,areas,segments,...f}=flux;
    return {...rest,flux:f,zones:{...zones,rows:undefined}};
 }
 function prepare(k){
   const plane=loaded[+$(k+'Plane').value],i=$(k+'Region').value;
   if(!plane||i==='')throw Error(L('请选择局部区域。','Select a local region.'));
   const opt={role:$(k+'Role').value,sign:+$(k+'Sense').value,component:i==='all'?'all':+i,
        rect:numbers(k+'Rect',4),center:numbers(k+'Center',3),ambient:value('Ambient',true),correctP:value('RefP',true),
        correctT:value('RefT',true),rpm:value('RPM',true),bands:value('Bands',true),sectors:value('Sectors',true),referencePt:current.post.references.pt_infty};
   const station=D.station(plane.g,current.post.wall,opt);
   station._geometry=D.local(plane.g,i==='all'?plane.g.p.map((_,i)=>i):plane.components[+i].indices,opt.rect);
   const t=station.topology;$(k+'Seal').className=station.closed?'du-scope ok':'du-scope';
   $(k+'Seal').textContent=(station.closed?L('内边界已匹配 · ','Matched perimeter · '):L('局部或开放区域，未确认完整流道 · ','Open or partial region · '))+
      station.scope+' · '+(t?t.matched+' / '+t.edges+' '+L('边','edges'):'—')+' · n = '+station.normal.map(x=>fmt(x)).join(', ');
   return station;
 }
 function metrics(a,b){
   const rows=[
     [L('截面积','Area'),'m²',t=>t.flux.area],
     [L('有效片元 / 原始体单元','Pieces / original cells'),'1',t=>t.count+' / '+t.flux.cells],
     [L('正向流量','Forward flow'),'kg/s',t=>t.flux.positive],[L('反向流量绝对值','Reverse flow magnitude'),'kg/s',t=>t.flux.negative],
     [L('净质量流量','Net mass flow'),'kg/s',t=>t.flux.net],[L('回流面积占比','Reverse area'),'',t=>pct(t.flux.reverseAreaFraction)],
     [L('面积加权静压（绝对）','Area mean static absolute pressure'),'Pa',t=>t.flux.stats.p_abs.area],
     [L('面积加权马赫数','Area mean Mach'),'1',t=>t.flux.stats.mach.area],
     [L('正向流量加权马赫数','Forward mass-weighted Mach'),'1',t=>t.flux.stats.mach.forward],
     [L('正向流量加权绝对总压','Forward mass-weighted total pressure'),'Pa',t=>t.pt],
     [L('正向流量加权总温','Forward mass-weighted total temperature'),'K',t=>t.tt],
     [L('回流加权总压','Reverse mass-weighted total pressure'),'Pa',t=>t.flux.stats.pt.reverse],
     [L('面积加权动压','Area mean dynamic pressure'),'Pa',t=>t.q],
     [L('对来流总压恢复','Freestream total pressure recovery'),'1',t=>t.flux.recovery],
     [L('速度均匀性','Speed uniformity'),'1',t=>t.speedUniformity],
     [L('总压相对标准差','Pressure variation'),'1',t=>t.ptVariation],
     [L('60° 扇区总压畸变估计','60° distortion estimate'),'1',t=>t.zones.distortion?.value],
     [L('最差扇区起点','Worst sector start'),'°',t=>t.zones.distortion?.startDeg],
     [L('正向修正质量流量','Corrected forward mass flow'),'kg/s',t=>t.corrected],
     [L('输入转速的修正值','Corrected supplied RPM'),'rpm',t=>t.rpm],
     [L('动量通量 XYZ','Momentum flux XYZ'),'N',t=>t.momentum.map(v=>fmt(v)).join(', ')],
     [L('相对环境压力项 XYZ','Pressure term XYZ'),'N',t=>t.pressure?.map(v=>fmt(v)).join(', ')]
   ];
   return rows.map(([label,u,f])=>[label,u,f(a),f(b)]);
 }
 function renderProfiles(st){
   const zone=$('ProfileType').value==='radial',t=st.zones,rows=zone?t.radial:t.angular,max=zone?t.radius:360;
   $('Bins').innerHTML=report.table([zone?'r / m':'θ / °',L('片元','Cells'),'A / m²','ṁ / kg s⁻¹','Pt / Pa','Tt / K','Ma','V / m s⁻¹'],
      rows.map(z=>[fmt(z.from*max,4)+' – '+fmt(z.to*max,4),z.count,z.area,z.mass,z.pt,z.tt,z.Mach,z.speed]));
   const vals=rows.filter(q=>Number.isFinite(q.pt));
   if(!vals.length){$('Bars').textContent=L('缺少有效总压','No total pressures');return}
   const lo=Math.min(...vals.map(r=>r.pt)),hi=Math.max(...vals.map(r=>r.pt));
   $('Bars').innerHTML=`<svg viewBox="0 0 720 178"><g fill="#425a71" font-size="12"><text x="2" y="16">Pt / Pa</text><text x="2" y="38">${fmt(hi,6)}</text><text x="2" y="143">${fmt(lo,6)}</text>
      <text x="84" y="168">0</text><text x="694" y="168" text-anchor="end">${fmt(max,6)} ${zone?'m':'°'}</text></g>
      <path d="M84 30H694 M84 144H694" stroke="#d9e4eb"/>${vals.map(v=>{const h=2+110*(v.pt-lo)/(hi-lo||1);return `<rect x="${84+v.from*610}" width="${Math.max(.3,604/rows.length-1)}" y="${144-h}" height="${h}" fill="#137f7a"><title>${fmt(v.pt)} Pa</title></rect>`}).join('')}</svg>`;
 }
 function showStations(){
   warn('');state=null;attachment=null;$('Cards').replaceChildren();
   $('Results').hidden=true;$('Export').disabled=$('JSON').disabled=true;
   for(const id of ['APlot','BPlot','ASeal','BSeal'])$(id).replaceChildren();
   const a=prepare('A'),b=prepare('B'),r=D.compare(a,b,{gamma:current.post.references.gamma});
   const rows=metrics(a,b),diff=[
    [L('站间总压恢复系数 / 压比','Total pressure recovery / pressure ratio'),'1',r.ratio],
    [L('总压降','Total pressure loss'),'Pa',r.delta],[L('总压损失系数','Loss coefficient'),'1',r.qloss],
    [L('总温比','Total temperature ratio'),'1',r.tempRatio],[L('净流量差与平均流量之比','Flow mismatch'),'1',r.imbalance],
    [L('动量及压力通量轴向差','Axial momentum and pressure flux difference'),'N',r.axialFlux],
    [L('压气机等熵效率','Compressor efficiency'),'1',r.compressor],[L('涡轮等熵效率','Turbine efficiency'),'1',r.turbine],
    [L('发动机净推力','Engine net thrust'),'N',r.thrust]
   ];
   const along=[];
   for(const {g,components}of loaded){
      const matched=components.flatMap((t,i)=>t.sealed&&t.names.join(' / ')===a.scope?[i]:[]);
      if(g.axis===a.axis&&matched.length===1&&!a.rect&&a.closed&&M.dot(g.normal,a.normal)>.9999){
        const t=D.station(g,current.post.wall,{component:matched[0],sign:1,referencePt:current.post.references.pt_infty});
        along.push([t.location,t.flux.area,t.flux.net,t.pt,t.tt,t.flux.stats.mach.area,t.flux.recovery]);
      }
   }
   along.sort((u,v)=>u[0]-v[0]);
   const detail=[L('站位','Station'),L('单位','Unit'),a.label,b.label];
   const values=[['source',current.identity,'step',current.step],detail,...rows,[''],...diff,[''],['position_m','area_m2','net_mass_kg_s','pt_Pa','tt_K','Ma','pt_recovery'],...along];
   $('Cards').innerHTML=stat([[L('进口净流量','Inlet flow'),fmt(a.flux.net),'kg/s'],[L('出口净流量','Outlet flow'),fmt(b.flux.net),'kg/s'],
      [L('流量差','Flow mismatch'),pct(r.imbalance),L('进出平均为分母','Mean flow base')],
      [L('总压恢复','Recovery'),fmt(r.ratio),'Pt,B / Pt,A'],[L('总压降','Pressure drop'),fmt(r.delta),'Pa']]);
   $('Reason').textContent=r.cause.join(' ');
   $('Table').innerHTML=report.table(detail,rows);$('Pair').innerHTML=report.table([L('站间指标','Station pair'),L('单位','Unit'),L('结果','Result')],diff);
   $('Along').innerHTML=along.length?report.table(['X,Y,Z / m','A / m²','ṁ / kg s⁻¹','Pt / Pa','Tt / K','Ma','Pt / Pt∞'],along):
    L('需要同一内壁、相同法向的多个完整截面。','Same wall and orientation required.');
   const condition={reference_Pa:value('RefP'),reference_K:value('RefT'),ambient_Pa:value('Ambient'),speed_rpm:value('RPM'),basis:'mass-weighted positive flow, reverse separately'};
   attachment={schema:'CFDLens.DuctStudy/1',source:current.identity,step:current.step,condition,stationA:clean(a),stationB:clean(b),pair:r,rows,diff,along,
     limitations:'Sampled steady fields. No engine thrust, efficiency or certified distortion.'};
   state={a,b,values};
   $('Results').hidden=false;$('Export').disabled=$('JSON').disabled=false;
   redraw();
 }
 function redraw(){
    if(!state)return;
    renderChart(state.a,'A',$('Field').value);renderChart(state.b,'B',$('Field').value);
    renderProfiles($('ProfileSide').value==='A'?state.a:state.b);
 }

 const wrapped=fn=>()=>{try{fn()}catch(e){warn(e.message)}};
 function selectComponent(k){
   const i=+$(k+'Plane').value,comp=loaded[i].components;
   const r=comp.flatMap((a,j)=>a.sealed?[String(j)]:[]);
   $(k+'Region').innerHTML=options([...comp.map((a,j)=>[String(j),
     (a.sealed?L('闭合','Closed'):L('开放','Open'))+' '+(a.names.join(' / ')||'Ω '+(j+1))+' · '+fmt(a.area,5)+' m²']),
      ['all','整张截面（含外流）','All including outside flow']],r.length===1?r[0]:'');
 }
 function stationControls(k,i){
    return `<section class="ev-panel"><h2>${k==='A'?L('A · 上游','A · Upstream'):L('B · 下游','B · Downstream')}</h2>
      <div class="du-row">${pick(k+'Role',L('测站用途','Role'),roles,k==='A'?'inlet':'outlet')}
      ${pick(k+'Plane',L('真实截面','Saved plane'),loaded.map((t,j)=>[String(j),t.g.label]),String(i))}
      ${pick(k+'Sense',L('法向方向','Orientation'),[['1','沿原法向','As saved'],['-1','反转','Reverse']],'1')}</div>
      <div class="du-row">${pick(k+'Region',L('连通区域','Connected region'),[])}${field(k+'Rect',L('局部 Umin Umax Vmin Vmax · m','Local Umin Umax Vmin Vmax · m'),'','text')}</div>
      <details><summary>${L('径向基准与投影坐标','Radial origin and plane axes')}</summary>${field(k+'Center',L('周向中心 XYZ · m，空值用面积形心','XYZ center in m, default area centroid'),'','text')}
        <p id="du${k}Axes"></p></details>
      <p id="du${k}Seal"></p>
      <div class="du-plot" id="du${k}Plot"></div><div id="du${k}Probe" class="du-probe"></div></section>`;
 }
 async function open(doc){
    const key=++seq;
    if(current!==doc){current=doc;state=null;attachment=doc.projectDuct||null;loaded=[]}
    host.innerHTML=title()+'<div id="duStatus" class="ar-hint" role="status"></div><div id="duBody"></div>';
    const auxiliary=document.createElement('section');host.append(auxiliary);
    window.CFDRotor.mount({host:auxiliary,T,esc,save});
    $('Post').onclick=()=>go('post');
    $('Export').disabled=$('JSON').disabled=true;
    const data=doc?.post;
    if(!data?.planes?.length||!doc.identity){warn(L('请打开已保存的本机工程，在云图中取两个流道横截面。需要片元面积、法向、三维速度和密度。','Open a reviewed case and extract two duct sections with areas, normals, three velocities and density.'));return}
    const local=[];
    try{
       for(let i=0;i<data.planes.length;i++){
          const q=data.planes[i];warn(L('核实截面 ','Verifying stations ')+(i+1)+' / '+data.planes.length);
          const g=q.lazy?await q.load():q;
          if(seq!==key)return;
          if(q.lazy)data.planes[i]=g;
          if(!g.f?.density||!g.f?.w||!g.f?.u||!g.f?.v)continue;
          local.push({g,components:D.connected(g,data.wall)});
       }
       if(seq!==key)return;
       loaded=local.sort((a,b)=>a.g.axis.localeCompare(b.g.axis)||a.g.pos-b.g.pos);
       if(loaded.length<2){warn(L('当前具备流量积分条件的真实截面少于两处。请在桌面云图中新增截面。','Fewer than two eligible sections. Extract another in Desktop.'));return}
       const good=loaded.flatMap((o,i)=>o.components.some(t=>t.sealed)?[i]:[]);
       const i=good[0]??0,j=good.find(t=>t!==i&&loaded[t].g.axis===loaded[i].g.axis)??(i===0?1:0);
       $('Body').innerHTML=`<p class="ar-hint">${L('沿流动方向统一为正。通过共享边分区，再用同一相邻体单元和原壁面交段核对闭合。整平面可能包含外流，仅作局部统计。','Both planes point downstream. Regions are connected by shared edges and verified against wall intersections. Whole planes can include external air.')}</p>
       <section class="ev-panel du-row">
       ${pick('Field',L('截面显示','Section field'),[['speed','速度 m/s','Speed m/s'],['pt','绝对总压 Pa','Total pressure Pa'],['tt','总温 K','Total temperature K'],['mach','马赫数','Mach'],['vn','法向速度 m/s','Normal speed m/s'],['massflow','片元流量 kg/s','Piece flow kg/s']])}
       ${field('RefT',L('修正温标 K','Correction K'),288.15)}${field('RefP',L('修正压力 Pa','Reference Pa'),101325)}
       ${field('Ambient',L('环境绝压 Pa','Ambient Pa'),data.references.P)}${field('RPM',L('实测转速 rpm','Measured RPM'))}
       ${field('Bands',L('径向分区','Rings'),8)}${field('Sectors',L('周向分区','Sectors'),12)}
       ${action('Go','重新积分','Integrate',true)}</section>
       <div id="duCards"></div><div class="du-grid">${stationControls('A',i)+stationControls('B',j)}</div>
       <div id="duResults" hidden><div class="du-grid">
          <section class="ev-panel"><h2>${L('两个站位的原始积分','Station integrals')}</h2><div id="duTable"></div></section>
          <section class="ev-panel"><h2>${L('通道总压与流量变化','Duct losses and flow balance')}</h2>
          <p class="ar-hint" id="duReason"></p><div id="duPair"></div>
          <h3>${L('同一通道的沿程变化','Streamwise stations')}</h3><div id="duAlong"></div></section></div>
          <div class="ev-panel"><div class="du-row"><h2>${L('分布与畸变','Profiles and distortion')}</h2>
            ${pick('ProfileSide',L('测站','Station'),[['A','A'],['B','B']],'B')}
            ${pick('ProfileType',L('方向','Profile'),[['radial','径向','Radial'],['angular','周向','Circumferential']])}
            ${action('ProfileCSV','导出分布','Profile CSV')}</div>
          <div class="du-grid"><div id="duBars"></div><div id="duBins"></div></div></div>
       </div>
       <details class="ev-panel"><summary>${L('计算定义与限制','Definitions and limitations')}</summary>
       <p>${L('各站法向均指向下游。ṁ = Σρ(V·n)A。正向与反向流量分别累计绝对值，净流量为二者之差。总压、总温取正向质量流量加权均值。回流单列，避免正负抵消。','Both normals point downstream. Signed mass equals Σρ(V·n)A, forward minus reverse magnitudes. Total states use forward weights, reverse flow is separate.')}</p>
       <p>${L('站间总压恢复 Pt,B/Pt,A。总压损失系数 (Pt,A − Pt,B)/qA，qA 为进口面积平均动压。相对流量差使用进出口净流量绝对值的平均数作分母。','Recovery Pt,B/Pt,A. Loss (Pt,A − Pt,B)/area mean qA. Flow mismatch is divided by the average net flow magnitude.')}</p>
       <p>ṁcorr = ṁ+ √(Tt/Tref)/(Pt/Pref)　·　Ncorr = N/√(Tt/Tref)　·　${L('修正条件可改，默认 288.15 K 与 101325 Pa 为报告约定。未提供转速不计算。','Correction convention defaults to 288.15 K, 101325 Pa. Supply measured speed for corrected RPM.')}</p>
       <p>${L('速度均匀性是 1 − 面积平均绝对偏差 / (2|面积均值|)。总压畸变为 60° 最低扇区与全截面面积均值的差除以平均动压。相位每 10° 取一次，按片元形心分箱，稀疏扇区停止评价。没有执行适航标准测耙评定。','Uniformity is 1 minus area MAD / (2 |area mean|). Distortion uses the lowest 60° area mean, 10° increments and centroid binning divided by mean q. No certification assessment.')}</p>
       <p>${L('通量差按 Σ[ρ(V·n)V + (pabs − pamb)n]A 的出口减进口，沿两截面形心连线投影。尚未计入全部壁面、外力和支流。压气机、涡轮效率需实际做功及绝热证据，贯通式短舱停用。','Momentum and pressure flux difference uses downstream normals and the station centroid axis. Wall forces and additional streams are incomplete. Powered-machine outputs are withheld for through-flow nacelles.')}</p>
       <p>${L('“局部 U、V”框按面内坐标精确裁剪片元。触及原始数据缺口时不外推，局部选区不作完整通道性能评价。','Rectangles clip actual polygons in local coordinates. Partial samples cannot certify a complete duct.')}</p></details>`;
       const refresh=k=>{
          selectComponent(k);
          const q=loaded[+$(k+'Plane').value].g;
          $(k+'Axes').textContent=['origin','u','w','normal'].map((t,i)=>['O','U','V','n'][i]+' = '+q[t].map(x=>fmt(x)).join(', ')).join('   ');
       };
       for(const k of ['A','B']){
          refresh(k);$(k+'Plane').onchange=wrapped(()=>{refresh(k);showStations()});
       }
       for(const el of host.querySelectorAll('#duBody input,#duBody select')){
          if(el.onchange)continue;
          el.onchange=wrapped(['duField','duProfileSide','duProfileType'].includes(el.id)?redraw:showStations);
          if(el.tagName==='INPUT')el.oninput=()=>{attachment=null;state=null;$('Export').disabled=$('JSON').disabled=true;$('Results').hidden=true;$('Cards').replaceChildren();warn(L('设置已变动，请重新积分。','Inputs changed. Recalculate.'))};
       }
       $('Go').onclick=wrapped(showStations);
       $('Export').onclick=()=>save(report.csv(state.values),'CFDLens-Stations.csv','text/csv');
       $('JSON').onclick=()=>save(JSON.stringify(attachment,null,2),'CFDLens-Duct.json','application/json');
       $('ProfileCSV').onclick=()=>{
          const rows=[['source','step','plane','type','start','end','area_m2','mass_kg_s','pt_forward_Pa','tt_forward_K','Ma_area','speed_forward']];
          for(const st of [state.a,state.b])for(const k of ['radial','angular']){
             const max=k==='radial'?st.zones.radius:360;
             for(const a of st.zones[k])rows.push([st.source,st.step,st.label,k,a.from*max,a.to*max,a.area,a.mass,a.pt,a.tt,a.Mach,a.speed]);
          }
          save(report.csv(rows),'CFDLens-Profiles.csv','text/csv');
       };
       showStations();
    }catch(e){if(key===seq)warn(e.message)}
 }
 return {open,stop:()=>{++seq;loaded=[];state=null;current?.post?.dropDerived?.();host.replaceChildren()},attachment:doc=>doc===current?attachment:null};
};
