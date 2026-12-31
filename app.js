/* CFDLens, a bilingual local viewer for steady external-flow evidence. */
'use strict';
(()=>{
 const $=id=>document.getElementById(id),list=s=>[...document.querySelectorAll(s)];
 const R=window.CFDReview,I=window.CFDInput,samples=window.CFDLensSamples;
 const t17=Object.keys(samples).filter(k=>samples[k].family==='T17'), selected=new URLSearchParams(location.search);
 const labels={cp:['Pressure coefficient','压力系数'],mach:['Mach number','马赫数'],pressure:['Gauge pressure','表压'],
   lift_density:['Lift per area','升力面密度'],drag_density:['Drag per area','阻力面密度'],speed:['Speed','速度模'],
   yplus:['Wall y⁺','壁面 y⁺'],shear:['Wall shear','壁面剪切'],temperature:['Temperature','温度'],density:['Density','密度'],
   u:['X velocity','X 向速度'],v:['Y velocity','Y 向速度'],w:['Z velocity','Z 向速度'],p_abs:['Absolute pressure','绝对压力'],
   wall_distance:['Wall distance','壁面距离'],p_kinematic:['Kinematic pressure','运动压力'],stream_velocity:['Streamwise velocity','流向速度']};
 const errorText={offline:['Unable to load the field. Check the connection and retry.','场数据下载失败，请检查网络并重试。'],browser:['Open this page locally in a current version of Edge or Chrome.','请用新版 Edge 或 Chrome 在本机打开此页。'],
   steps:['Iterations must be non-negative consecutive integers in increasing order. Check for a restart or a gap.','步号须为非负且连续递增的整数。请检查重启、重复和断行。'],
   history:['Monitor values disagree with their saved summary. Check the final window and the selected series.','曲线与已存摘要不一致。请核对末窗、保存步和监视器。'],
   length:['Provide 1 to 100,000 data rows.','请提供 1 到 100,000 行数值。'],
   header:['Include iteration, CL and CD once each. Each normalized residual needs a unique res:Name.','表头应包含不重复的 iteration、CL 和 CD。每个归一化残差用唯一的 res:名称，名称用英文。'],
   number:['Every value must be a finite decimal number. Empty cells and NaN are invalid.','数值必须为有限十进制数。请检查空值、NaN 和异常量级。'],
   format:['Check the CSV columns, or open a supported JSON report.','检查 CSV 列或打开支持的 JSON 报告。'],
   report:['Expected a complete FoamLab 0.10.0 report with saved fields or external-flow histories.','需要带封存场或外流曲线的 FoamLab 0.10.0 完整报告。'],
   digest:['The bytes do not match the report digest. Export a fresh report.','数据与报告内的摘要不一致，请重新导出。'],
   source:['The archived source, region or saved step does not match.','归档来源、区域或保存步不匹配。'],
   size:['The file or a decoded block exceeds the viewer limit.','文件或解压后的数据超过浏览上限。'],
   mesh:['A field is inconsistent with its geometry, IDs or units.','字段的几何、原号或单位核对失败。'],
   pair:['The two stored meshes do not match exactly. No difference was drawn.','两份网格未严格对应，未画差值。']};
 const strings={
   navOverview:['Review','工况复核'],navDiagnosis:['Diagnosis','自动诊断'],dxExport:['Evidence CSV','诊断证据 CSV'],navCompare:['Compare','工况对比'],navMethod:['Methods','检查依据'],openLabel:['Open data','打开数据'],
   caseLabel:['Example','案例'],wall:['3D wall','三维壁面'],cut:['2D cut','二维截面'],min:['Min','最小值'],max:['Max','最大值'],
   saveField:['Field CSV','导出场值'],chartTitle:['Force history','升阻力历史'],full:['All steps','全部'],tail:['Last 50','末 50 步'],
   saveSeries:['Export monitors','导出曲线'],saveHTML:['Save review HTML','导出复核网页'],saveReport:['Review JSON','复核数据 JSON'],
   swap:['Swap A / B','交换 A / B'],pairTitle:['Choose two runs','选择两个工况'],
   openTitle:['Open local data','打开本机数据'],browse:['Choose file','选择文件'],example:['Get sample CSV','下载 CSV 示例'],
   compareTitle:['T17    /    11 GPU runs    /    one grid','T17    /    11 个 GPU 工况    /    同一网格'],
   cmpHeading:['Which runs can you compare?','哪些工况可以直接比较？'],cmpFacts:['36 angle pairs, 3 speed pairs and 16 pairs with two changes.','36 对只改迎角，3 对只改来流速度，另外 16 对同时改变两项。']
 };
 let zh=selected.get('lang')==='zh'||!selected.has('lang')&&(!!$('desktop')||/^zh/i.test(navigator.language)),mode='overview',code='a40m20',custom=null,a=null,stats=null,view='wall',field='lift_density',
     group=-1,token=0,fileEpoch=0,tail=false,compareDelta=false,A='a59m20',B='a60m20',compareMetric='ld',drawing=false;
 const T=(en,cn)=>zh?cn:en,F=k=>T(...(labels[k]||[k,k])),pick=(e,c)=>T(e,c);
 const esc=x=>String(x??'').replace(/[<>&"']/g,v=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[v]));
 const text=(id,v)=>$(id).textContent=v,html=(id,v)=>$(id).innerHTML=v;
 const fixed=(x,n=5)=>Number.isFinite(x)?(x&&Math.abs(x)<10**(-n)?x.toExponential(2):x.toFixed(n)):'—';
 const fmt=(x,n=5)=>Number.isFinite(x)?String(Number(x.toPrecision(n))):'—';
 const signed=(x,n=6)=>Number.isFinite(x)?(x>0?'+':'')+fixed(x,n):'—';
 const value=(x,n=8)=>Number.isFinite(x)?(Math.abs(x)>=1e5||Math.abs(x)<.0001&&x!==0?x.toExponential(3):fmt(x,n)):'—';
 const comma=v=>Number.isFinite(v)?v.toLocaleString('en-US'):'—';
 const option=(word,v)=>`<option value="${esc(v)}">${esc(word)}</option>`;
 const metric=(name,v)=>`<div class="metric"><small>${esc(name)}</small><strong>${esc(v)}</strong></div>`;
 const state=(k,title)=>`<span class="state ${k}">${esc(title||({fail:T('Above limit','超限'),pass:T('Within limit','限内'),missing:T('Missing','缺数据')})[k])}</span>`;
 const setPressed=(btn,yes)=>btn.setAttribute('aria-pressed',String(yes));
 const hint=(id,s)=>{$(id).title=s;$(id).setAttribute('aria-label',s)};
 const table=(cols,rows)=>`<div class="scroll"><table><thead><tr>${cols.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const sampleName=d=>d.family==='T17'?`T17  ·  ${fixed(d.alpha,2)}°  ·  Ma ${fixed(d.mach,2)}`:T('V1  ·  Fastback  ·  25 m/s','V1  ·  溜背车  ·  25 m/s');
 const lift=(d)=>d.family==='V1'?T('Fastback car','溜背车'):T('Transport half-model','运输机半模');
 const fieldView=new CFDField($('model'),probe);
 const hasField=(d,k)=>Boolean(d?.maps?.[k]||d?.cache?.[k]);
 const groupName=g=>({AirframeFaces0:T('Airframe','机体'),BodyFaces:T('Body','车身'),TireFrontFaces:T('Front wheel','前轮'),TireRearFaces:T('Rear wheel','后轮')})[g]||g;
 function save(body,filename,mime='text/plain'){
   const u=URL.createObjectURL(new Blob([body],{type:mime+';charset=utf-8'}));
   const link=document.createElement('a');link.href=u;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(u),30000);
 }
 const guide=window.CFDGuide({T,esc,fieldName:F,selectEvidence,go,save});
 const polarUI=window.CFDPolarUI({T,esc,save,go});
 const ductUI=window.CFDEngineRoom({T,esc,save,go});
 const reporting=window.CFDAeroReport({T,go,esc,save,ductUI,polarUI,rawFor:I.rawFor});
 async function reopenProject(file){
    const stage=++fileEpoch;
    const {raw,cfg,digest}=await CFDReportFiles.readProject(file);
    const d=await I.report(raw);
    if(stage!==fileEpoch)return;
    if(!d.identity||d.identity!==cfg.source||d.step!==cfg.step||d.run!==cfg.run||cfg.schema!=='CFDLens.SavedState/1')throw Error('工程标识或保存步不一致。');
    d.figures=cfg.figures;d.reportStyle=cfg.template;
    if(cfg.duct?.source===d.identity&&cfg.duct.step===d.step&&Array.isArray(cfg.duct.rows)&&Array.isArray(cfg.duct.diff))d.projectDuct=cfg.duct;
    if(cfg.wind?.raw&&typeof cfg.wind.raw==='string'&&cfg.wind.raw.length<=5242880)d.tunnelSession=cfg.wind;
    d.fileDigest=digest;d.projectPlayback=true;
    CFDDiagnostics.diagnose(d,zh?'zh':'en');custom=d;translations();await choose('custom');
    await go('post',true);
    if(cfg.scene)await postUI.restore(cfg.scene);
 }
 reporting.attach(reopenProject);
 const postUI=window.CFDPostUI({T,esc,save,go,loadSample:(r,k)=>I.sample(r,k)});
 const engineeringUI=window.CFDEngineeringUI({T,esc,save,go,jump:selectEvidence,
   locate:async loc=>{const previous=a;await go('post');if(a!==previous)throw Error('record changed');await postUI.locate(previous,loc)}});
 const meshUI=window.CFDMeshUI({esc,save,selectEvidence});
 const linked=window.CFDWallUI({T,esc,save,go,selectEvidence,meshUI});
 document.addEventListener('cfdlens:worksheet',()=>{if(mode==='mesh')linked.render(a,mode,compareDelta)});
 function reevaluate(){
   const label=code==='custom'?a.name:sampleName(a);
   const r=guide.audit(a,zh?'zh':'en',label,compareDelta);
   $('dxExport').hidden=!r.issues.length||!['diagnosis','overview'].includes(mode);
   if(mode==='diagnosis')guide.render();
   linked.render(a,mode,compareDelta);
   return r;
 }
 function addPath(){
   const list=guide.report.issues;
   const b=document.createElement('button');b.className='dx-jump';b.id='diagnoseNow';
   b.innerHTML=`<b>${T('Open diagnosis','查看自动诊断')}</b><span>${list.length?T(list.length+' findings',list.length+' 条提示'):T('Scope','检查范围')}</span>`;
   b.onclick=()=>guide.open();$('decision').appendChild(b);
 }
 async function selectEvidence(q){
   const epoch=a;
   if(q.target==='feedback'){
     linked.open(a,q.index);return;
   }
   if(q.target==='peak'){
     go('overview');await inspect('peak');return;
   }
   if(q.target==='field'&&hasField(a,q.map)){
     compareDelta=false;view=q.map;field=q.field;group=-1;
     go('overview');heading();reevaluate();verdict();await draw(true);
     if(a!==epoch||drawing||!fieldView.a||field!==q.field||view!==q.map)return;
     if(Number.isInteger(q.index)&&q.index>=0&&q.index<fieldView.a.ids.length){
       if(q.patch&&field==='yplus'&&view==='wall')fieldView.markPatch(q.patch,q.fitPatch);
       fieldView.select(q.index);focusValue();$('fields').scrollIntoView({block:'center'});
       if(q.cut)document.dispatchEvent(new CustomEvent('cfdlens:section-hint',{detail:{...q.cut,run:a.run}}));
     }
     return;
   }
   if(['loads','eq'].includes(q.target)){
     go('overview');inspect(q.target);
     if(q.windowSize){tail=false;trends()}
     if(q.target==='eq'&&q.series){
       const row=[...$('resid').querySelectorAll('tbody tr')].find(tr=>tr.cells[0]?.textContent===q.series);
       if(row){row.classList.add('highlightEq');row.scrollIntoView({block:'center'})}
     }
   }
 }
 function evidenceOnly(){
   const diag=guide.report;
   const div=$('noField');
   div.classList.add('dx-log');
   const log=a.foamLog;
   const columns=[T('Field','字段'),T('Time label','时间标签'),T('First initial','首个初值'),T('Last final','最后终值'),T('Iterations','迭代数'),T('Calls','调用数')];
   const fields=log?.segments?.at(-1)?.fields||[];
   const rows=fields.map(f=>{
     const z=f.tail?.at(-1);if(!z)return null;
     return [esc(f.name),esc(z.label),value(z.initial),value(z.final),esc(z.iterations),esc(z.calls)];
   }).filter(Boolean);
   const tips=diag.issues.slice(0,6).map(q=>`<button class="plain" data-openissue="${esc(q.code)}">${esc(q.symptom)}</button>`).join('');
   div.innerHTML=`<div class="overline">${log?T('Log evidence','日志证据'):T('Evidence from a saved run','求解过程记录')}</div><h2>${esc(diag.scope)}</h2>
   <p>${a.noFrame?.note?esc(a.noFrame.note):T('No registered spatial field in this input. No contours are inferred.','此输入不含可定位的空间场，不推算云图。')}</p>
   ${a.monitorHistory?'<p>'+T('Use Desktop to reopen this record or analyze the original SIM. Previously saved matching cuts are checked first when a new plane is unavailable.','请在桌面版重开这条记录或重新分析原始 SIM。无法取得新截面时，程序会检查同源、同一步的历史截面。')+'</p>':''}
   ${rows.length?table(columns,rows):''}${tips}`;
   for(const b of div.querySelectorAll('[data-openissue]'))b.onclick=()=>guide.open(b.dataset.openissue);
 }
 function caseText(){
   const r=guide.report;
   const head=r.issues[0],counts=r.issues.filter(t=>t.severity!=='missing');
   const kind=counts.some(x=>x.severity==='fail')?'fail':counts.length?'warning':'missing';
   const label=head?kind==='fail'?T('Check failed','存在未通过项'):kind==='warning'?T('Review required','需要复核'):T('Evidence missing','证据不足'):T('Limited scope','有限检查');
   const summary=`<div>${state(kind,label)}</div><h2>${esc(guide.first())}</h2>`+
      `<p class="note">${esc(head?.impact||r.scope)}</p>
      <div class="dx-facts">${r.facts.slice(0,6).map(y=>`<div><small>${esc(y.label)}</small><b>${esc(y.value)}</b></div>`).join('')}</div>
      <p class="next">${esc(head?.actions[0]||T('Verify full-case context and missing quantities before any engineering decision.','作出工程判断前，请核对适用范围及缺失量。'))}</p>`;
   html('decision',summary);addPath();
 }
 function reviewBasisNote(){
   if(a.foamLog)return T('Linear solver output is checked within its own run segment. A Time label alone does not establish physical time.',
     '按独立运行段检查线性求解输出。仅凭 Time 标签不能确定物理时间。');
   if(a.foam)return T('The saved flux screen uses the mean of external inflow and outflow as its denominator. Volume and mass fluxes retain their original units.',
     '存档通量初筛以外部流入与流出量的均值为分母，保留体积与质量通量各自的量纲。');
   if(a.replay)return T('The reader keeps recorded checkpoints and log endpoints separate. Unverified residual definitions are excluded from normalized checks.',
     '保存步与日志末步分开记录。归一化依据不足的残差不参与定常方程判据。');
   return null;
 }
 function warning(err){
   const msg=T(...(errorText[err.message]||[ 'The file could not be read. Review the format and export again.','读取失败。请检查数据格式并重新导出。']));
   text('alert',T('Could not open data. ','无法打开数据。')+msg+' '+T('Check the label of the currently displayed record.','请留意当前显示的工况名称。'));
   $('alert').hidden=false;
 }
 function translations(){
   text('zipText',T('Windows ZIP · x64','下载桌面版 ZIP'));
   text('appBenefits',T('Use Desktop for direct SIM input or new cuts.','读取 SIM、重新取面请用桌面版。'));
   text('helpTitle',T('Installation','安装说明'));
   text('installNote',T('Extract the ZIP into a writable folder, then open CFDLens.exe. Use Analyze CFD case. Requires WebView2 and .NET Framework 4.8. Verify the supplied SHA-256. The build is unsigned.','下载 ZIP 并完整解压到可写目录，打开 CFDLens.exe。点「一键工程分析」选择 SIM。需要 WebView2 和 .NET Framework 4.8。此构建未签名，请核对随附 SHA-256。'));
   text('simLink',T('Opening SIM files on Windows','Windows 如何打开 SIM'));
   text('moreDesktop',T('Release notes','版本说明'));
   $('simLink').onclick=()=>{$('openDialog').close();$('getHelp').open=true};

   document.documentElement.lang=zh?'zh-CN':'en';document.title=T('CFDLens Web 0.4.1 · Aero · Review CFD results','CFDLens Web 0.4.1 · Aero · 流场复核台');
   for(const [id,v] of Object.entries(strings))text(id,T(...v));
   text('navReports',T('Reports','工程报告'));
   text('navPolar',T('Polars','气动对比'));
   text('navEngine',T('Propulsion','发动机'));
   text('navMesh',T('Mesh design','网格设计'));
   text('navContours',T('3D post','云图 · 后处理'));
   text('navEngineering',T('Verify','工程验证'));
   hint('navContours',T('Show the current field, 3D walls and 2D cuts','查看当前云图、三维壁面和二维截面'));
   text('wallTemplate',T('Wall CSV example','壁面 Y⁺ 表模板'));
   text('wallDemo',T('Try Y⁺ sizing','试用 Y⁺ 联动'));
   text('ypProbe',T('Size this face','此面反算'));
   hint('navMesh',T('Mesh design and boundary layers','网格设计与边界层计算'));
   text('focusValue',T('Focus','放大选点'));
   text('lang',T('中文','English'));$('lang').lang=T('zh-CN','en');
   $('lang').title=T('Switch to Chinese','切换为英文');
   hint('group',T('Wall group','壁面分组'));hint('quant',T('Field','物理量'));hint('grid',T('Show mesh edges','显示网格线'));
   hint('plus',T('Zoom in','放大'));hint('minus',T('Zoom out','缩小'));hint('reset',T('Fit view','重置视图'));
   hint('model',T('Field. Use arrow keys to move, + or − to zoom and 0 to reset.','场图。方向键移动，+ 或 − 缩放，0 重置。'));
   hint('pickA',T('Baseline A','基准 A'));hint('pickB',T('Comparison B','对比 B'));
   document.querySelector('nav').setAttribute('aria-label',T('Workspace','工作区'));
   document.querySelector('.close').setAttribute('aria-label',T('Close','关闭'));
   const options=['a40m20','a60m20','car',...t17.filter(k=>!['a40m20','a60m20'].includes(k))];
   html('case',options.map(k=>option(sampleName(samples[k])+(samples[k].maps?'':T('  ·  history','  ·  曲线')),k)).join('')+
     (custom?option(T('Local file','本地文件')+' · '+custom.name,'custom'):''));
   $('case').value=code;
   for(const id of ['pickA','pickB'])html(id,t17.map(k=>option(sampleName(samples[k]),k)).join(''));
   html('openCopy',`<p>${T('Files stay in this browser tab. Opening a file does not launch a solver.','文件只在当前浏览器标签内读取。打开时不启动求解器。')}</p>
   <h3>${T('Monitor CSV · up to 12 MiB','监视器 CSV · 上限 12 MiB')}</h3>
   <p>${T('Use consecutive iterations and dimensionless coefficients. Include one res: column per normalized equation. Omit these columns for a load-only check.','按连续步号给出无量纲升阻力系数。每个已归一化的方程加一列 res:。仅查载荷时可省略这些列。')}</p>
   <code>iteration,CL,CD,res:Continuity,res:X-momentum</code>
   <p>${T('Column order is flexible. Optional signed splits are CLp, CLf, CDp, CDf and the pitching moment CM.','列顺序可变。可选带符号分项 CLp、CLf、CDp、CDf，以及俯仰力矩系数 CM。')}</p>
   <h3>${T('Local wall Y⁺ table · up to 12 MiB','局部壁面 Y⁺ 表 · 上限 12 MiB')}</h3>
   <p>${T('One step per table. Supply group, face, yplus and matched wall_distance_m or tau_w_pa, rho_kg_m3 and mu_pa_s. Use total_m for thickness and geometric, tanh or unknown for mode. The template is a synthetic exercise.',
     '每份表只含一个保存步。必填 group、face、yplus，推荐提供配对壁距 wall_distance_m，或给出 tau_w_pa、rho_kg_m3、mu_pa_s。总厚度 total_m 使用米，增长模式 mode 填 geometric、tanh 或 unknown。模板为合成练习。')}</p>
   <h3>${T('OpenFOAM text log · up to 12 MiB','OpenFOAM 文本日志 · 上限 12 MiB')}</h3>
   <p>${T('Choose a UTF-8 solver or checkMesh log. Gzip is supported up to 12 MiB after decompression. Drag log.* here if needed.','选择 UTF-8 求解日志或 checkMesh 日志，支持解压后不超过 12 MiB 的 gzip 日志。可直接拖入 log.*。')}</p>
   <h3>${T('Desktop report · up to 96 MiB','桌面分析报告 · 上限 96 MiB')}</h3>
   <p>${T('Open a CFDLens Desktop full JSON report or FoamLab export to inspect compatible saved fields and histories. For native SIM files use Desktop.','选择 CFDLens Desktop 或 FoamLab 导出的完整 JSON 报告，可查看兼容的封存场与曲线。原始 SIM 文件请用桌面版。')}</p>`);
   text('scope',T('CFDLens 0.4.1   ·   Local analysis   ·   Engineering review required','CFDLens 0.4.1   ·   本地分析   ·   需工程师复核'));
 }
 function showQuality(){
   const names={source:['Source and step','来源和保存步'],gas:['Fluid properties','流体物性'],scale:['Reference values','参考量'],axes:['Force axes','力轴'],mesh:['Mesh identity','网格一致性'],walls:['Force surfaces','受力面'],mach:['Mach number','马赫数'],speed:['Speed','速度'],plane:['Section','截面'],cl_sum:['Lift components','升力分项'],cd_sum:['Drag components','阻力分项'],parts:['Components','部件'],fields:['Field coverage','场值覆盖'],cl_window:['Lift stability','升力稳定性'],cd_window:['Drag stability','阻力稳定性'],equations:['Equation residuals','方程残差'],mass:['Mass balance','质量收支'],yplus:['Wall y⁺ coverage','壁面 y⁺ 覆盖'],pressure:['Pressure peak','压力峰'],window:['History window','历史窗口'],reference:['Matched experiment','同条件实测']};
   const checks=Object.entries(a.checks||{});
   const valid=checks.length===20&&checks.every(([k,v])=>Object.hasOwn(names,k)&&['PASS','FAIL','MISSING'].includes(v))&&checks.filter(([k])=>['speed','mach'].includes(k)).length===1;
   $('screenCard').hidden=!valid;
   if(!valid){html('checkItems','');return}
   const n=k=>checks.filter(t=>t[1]===k).length;
   text('checkTitle',T('Engineering quality review','工程质量评估'));
   text('summaryCount',T(n('PASS')+' passed · '+n('FAIL')+' failed · '+n('MISSING')+' missing',n('PASS')+' 项通过 · '+n('FAIL')+' 项未通过 · '+n('MISSING')+' 项缺证'));
   text('checkOrigin',(code==='custom'?T('From the imported report. The original SIM was not rechecked.','依据导入报告，未重读 SIM 原档。'):T('From the archived case.','依据封存记录。'))+T(' Review failed checks and missing evidence before using the results.',' 请先复查未通过项并补齐缺失证据，再判断结果是否适用。'));
   html('checkItems',checks.sort((x,y)=>(x[1]==='PASS')-(y[1]==='PASS')).map(([k,v])=>'<div>'+T(...names[k])+state(v.toLowerCase(),v==='PASS'?T('Pass','通过'):v==='FAIL'?T('Failed','未通过'):T('Missing','缺证'))+'</div>').join(''));
 }
 function heading(){
   showQuality();
   $('deltaBar').hidden=!compareDelta;
   if(compareDelta){
     html('deltaBar','<strong>'+T('Field only · 6° minus 4°. All readings outside the map describe 4°.','仅场图显示 6° 减 4° 的差值。其余检查和曲线均为 4° 基准。')+'</strong><button id="restore">'+T('Exit difference','退出差值')+'</button>');
     $('restore').onclick=()=>choose('a40m20',false,view);
   }
   const src=code==='custom'?T('Local file','本地文件')+' / '+a.family:T('Computed example','数值计算示例')+'   /   '+a.family;
   text('source',src+(compareDelta?T('   /   Field difference','   /   场差值'):''));
   text('heading',code==='custom'?a.name:lift(a)+(a.family==='T17'?'  ·  '+fixed(a.alpha,2)+'°':''));
   const bits=[];
   if(Number.isFinite(a.mach))bits.push('Ma '+(code==='custom'?fmt(a.mach,7):fixed(a.mach,2)));
   else if(Number.isFinite(a.speed))bits.push(fmt(a.speed)+' m/s');
   if(code==='custom'&&Number.isFinite(a.alpha))bits.push('α '+fmt(a.alpha)+'°');
   if(a.cells)bits.push(comma(a.cells)+T(' cells',' 个单元'));
   if(a.foamLog)bits.push(comma(a.foamLog.lines)+T(' lines',' 行'));
   if(a.wallTable)bits.push(comma(a.mesh.rowCount)+T(' wall rows',' 条壁面数据'));
   if(a.step!=null)bits.push(T('Step ','第 ')+a.step+T('',' 步'));
   if(a.monitorHistory)bits.push('CL / CD '+a.monitorHistory.paired+T(' paired steps',' 步配对'));
   if(stats)bits.push(T('Screen ','检查 ')+stats.first+'–'+stats.end);
   else if(!a.foamLog&&!a.replay&&!a.wallTable&&!a.monitorHistory)bits.push(T('Saved fields only','只含封存场'));
   html('overviewFacts',bits.map(v=>`<span>${esc(v)}</span>`).join(''));
   $('case').value=code;
 }
 function rule(id,status,name,note){
   return `<button class="rule" data-act="${id}"><span class="dot ${status}">${({pass:'✓',fail:'!',missing:'?'})[status]}</span><span><strong>${esc(name)}</strong><small>${esc(note)}</small></span><b>›</b></button>`;
 }
 function verdict(){
   reevaluate();
   if(!stats){caseText();return}
   const s=stats,p=a.pressure,L=s?.loads||'missing',E=s?.res||'missing',
    P=p?p.above_gate>0?'fail':'pass':'missing',M=Number.isFinite(a.mass)?a.mass<=R.limits.mass?'pass':'fail':'missing';
   const stopped=[L,E,P,M].includes('fail'),incomplete=[L,E].includes('missing');
   const result=stopped||guide.report.status==='fail'?T('Review required','有项目需复查'):incomplete?T('Missing data','缺少证据'):T('Monitor check only','仅监视器检查');
   let head;
   if(a.replay?.temperature?.stopped||a.replay?.interrupted||guide.report.issues[0]?.priority<10)head=esc(guide.first());
   else if(L==='pass'&&E==='fail')head=T('Loads are stable. Residuals still exceed the limit.','升阻力已平稳，残差仍然超限。');
   else if(L==='fail')head=T('The force history is still changing.','升阻力仍在变化。');
   else if(E==='fail')head=T('At least one equation misses the residual limit.','部分方程的残差仍超限。');
   else if(P==='fail')head=T('Inspect the local pressure peak.','请复查局部压力峰。');
   else if(M==='fail')head=T('Check the boundary flow rates.','请复查边界流量。');
   else if(incomplete)head=T('More monitor evidence is needed.','需要补充监视器数据。');
   else head=T('The supplied monitor windows pass. Check the physics next.','所给监视器窗口通过，仍需复核物理条件。');
   const loadNote=!s?T('No histories','无曲线'):L==='missing'?T('Need at least 150 consecutive steps','需至少 150 个连续步'):
      T('Range  ','极差  ')+'CL '+value(s.cl.range,3)+'  ·  CD '+value(s.cd.range,3);
   const eqNote=E==='missing'?T('Need 50 steps and normalized equations','需 50 步及归一化方程列'):T(`${s.failed} of ${s.residuals.length} exceed 0.001`,`${s.residuals.length} 个方程中 ${s.failed} 个超过 0.001`);
   const note=p?T(`Cp ${fixed(p.maximum,3)}   ·   face ${p.face}`,`Cp ${fixed(p.maximum,3)}   ·   面 ${p.face}`):
     a.displayWall?T('Wall data shown · separate peak check pending','已显示壁面场，峰值判据未核实'):T('No verified wall pressure screen','缺少已核实的壁面压力筛查');
   const next=compareDelta?T('Read the 4° checks and the difference map separately.','将 4° 基准的检查和场差值分开阅读。'):P==='fail'&&hasField(a,'wall')?T('Select the pressure peak to locate the original face.','点击压力峰，可查看原始壁面。'):T('Read the window details and check the inputs.','查看末窗明细并核实输入。');
   html('decision',`<div>${state(stopped||guide.report.status==='fail'?'fail':'missing',result)}</div><h2>${head}</h2>
   ${s?`<div class="metrics">${metric(T('Mean CL','平均 CL'),fixed(s.cl.mean,5))}${metric(T('Mean CD','平均 CD'),fixed(s.cd.mean,5))}</div>`:'<br>'}
   <div class="ruleList">${rule('loads',L,T('Force stability','载荷稳定性'),loadNote)}
   ${rule('eq',E,T('Normalized residuals','归一化残差'),eqNote)}
   ${rule('peak',P,T('Pressure peak','壁面压力峰'),note)}
   ${rule('mass',M,T('Boundary mass balance','边界质量收支'),M==='missing'?T('No flux record','缺少通量记录'):T('Imbalance ','不平衡比 ')+value(a.mass,4))}
   ${rule('ref','missing',T('Experimental reference','实测对照'),code==='custom'?T('Not checked by this viewer','浏览器版未复核实验'):T('No matched test supplied','无匹配的实验数据'))}</div>
   <div class="next"><b>${T('Next step   ','下一步　')}</b> ${next}</div>`);
   addPath();
   list('[data-act]').forEach(b=>b.onclick=()=>inspect(b.dataset.act));
 }
 function focusValue(){
   if(!fieldView.a||fieldView.selected==null)return;
   fieldView.all=true;fieldView.prepare();fieldView.focusSelected();legend();
   if(view==='wall'&&$('model').dataset.visible==='no')$('probe').append(document.createTextNode(T(' Selected face may be occluded. Rotate to inspect.',' 该面可能受遮挡。请旋转查看。')));
 }
 async function inspect(k){
   if(k==='peak'&&a.pressure&&hasField(a,'wall')){
     const origin=a;
     compareDelta=false;heading();verdict();view='wall';field='cp';group=-1;await draw(true,true);
     if(a!==origin||view!=='wall'||field!=='cp'||drawing)return;
     focusValue();
     $('fields').scrollIntoView({block:'center'});return;
   }
   if((k==='loads'||k==='eq')&&stats){tail=true;trends();$(k==='loads'?'history':'resid').scrollIntoView({block:'center'});return}
   $('insight').scrollIntoView({block:'center'});
 }
 function statusNote(){
   const p=a.pressure,s=stats;
   const notes=[];
   if(s)notes.push(T(`Final ${s.n} steps. CL and CD ranges are ${value(s.cl.range,5)} and ${value(s.cd.range,5)}. Absolute changes between the two 25-step means are ${value(s.cl.drift,5)} and ${value(s.cd.drift,5)}.`,
     `末 ${s.n} 步，CL 和 CD 极差分别为 ${value(s.cl.range,5)}、${value(s.cd.range,5)}。前后两个 25 步均值的绝对差分别为 ${value(s.cl.drift,5)}、${value(s.cd.drift,5)}。`));
   if(p){
    const location=T(`Face ${p.face}${p.owner!=null?', adjacent cell '+p.owner:''}`,`面 ${p.face}${p.owner!=null?'，邻接体单元 '+p.owner:''}`);
    notes.push(T(`${comma(p.above_gate)} of ${comma(p.faces)} faces exceed the Cp screen of ${fixed(p.gate,5)}. ${location}. Compare the pressure reference, stagnation region and local resolution. A peak alone does not identify its cause.`,
      `${comma(p.faces)} 个原面中，${comma(p.above_gate)} 个高于 Cp 筛查线 ${fixed(p.gate,5)}。${location}。请核对压力基准、驻点附近的网格与离散格式。单个峰值无法确定原因。`));
   }
   if(Number.isFinite(a.mass))notes.push(T('The boundary imbalance is the absolute net flow divided by total inflow. Storage and sources need a separate check.','边界不平衡比使用净流量绝对值除以总流入量。体源和储存项须另查。'));
   if(reviewBasisNote())notes.push(reviewBasisNote());
   else if(code==='custom')notes.push(a.identity?T('Archived field bytes are checked against their embedded digests. The source SIM, settings and measurements were not independently rechecked.','已按文件内摘要核对封存场。未独立核对 SIM 原件、物理设置或实测资料。'):T('The CSV defines which normalized equations are available. Check for missing equations, units, signs and coefficient references.','残差检查只覆盖 CSV 中声明的方程。请另查是否漏项、单位、符号与系数参考量。'));
   else notes.push(T('These are computed examples with no matched wind-tunnel reference. Use the trends to plan the next check. Do not sign off a design from these results.','本例为数值计算，缺少同条件风洞对照。可用于安排下一次复核，不宜据此签发设计性能。'));
   html('insight',`<div class="row"><h2>${T('What to verify next','接下来查什么')}</h2><button id="how" class="plain">${T('All screening rules','查看全部判据')}</button></div>`+
     notes.map(x=>'<p>'+esc(x)+'</p>').join('')+(a.identity?`<details><summary>${T('Reported source SHA-256','报告所列源文件摘要')}</summary><p class="code">${esc(a.identity)}</p></details>`:''));
   $('how').onclick=()=>go('method');
 }
 function lineChart(rows){
   const cm=a.monitorHistory?.paired&&a.components?.CM,panels=cm?3:2;
   if(cm)rows=rows.map((r,i)=>[r[0],r[1],r[2],cm[cm.length-rows.length+i]]);
   const narrow=innerWidth<=600,W=narrow?362:600,H=(narrow?97:88)*panels+24,P=narrow?74:91,L=W-P-10,n=rows.length;
   let svg=`<svg class="trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="${cm?T('CL, CD and Cm by iteration','各迭代步的 CL、CD 和 Cm'):T('CL and CD by iteration','各迭代步的 CL 和 CD')}">`;
   const shade=stats.count>=50?Math.max(0,n-50):0;
   for(let j=1;j<=panels;j++){
    const y=(j-1)*((H-24)/panels)+14,high=y+((H-24)/panels)-27;
    let lo=Infinity,hi=-Infinity;for(const r of rows){lo=Math.min(lo,r[j]);hi=Math.max(hi,r[j])}
    const color=j===1?'#007d79':j===2?'#315aaa':'#945b16';
    const x=i=>P+L*i/Math.max(1,n-1),Y=i=>hi===lo?(y+high)/2:high-(rows[i][j]-lo)/(hi-lo)*(high-y);
    svg+=`<rect x="${x(shade)}" y="${y-4}" width="${P+L-x(shade)}" height="${high-y+8}" rx="3" fill="#e7f5f1"/>`;
    for(const k of [y,(y+high)/2,high])svg+=`<path d="M${P} ${k}H${P+L}" fill="none" stroke="#d3dee5" stroke-dasharray="3 3"/>`;
    const num=v=>esc(value(v,6));
    svg+=`<g fill="#517084" font-size="11"><text x="0" y="${y+4}">${num(hi)}</text><text x="0" y="${high+4}">${num(lo)}</text>
     <text x="0" y="${(y+high)/2+4}" fill="${color}" font-weight="700" font-size="12">${j===1?'CL':j===2?'CD':'Cm'}</text></g>`;
    // Preserve the extrema of each pixel bucket on long histories.
    const stride=Math.max(1,Math.ceil(n/(L*2)));let line='';
    for(let i=0;i<n;i+=stride){
      let low=i,high=i;const end=Math.min(n,i+stride);
      for(let k=i+1;k<end;k++){if(rows[k][j]<rows[low][j])low=k;if(rows[k][j]>rows[high][j])high=k}
      const pair=stride===1?[i]:[i,low,high,end-1].sort((a,b)=>a-b);
      for(const k of pair)line+=(line?' L':'M')+x(k).toFixed(2)+' '+Y(k).toFixed(2);
    }
    svg+=`<path d="${line}" stroke="${color}" stroke-width="1.6" fill="none"/><circle cx="${x(n-1)}" cy="${Y(n-1)}" r="3" fill="${color}"/>`;
   }
   const ticks=narrow?4:5;
   for(const i of new Set(Array.from({length:ticks},(_,i)=>Math.round(i*(n-1)/(ticks-1)))))svg+=`<text x="${P+L*i/Math.max(1,n-1)}" y="${H-4}" text-anchor="${i===n-1?'end':'middle'}" font-size="11" fill="#597588">${rows[i][0]}</text>`;
   return svg+'</svg>';
 }
 function trends(){
   $('history').hidden=!stats;if(!stats)return;
   setPressed($('tail'),tail);setPressed($('full'),!tail);
   text('chartTitle',a.monitorHistory?.paired&&a.components?.CM?T('Force and moment history','升阻力与力矩历史'):T('Force history','升阻力历史'));
   html('trends',lineChart(tail?a.values.slice(-50):a.values));
   text('seriesKey',T('Iteration  ·  shaded window ','迭代步  ·  着色窗口 ')+stats.first+'–'+stats.end+
     (a.monitorHistory?.paired?'  ·  '+T('Last ','末步 ')+a.monitorHistory.series.filter(p=>['cl','cd','cm'].includes(p.key))
       .map(p=>(p.key==='cm'?'Cm':p.key.toUpperCase())+' '+p.last.toFixed(9)).join('  /  '):''));
   html('resid','<h2>'+T('Peak normalized residuals','归一化残差峰值')+'</h2>'+
     (stats.residuals.length?table([T('Equation','方程'),T('Step','步号'),T('Absolute peak','绝对峰值'),T('Limit 0.001','限值 0.001')],stats.residuals.map(z=>[esc(z.name),z.step,value(z.peak,5),state(z.status)])):
       a.replay?.raw?.length?'<p>'+T('Recorded residuals below have unverified scaling. The 0.001 test is withheld.','以下残差的归一化口径未核实，暂不做 0.001 判定。')+'</p>'+
        table([T('Equation','方程'),T('Rows','样本数'),T('Step','末步'),T('As recorded','原档末值')],a.replay.raw.map(z=>[esc(z.name),z.count,z.end,value(z.last,6)])):
       '<p>'+T('No normalized residual columns. A flat force history alone does not establish convergence.','缺少归一化方程残差。仅凭载荷趋稳无法判定收敛。')+'</p>'));
 }
 function probe(j){
   const v=fieldView.a;
   $('ypProbe').hidden=compareDelta||view!=='wall'||j==null||!v?.f?.yplus||!window.CFDWallFeedback.sourceFor(a);
   $('ypProbe').onclick=()=>{if(fieldView.a===v&&j!=null&&!compareDelta)linked.open(a,j)};
   $('focusValue').hidden=!v||j==null;
   if(!v||j==null){
     text('probe',view==='wall'?T('Drag to rotate. Shift-drag to pan. Click to inspect a face.','拖动旋转，Shift 拖动平移。单击任意面读取原值。'):
       T('Drag to pan. Scroll to zoom. Click to read the original cell value.','拖动平移，滚轮缩放。点击读取未插值的原单元值。'));return
   }
   const pts=v.p[j].map(id=>v.v[id]);
   const uv=pts[0].map((x,i)=>pts.reduce((s,p)=>s+p[i],0)/pts.length);
   const xyz=view==='wall'?CFDObservations.center(v.v,v.p[j]):v.origin.map((k,i)=>k+v.u[i]*uv[0]+v.w[i]*uv[1]);
   const source=view==='wall'?T('Face ','面 '):T('Cell ','单元 ');
   const g=view==='wall'?v.groups.find(t=>j>=t[1]&&j<t[1]+t[2]):null;
   const ext=g&&v.kind==='local_zero_based'?T(' (group ','（分组 ')+groupName(g[0])+T(' · offset ',' · 偏移 ')+(j-g[1])+T(')','）'):'';
   const delta=compareDelta?'Δ ':'';
   const p=!compareDelta&&view==='wall'&&a.pressure?.face===v.ids[j]&&Number.isFinite(a.pressure.owner)?
     ' · '+T('cell ','单元 ')+a.pressure.owner:'';
   const extra=view==='wall'&&['lift_density','drag_density'].includes(field)?' · '+value(v.area[j]*v.f[field][j],6)+' N':'';
   const label=delta+F(field)+' '+value(v.f[field][j],8)+' '+I.unit[field]+extra;
   html('probe',`<b>${esc(source+v.ids[j]+ext+p)}</b><b>${esc(label)}</b><span class="code" title="${view==='wall'?T('Area-weighted face centroid','面积加权面形心'):T('Vertex average for cut location','截面片段顶点均值，仅供定位')}">XYZ≈ (${xyz.map(x=>value(x,5)).join(', ')}) m</span>`);
 }
 function legend(){
   const g=fieldView.legend;if(!g||!fieldView.a)return;
   const unit=I.unit[field],v=fieldView.a;
   text('legendUnit',(compareDelta?'Δ ':'')+(unit||({cp:'Cp',mach:'Ma',yplus:'y⁺'}[field]||'1'))+
     (g.clipped?T(' · clipped ',' · 限色 ')+comma(g.clipped):T(' · full range',' · 全范围')));
   $('palette').style.background='linear-gradient(90deg,'+g.colors.join(',')+')';
   text('lo',value(g.lo,3));text('mid',value((g.lo+g.hi)/2,3));text('hi',value(g.hi,3));
   text('range',fieldView.all?T('Trim scale','压缩色标'):T('Full scale','全色标'));
   text('extent',fieldView.world?T('Focus','局部'):T('Domain','全域'));
   const n=comma(fieldView.hi-fieldView.lo);
   const integral=view==='wall'&&['drag_density','lift_density'].includes(field)?I.integrate(v,field,fieldView.lo,fieldView.hi):null;
   const unitLoad=integral!=null?'   ·   ∫ '+integral.toLocaleString('en-US',{maximumSignificantDigits:7})+' N':'';
   text('geometry',n+(view==='wall'?T(' faces',' 个面'):T(' pieces',' 个片段'))+unitLoad);
   text('overlay',(compareDelta?T('6° − 4°  /  field only','6° − 4°  /  仅场值'):(code==='custom'?a.family:sampleName(a)))+(a.partialWall&&view==='wall'&&field==='cp'?T(' · derived Cp',' · 复算 Cp'):'')+'\n'+(view==='wall'?
     (group>=0?groupName(v.groups[group][0]):T('Force surfaces','受力面')):v.axis.toUpperCase()+' = '+value(v.pos,6)+' m'));
   setPressed($('grid'),fieldView.grid);
   $('ypOutline').hidden=!fieldView.patch;
   if(fieldView.patch){
     const n=fieldView.patch.indices.length;
     text('ypOutline',T('Clear patch outline','清除片区轮廓'));
     $('overlay').textContent+=T(' · Outlined faces ',' · 片区轮廓 ')+n;
   }
 }
 function repaint(reset=false){
   const v=fieldView.a;
   fieldView.use(v,view==='wall',field,group,reset);legend();probe(null);
 }
 async function draw(reset=true,peak=false){
   const epoch=++token;drawing=true;fieldView.clear();$('focusValue').hidden=true;$('ypProbe').hidden=true;$('ypOutline').hidden=true;
   const isWall=view==='wall',record=a,customFile=code==='custom';
   $('fields').hidden=!(hasField(a,'wall')||hasField(a,'cut'));$('noField').hidden=!$('fields').hidden;
   $('noField').classList.remove('dx-log');
   if($('fields').hidden){
     if(a.foamLog||a.replay||a.wallTable||a.noFrame||a.meshOnly){evidenceOnly();drawing=false;return}
     const isCase=!customFile;
     html('noField',`<div class="overline">${T('Monitor evidence','监视器证据')}</div><h2>${T('This record contains histories only.','本记录只包含监视器曲线。')}</h2><p>${isCase?T('This viewer includes full field examples for 4° and 6° at Mach 0.20 and the fastback. The other runs retain their measured histories.','浏览器版随附 Ma 0.20 的 4°、6° 和车辆的场值。其他工况保留真实曲线。'):T('Coordinates and connectivity are required for a contour plot. Check the force and residual windows below.','画云图需要坐标和拓扑。请查看下方载荷与残差窗口。')}</p><button id="loadExample">${T('View the 4° field example','查看 4° 场值示例')}</button>`);
     $('loadExample').onclick=()=>choose('a40m20');drawing=false;return;
   }
   for(const b of list('[data-geom]')){b.hidden=!hasField(a,b.dataset.geom);setPressed(b,b.dataset.geom===view)}
   text('fieldstate',T('Loading and checking field data…','正在加载并核对场数据…'));text('probe','');text('overlay','');text('legendUnit','');text('geometry','');
   for(const el of list('.fields button:not([data-geom]),.fields select'))el.disabled=true;
   try{
     let v=customFile?record.cache[view]:await I.sample(record,view);
     if(epoch!==token)return;
     if(isWall&&!customFile){
       CFDObservations.peakEvidence(record,v);
       if(v.f.yplus&&!window.CFDWallFeedback.sourceFor(record)){
         window.CFDWallFeedback.bind(record,v,{method:'sample'});
       }
       reevaluate();
       linked.render(a,mode,compareDelta);
     }
     if(compareDelta){
       const b=await I.sample(samples.a60m20,view);
       if(epoch!==token)return;
       v=I.pairGeometry(v,b,isWall);
     }
     if(!Object.hasOwn(v.f,field))field=(isWall?['lift_density','cp','pressure']:['mach','speed','pressure']).find(k=>v.f[k])||Object.keys(v.f)[0];
     html('quant',Object.keys(v.f).map(k=>option((compareDelta?'Δ ':'')+F(k),k)).join(''));$('quant').value=field;
     $('group').hidden=!isWall||v.groups.length<2;
     if(isWall){
       html('group',option(T('All walls','全部壁面'),-1)+v.groups.map(([g],i)=>option(groupName(g),i)).join(''));
       $('group').value=String(group);
     }
     $('extent').hidden=isWall||!v.focus;
     $('surfaceOrigin').hidden=!(isWall?a.displayWall:a.planeOrigin);
     text('surfaceOrigin',isWall?
        T('Original face values · Cp uses report references, Y⁺ uses adjacent cells where available. No independent load integration.',
          '原始壁面场 · Cp 按报告参考量复算，Y⁺ 按相邻单元复算。仅显示已有量，未进行独立载荷积分。'):
        T('Saved section recovered from the same SIM, step and region.','已核对 SIM 摘要、保存步和区域，复用原始截面。'));
     fieldView.use(v,isWall,field,group,reset);text('fieldstate','');legend();
     if(peak)fieldView.extreme('max');else probe(null);
     for(const el of list('.fields button:not([data-geom]),.fields select'))el.disabled=false;
   }catch(e){
     if(epoch!==token)return;
     fieldView.clear();text('fieldstate',T('No field displayed.','当前没有显示场。'));warning(e);
   }finally{if(epoch===token)drawing=false}
 }
 function choose(id,delta=false,type='wall'){
   if(id!=='custom'&&!Object.hasOwn(samples,id))return;
   ++fileEpoch;
   $('alert').hidden=true;code=id;a=id==='custom'?custom:samples[id];if(!a)return;
   if(id==='custom')polarUI.track(a);
   document.dispatchEvent(new CustomEvent('cfdlens:selection',{detail:id}));
   compareDelta=delta;stats=a.values?R.summarize(a):null;tail=false;group=-1;
   view=hasField(a,type)?type:hasField(a,'cut')?'cut':'wall';field=view==='wall'?(a.family==='V1'?'cp':'lift_density'):'mach';
   fieldView.family=a.family;fieldView.all=false;fieldView.grid=false;
   heading();verdict();statusNote();trends();return draw(true);
 }
 function downloadField(){
   if(!fieldView.a||drawing)return;
   const v=fieldView.a,wall=view==='wall',label=compareDelta?'delta_6deg_minus_4deg':'value';
   const rows=[['location','index_kind','original_id','piece','field','unit',label,'vertex_mean_X_m','vertex_mean_Y_m','vertex_mean_Z_m','wall_group_index','group_offset','area_m2','signed_force_N']];
   const kind=['ProstarFaceId','local_zero_based','volume_storage_zero_based'].includes(v.kind)?v.kind:'archive_index';
   for(let j=fieldView.lo;j<fieldView.hi;j++){
     const p=v.p[j],b=v.v[p[0]].map((u,i)=>p.reduce((s,k)=>s+v.v[k][i],0)/p.length);
     const xyz=wall?b:v.origin.map((k,i)=>k+v.u[i]*b[0]+v.w[i]*b[1]);
     const gi=wall?v.groups.findIndex(g=>j>=g[1]&&j<g[1]+g[2]):-1;
     rows.push([wall?'face':'cell',kind,v.ids[j],j,field,I.unit[field]||'1',v.f[field][j],...xyz,gi<0?'':gi,gi<0?'':j-v.groups[gi][1],wall?v.area[j]:'',
       wall&&['lift_density','drag_density'].includes(field)?v.area[j]*v.f[field][j]:'']);
   }
   save(rows.map(r=>r.join(',')).join('\r\n')+'\r\n',`CFDLens-${compareDelta?'A06-A04':code}-${view}-${field}${group<0?'':'-g'+group}.csv`,'text/csv');
 }
 const baseline=t17.map(code=>({code,...samples[code],s:R.summarize(samples[code])}));
 function plotCases(mac){
   const narrow=innerWidth<=600,W=narrow?360:700,H=narrow?249:300,pad=58,end=W-24,bottom=H-40,top=24;
   const ordered=baseline.filter(d=>mac?d.alpha===4:d.mach===.2);
   const X=d=>mac?d.mach:d.alpha;
   const Y=d=>compareMetric==='ld'?d.s.ld.mean:d.s[compareMetric].mean;
   const xvals=ordered.map(X),yvals=ordered.map(Y),min=Math.min(...yvals),max=Math.max(...yvals),dy=(max-min)*.11;
   const x=d=>pad+(X(d)-xvals[0])/(xvals.at(-1)-xvals[0])*(end-pad);
   const y=d=>bottom-(Y(d)-min+dy)/(max-min+2*dy)*(bottom-top);
   let s=`<svg class="trend" role="img" aria-label="${mac?'Mach':'Alpha'} / ${compareMetric}" viewBox="0 0 ${W} ${H}">`;
   for(let i=0;i<5;i++){
     const v=min-dy+(max-min+2*dy)*i/4,h=bottom-i*(bottom-top)/4;
     s+=`<path d="M${pad} ${h}H${end}" stroke="#d7e3ea" stroke-dasharray="3 3"/><text x="${pad-8}" y="${h+4}" fill="#5b7181" font-size="12" text-anchor="end">${value(v,4)}</text>`;
   }
   const ticks=mac?[.15,.2,.25]:[0,2,4,6,8];
   for(const tick of ticks){
    const px=pad+(tick-xvals[0])/(xvals.at(-1)-xvals[0])*(end-pad);
    s+=`<text x="${px}" y="${bottom+22}" text-anchor="middle" font-size="12" fill="#5b7181">${mac?'Ma '+fixed(tick,2):tick+'°'}</text>`;
   }
   s+=`<polyline points="${ordered.map(d=>x(d)+','+y(d)).join(' ')}" fill="none" stroke-width="2.25" stroke="#2f847f"/>`;
   for(const d of ordered){
    const tag=d.code===A?'A':d.code===B?'B':'',color=tag==='A'?'#2357b9':tag==='B'?'#b74e17':'#106d69';
    s+=`<circle cx="${x(d)}" cy="${y(d)}" r="${tag?5:3.5}" fill="${color}" stroke="white" stroke-width="1.3"><title>${sampleName(d)} · ${fixed(Y(d),7)}</title></circle>`;
    if(tag)s+=`<text x="${x(d)+(tag==='A'?-10:10)}" y="${y(d)-12}" font-size="14" font-weight="700" fill="${color}" text-anchor="middle">${tag}</text>`;
   }
   return s+'</svg>';
 }
 function cmp(){
   $('pickA').value=A;$('pickB').value=B;
   const a=baseline.find(z=>z.code===A),b=baseline.find(z=>z.code===B),k=R.pairing(a,b);
   const ok=['alpha','mach'].includes(k),mach=k==='mach';
   let title,why,delta='';
   if(ok){
     title=mach?T('Speed trend only','只看速度趋势'):T('Angle trend only','只看迎角趋势');
     why=mach?T('The angle is fixed. Speed changes both Mach and Reynolds number.','迎角固定。速度改变时，马赫数与雷诺数会一起变化。'):
       T('Mach and mesh match. The normalized residual check fails for both runs.','来流马赫数、网格一致。这两档的归一化方程残差都未过线。');
     delta='<div class="metrics">'+metric('ΔCL',signed(b.s.cl.mean-a.s.cl.mean,6))+metric('ΔCD',signed(b.s.cd.mean-a.s.cd.mean,6))+'</div>';
   }else{
     title=k==='mixed'?T('Two inputs changed','两项同时变化'):T('Same run','相同工况');
     why=k==='mixed'?T('Both angle and speed changed. A difference cannot be attributed to either one. Choose the same angle or the same Mach number.','迎角与速度一起变化，差异不能归因于其中一个。请保持迎角或马赫数一致。'):
       T('Choose a second distinct condition.','请选择不同的工况。');
   }
   html('pairResult',state(ok?'missing':'fail',title)+'<p>'+why+'</p>'+delta);
   html('presets',[[ 'near',T('5.90° vs 6°','5.90° 对 6°')],['mixed',T('Mixed inputs','混合变量')],['speed',T('Speed sweep','速度扫描')],['angle',T('4° vs 6°','4° 对 6°')]].map(([k,n])=>`<button class="smallbutton" data-preset="${k}">${n}</button>`).join(''));
   list('[data-preset]').forEach(b=>b.onclick=()=>{[A,B]=({near:['a59m20','a60m20'],mixed:['a40m15','a60m20'],speed:['a40m15','a40m25'],angle:['a40m20','a60m20']})[b.dataset.preset];cmp()});
   const chartHeader=`<div class="row"><h2>${mach?T('Fixed angle · 4°','固定迎角 · 4°'):T('Fixed Mach · 0.20','固定马赫数 · 0.20')}</h2><div class="seg">${['ld','cl','cd'].map((k,i)=>`<button data-metric="${k}" aria-pressed="${compareMetric===k}">${['L/D','CL','CD'][i]}</button>`).join('')}</div></div>`;
   const caption=mach?T('Three speeds at fixed angle. Lines connect the computed conditions.','固定迎角下的三个速度。折线仅连接实际计算点。'):T('Nine angles at Mach 0.20. Lines connect computed points.','Ma 0.20 下的九个迎角，折线仅连接实际计算点。');
   html('curve',ok?chartHeader+plotCases(mach)+'<p class="note">'+caption+'</p>':
     `<h2>${T('Comparison paused','暂停差值计算')}</h2><p class="note">${why}</p>`+table(['',T('Angle','迎角'),'Ma'],[['A',fixed(a.alpha,2)+'°',fixed(a.mach,2)],['B',fixed(b.alpha,2)+'°',fixed(b.mach,2)]])+
     `<div class="tip">${T('The 11 saved runs form 55 unique pairs. Sixteen change both inputs. The other 39 can show trends, subject to the checks in Methods.','11 个工况共 55 种配对，16 对同时改变两项输入。其他 39 对只作趋势参考，适用范围见检查依据。')}</div>`);
   list('[data-metric]').forEach(q=>q.onclick=()=>{compareMetric=q.dataset.metric;cmp()});
   $('pairNote').hidden=!ok;
   if(ok){
     const overlap=Math.min(a.s.ld.max,b.s.ld.max)>=Math.max(a.s.ld.min,b.s.ld.min);
     const interval=d=>fixed(d.s.ld.min,6)+' – '+fixed(d.s.ld.max,6);
     const line=(tag,d)=>[tag+' · '+sampleName(d),fixed(d.s.cl.mean,7),fixed(d.s.cd.mean,7),fixed(d.s.ld.mean,7),interval(d)];
     const msg=overlap?T('The last 50 stepwise L/D ranges overlap. Ranking these cases by the displayed mean would overstate the evidence.','末 50 步逐步升阻比的范围有重叠。只按均值排序会夸大证据。'):
       T('The observed ranges are separate. These ranges do not quantify discretization or model uncertainty.','所选两档的波动范围分开。这些范围没有计入离散误差和模型误差。');
     html('pairNote',`<h2>${T('Difference B − A','差值 B − A')}</h2>`+table([T('Condition','工况'),'CL','CD','L/D',T('Stepwise L/D range','逐步升阻比范围')],[line('A',a),line('B',b),
     ['B − A',signed(b.s.cl.mean-a.s.cl.mean,7),signed(b.s.cd.mean-a.s.cd.mean,7),signed(b.s.ld.mean-a.s.ld.mean,7),signed(100*(b.s.ld.mean/a.s.ld.mean-1),5)+'% '+T('vs A','相对 A')]])+
     `<p>${msg} ${T('The reported ratio divides mean CL by mean CD. Ranges are observed values, not confidence intervals.','表中的升阻比由平均 CL 除以平均 CD 得到。逐步范围不能作为置信区间。')}</p>`);
   }
   const rows=baseline.map(d=>[`<button class="plain" data-show="${d.code}">${sampleName(d)}</button>`,fixed(d.s.cl.mean,6),fixed(d.s.cd.mean,6),fixed(d.s.ld.mean,6),d.s.failed+' / '+d.s.residuals.length,state('fail',T('Review','复查'))]);
   const expose=ok&&A==='a40m20'&&B==='a60m20';
   html('pairs',`<div class="row"><h2>${T('11 computed conditions','11 个实算工况')}</h2><button class="smallbutton" id="batchCSV">${T('Summary CSV','汇总 CSV')}</button></div>`+
     `<div class="tip">${T('Stored field comparison · 6° minus 4° at Mach 0.20. Only the field layer changes. The review panel and histories continue to describe the 4° baseline.','封存场对照 · Ma 0.20，6° 减 4°。只有场图显示差值，复核面板和曲线仍对应 4° 基准。')}<div class="actions" style="margin-top:10px">${expose?`<button data-difference="wall">${T('Δ lift per area','升力面密度差')}</button><button data-difference="cut">${T('Δ Mach','马赫数差')}</button>`:`<button id="pairFixed">${T('Select 4° 6°','选择 4° 6°')}</button>`}</div></div>`+
     table([T('Review','查看'),'CL','CD','L/D',T('Over limit','超限方程'),T('Status','状态')],rows));
   $('batchCSV').onclick=()=>save(['alpha_deg,mach,mean_CL,mean_CD,LD,stepwise_LD_min,stepwise_LD_max,residuals_above_limit',...baseline.map(d=>[d.alpha,d.mach,d.s.cl.mean,d.s.cd.mean,d.s.ld.mean,d.s.ld.min,d.s.ld.max,d.s.failed].join(','))].join('\r\n')+'\r\n','CFDLens-T17.csv','text/csv');
   list('[data-show]').forEach(m=>m.onclick=()=>{choose(m.dataset.show);go('overview')});
   list('[data-difference]').forEach(m=>m.onclick=()=>{choose('a40m20',true,m.dataset.difference);go('overview')});
   if($('pairFixed'))$('pairFixed').onclick=()=>{A='a40m20';B='a60m20';cmp();$('pairs').scrollIntoView({block:'start'})};
 }
 function method(){
   const lines=[
    [T('Automatic diagnosis','自动诊断'),
     T('The reviewer separates observation, impact, possible explanations and recheck steps. Inspection order is based on this record. No probability, repair or solver run is implied.','每条诊断分列观测事实、影响、可能原因及复验方法。排查顺序依据本次记录，未给出概率，也未执行修改或求解。'),
     T('Check input provenance first. Force drift, isolated peaks and repeated patterns are classified using the saved samples. Repetition is measured in iterations. It cannot establish a physical frequency.','先核实数据来源，再按实际样本区分漂移、孤立尖峰及反复振荡。迭代间隔不能证明物理频率。'),
     T('Connected patches share an edge between original vertex indices. The temperature screen compares static wall values with 1.01 times the perfect-gas free-stream total temperature when the reference state is verified. Heat input and work must be checked separately.','相连区域按原始顶点号共边判定。来流参数可核实时，壁面静温用定比热理想气体来流总温的 1.01 倍作筛查线。外加热和功需另行核对。'),
     T('OpenFOAM initial and final linear residuals are reviewed within their run segments. They are not the normalized steady-flow columns used by the CSV screen. A saved phi field uses the mean incoming and outgoing rate as denominator.','OpenFOAM 初始与最终线性残差按运行段复核，不套用 CSV 定常归一化阈值。归档 phi 使用进出流量均值作为相对差分母。')],
    [T('What this viewer reads','浏览器版读取什么'),
      T('The included T17 study uses a simplified transport half-model, 403,945 cells, a steady ideal gas calculation and Spalart–Allmaras turbulence. The V1 fastback uses a different 287,304-cell grid. The examples preserve selected computed fields and coefficient histories from STAR-CCM+ 2510. These are numerical exercises without matched tests. No grid independence claim is made.','T17 算例采用简化的运输机半模、403,945 个网格单元、定常理想气体和 Spalart–Allmaras 湍流模型。V1 溜背车采用独立的 287,304 单元网格。示例来自 STAR-CCM+ 2510 实算的选定字段和系数历史。未做对应试验标定，未证明网格无关。'),
      T('Use Open data for CSV histories or compatible FoamLab 0.10.0 JSON exports. Direct SIM access, new section extraction, solver execution, archived workflows and detailed engineering diagnostics stay in the separate desktop workbench.','用“打开数据”选择 CSV 或兼容的 FoamLab 0.10.0 JSON 导出。直接读 SIM、新切面、求解、历史库和详细工程诊断保留在独立的桌面工作台。')],
    [T('Force and equation windows','载荷与方程窗口'),
      T('The default screen uses at least 150 steps for force stability. Over the last 50, the CL range must be ≤ 0.002 and the CD range ≤ 0.0005. The absolute difference of the first and last 25-step means must be ≤ 0.0005 for CL and ≤ 0.00015 for CD.','载荷稳定性要求至少 150 步。末 50 步 CL、CD 极差分别不超过 0.002、0.0005。前后各 25 步均值之差的绝对值分别不超过 0.0005、0.00015。'),
      T('Each supplied normalized residual is checked independently. The maximum absolute value in the final 50 steps must not exceed 0.001. This is a project screening choice. The appropriate tolerance depends on the model and use. A solver stop signal may measure something else.','每个已提供的归一化方程单独检查，末 50 步最大绝对值不超过 0.001。这是项目选用的初筛门槛。实际容差取决于模型和用途，求解器的停止条件可能检查其他指标。')],
    [T('Geometry and physical scope','几何与适用范围'),
      T('Blue and red encode the selected scalar, with constant values per surface face or cut piece. With a trimmed scale the outer 1.5% at either end set the limits before symmetric expansion where applicable. Use Full scale for the complete range. The CSV always retains the original untrimmed values.','每个面或切片按对应的原始标量着色。压缩色标先按两端各 1.5% 取范围，再按需扩展为对称范围。全色标显示完整范围，导出的 CSV 始终保留未截断数值。'),
      T('A cut shows the recorded plane with the original cell value. Wall IDs and zero-based volume indices use different numbering. The marker projects the average vertex position, which may be occluded. Lift and drag per area are signed projections in the saved force axes. Integrals use the selected model extent, without doubling a half-model.','截面保留保存位置和原单元值。壁面编号与从零计数的体单元序号口径不同。标记投影到顶点平均位置，可能被前面的几何遮挡。升力和阻力面密度为带符号的力轴投影。积分保持模型原范围，半模不自动乘二。'),
      T('The Cp screen uses 1.01 times the ideal isentropic stagnation coefficient for the gas study, and 1.01 for this low-speed car. The boundary flux ratio limit is 0.001. Neither test identifies the physical cause of a discrepancy.','气体算例的 Cp 筛查线为理想等熵驻点系数的 1.01 倍，低速车辆例取 1.01。边界净流量相对总流入量的上限取 0.001。两者均不能单独确定差异的物理原因。')],
    [T('What can be compared','哪些结果可比较'),
      T('The built-in sweep was checked on one grid with common geometry and model settings. Only pairs varying one control are compared. General CSV files have no matching proof. A stored difference requires exactly matching topology, original IDs, coordinates and section metadata for the 4° and 6° examples.','内置扫描使用同一网格，几何与物理设置已核对。只展示单个控制量改变的工况差异。普通 CSV 缺少配对证明。4° 与 6° 的封存场必须通过拓扑、原号、坐标及截面元数据逐项核对，才显示差值。'),
      T('This tool applies explicit arithmetic checks. No model or remote service decides whether a result is acceptable. Review the source archive and a matched experimental reference before relying on a design conclusion.','本工具按明确规则计算，不由大模型或远程服务决定结果是否可用。工程判断仍要核查原始归档和同条件实验依据。')]
   ];
   html('method',`<div class="titleRow"><div><div class="overline">CFDLens  /  0.4.1</div><h1>${T('How to read the checks','怎样理解这些检查')}</h1></div></div>`+
    lines.map(([head,...ps])=>`<section class="panel methods"><h2>${head}</h2>${ps.map(p=>'<p>'+p+'</p>').join('')}</section>`).join(''));
 }
 function go(page,scroll=true,details={}){
   if(mode==='engineering'&&page!=='engineering')engineeringUI.invalidate();
   if(mode==='reporting'&&page!=='reporting')reporting.preserve();
   if(mode==='propulsion'&&page!=='propulsion')ductUI.stop();
   if(mode==='post'&&page!=='post')postUI.release();
   mode=page;
   let ready;
   document.body.dataset.route=page;
   for(const id of ['overview','diagnosis','compare','method','mesh','post','engineering','propulsion','aeropolar','reporting'])$(id).hidden=id!==page;
   for(const el of list('[data-page]')){if(el.dataset.page===page)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current')}
   if(page==='diagnosis')guide.render();
   if(page==='mesh')meshUI.render(a,zh);
   if(page==='reporting')reporting.open(a);
   if(page==='aeropolar')polarUI.open(a);
   if(page==='propulsion')ready=ductUI.open(a).catch(warning);
   if(page==='post')ready=postUI.show(a).catch(warning);
   if(page==='engineering')ready=engineeringUI.open(a,details).catch(warning);
   linked.render(a,page,compareDelta);
   if(page==='compare')cmp();if(page==='method')method();
   if(page==='overview')fieldView.update();
   $('saveHTML').hidden=$('saveReport').hidden=!['overview','diagnosis'].includes(page);
   $('dxExport').hidden=!['diagnosis','overview'].includes(page)||!guide.report?.issues.length;
   if(scroll)scrollTo(0,0);
   return ready;
 }
 function portableReview(asText=false){
   const title=T('CFD case review','流场复核记录');
   const canvas=$('model'),active=fieldView.a&&!$('fields').hidden&&!drawing;
   if(active)fieldView.paint();
   const snapshot=active?canvas.toDataURL('image/png'):'';
   const sourceTitle=code==='custom'?T('Local input','本地导入')+' · '+a.name:sampleName(a);
   const submitted=stats?R.csv(a):'';
   const saveSeries=stats?`<a download="CFDLens-monitors.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent(submitted)}">${T('Source history CSV','查看原始曲线 CSV')}</a>`:'';
   const clone=(id)=>{
     const x=$(id).cloneNode(true);
     for(const node of x.querySelectorAll('button:not(.rule),details,.actions,input,script'))node.remove();
     for(const btn of x.querySelectorAll('.rule')){
       const el=document.createElement('p');el.textContent=btn.children[1].textContent.replace(btn.querySelector('strong').textContent,btn.querySelector('strong').textContent+'  ·  ');btn.replaceWith(el);
     }
     x.removeAttribute('hidden');
     return x.innerHTML;
   };
   const legend=active?`<p>${esc($('overlay').textContent)}   ·   ${esc($('quant').selectedOptions[0].textContent)}   ·   ${esc($('geometry').textContent)}</p>
     <img width="950" alt="${esc(field)}" src="${snapshot}">
     <div style="height:10px;background:linear-gradient(90deg,${fieldView.legend.colors.join(',')})"></div>
     <div class="row"><span>${esc($('lo').textContent)}</span><span>${esc($('legendUnit').textContent)}</span><span>${esc($('hi').textContent)}</span></div>`:'';
   const marked=active&&fieldView.selected!=null?`<p>${esc([...$('probe').children].map(el=>el.textContent).join('   ·   '))}</p>`:'';
   const page=`<!doctype html><html lang="${zh?'zh-CN':'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
   <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
   <title>CFDLens · ${title}</title>
   <style>*{box-sizing:border-box}body{max-width:980px;margin:auto;color:#133246;font:15px/1.55 'Segoe UI','Microsoft YaHei',sans-serif;padding:26px 5%}header{font-weight:650;color:#00685e;letter-spacing:1px}h1{font-size:28px}h2{font-size:20px}section{border-top:1px solid #ccdae2;padding:16px 0;break-inside:avoid}p{margin:8px 0;overflow-wrap:anywhere}.metrics,.row{display:flex;gap:18px;justify-content:space-between}.metrics{justify-content:start}.metric strong{display:block;font-size:22px}img,svg{display:block;width:100%;height:auto}img{background:#f0f6f7}.state{font-weight:bold;color:#915000}.state.pass,a{color:#007468}table{width:100%;border-collapse:collapse;text-align:right;font-size:14px}th,td{padding:7px 4px;border-bottom:1px solid #dfebef}td:first-child,th:first-child{text-align:left;overflow-wrap:anywhere}.tip{margin:8px 0;color:#975300}a{display:inline-block;margin-top:12px}@media print{body{padding:0}*{print-color-adjust:exact}a{display:none}}.dx-export{break-inside:auto}.dx-export .dx-proof,.dx-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px;margin:10px 0}.dx-cell,.dx-facts>div{padding:9px;background:#f1f6f8;overflow-wrap:anywhere}.dx-cell>*,.dx-facts b{display:block}.dx-tag,.dx-head code{padding-right:8px;font-weight:bold}.dx-tag{color:#8b4305}.dx-head{font-size:13px}.dx-origin code{overflow-wrap:anywhere}.dx-export section{border:0;padding:4px 0}.dx-export h2{font-size:18px}.dx-export h3{font-size:16px;margin:10px 0}.dx-export ol{margin:5px 0}.dx-retest{padding:10px;background:#e8f5ed}.dx-export p{margin:3px 0}.dx-export h2,.dx-export h3{break-after:avoid}.dx-cell,.dx-export li,.dx-retest{break-inside:avoid}#checkItems div{display:flex;justify-content:space-between;gap:10px;border-bottom:1px solid #d9e6e9;padding:4px}#checkItems{columns:2}.dx-export small{font-size:13px}.mh-values{display:flex;flex-wrap:wrap;gap:16px}.mh-values strong{display:block;font-family:monospace}.mh-scroll td,.mh-scroll th{overflow-wrap:anywhere;white-space:normal;vertical-align:top;text-align:left}.mh-scroll tr{break-inside:avoid}.mh-fix{color:#12655c}.mh-panel{overflow-wrap:anywhere}</style>
   <header>CFDLens   /   ${title}   /   0.4.1</header><h1>${esc(sourceTitle)}</h1>
   <p>${esc([...$('overviewFacts').children].map(el=>el.textContent).join('   ·   '))}</p>
   ${compareDelta?`<p class="tip">${esc($('deltaBar').firstElementChild.textContent)}</p>`:''}
   ${$('screenCard').hidden?'':'<section>'+clone('screenCard')+'</section>'}<section>${clone('decision').split('<div class="next">')[0]}</section>
   ${active?`<section>${legend}${marked}</section>`:''}
   ${stats?`<section><h2>${esc($('chartTitle').textContent)}</h2>${clone('trends')}<p>${esc($('seriesKey').textContent)}</p>${saveSeries}</section><section>${clone('resid')}</section>`:''}
   ${guide.exportHtml()}
   <section>${clone('insight')}<p>${!stats?'':T('Force limits for the final 50 of at least 150 steps. Range CL ≤ 0.002, CD ≤ 0.0005. Half-window drift CL ≤ 0.0005, CD ≤ 0.00015. Normalized equation peak ≤ 0.001. For engineering review only.','至少 150 步，末 50 步极差 CL ≤ 0.002、CD ≤ 0.0005。半窗漂移 CL ≤ 0.0005、CD ≤ 0.00015。归一化方程峰值 ≤ 0.001。仅供初筛复核。')}</p></section></html>`;
   if(asText===true)return page;
   save(page,'CFDLens-'+code+'-review.html','text/html');
 }
 function saveSummary(){
   const d={schema:'CFDLens.Review/1',release:'0.4.1',selection:code,archived_checks:a.checks||null,monitor_scope:guide.report.scope,diagnosis:guide.report,input_sha256:a.fileDigest||null,record_id:a.run||null,source_label:code==='custom'?a.name:sampleName(a),field_extrema:a.extrema||[],
     experiment:'unverified',design_approval:false,alpha_deg:a.alpha??null,mach:a.mach??null,step:a.step??null,cells:a.cells??null,
     limits:R.limits,statistics:stats,pressure:a.pressure??null,boundary_imbalance:a.mass??null,
     claimed_source_sha256:a.identity??null,read_scope:code==='custom'?'user data':'bundled example',
     field_difference_displayed:compareDelta?'6 deg minus 4 deg, monitor statistics describe 4 deg only':null};
   save(JSON.stringify(d,null,2)+'\n','CFDLens-review-'+code+'.json','application/json');
 }
 list('[data-page]').forEach(b=>b.onclick=()=>go(b.dataset.page));
 document.querySelector('.brand').onclick=e=>{e.preventDefault();go('overview')};
 $('case').onchange=()=>{choose($('case').value)};
 $('lang').onclick=()=>{
   zh=!zh;translations();heading();verdict();statusNote();trends();go(mode,false);
   const prev=fieldView.selected;draw(false).then(()=>{if(prev!=null&&fieldView.a)fieldView.select(prev)});
 };
 list('[data-geom]').forEach(el=>el.onclick=()=>{
    if(view===el.dataset.geom&&fieldView.a)return;
    view=el.dataset.geom;group=-1;field=view==='wall'?(a.family==='V1'?'cp':'lift_density'):'mach';draw(true);
 });
 $('quant').onchange=()=>{field=$('quant').value;repaint()};
 $('group').onchange=()=>{group=Number($('group').value);repaint(true)};
 for(const id of ['min','max'])$(id).onclick=()=>fieldView.extreme(id);
 $('grid').onclick=()=>{fieldView.grid=!fieldView.grid;setPressed($('grid'),fieldView.grid);fieldView.update()};
 $('range').onclick=()=>{fieldView.all=!fieldView.all;fieldView.prepare();fieldView.update();legend()};
 $('extent').onclick=()=>{fieldView.fit(!fieldView.world);legend()};
 $('plus').onclick=()=>fieldView.zoom(1.35);$('minus').onclick=()=>fieldView.zoom(1/1.35);
 $('reset').onclick=()=>{fieldView.fit();legend()};
 $('focusValue').onclick=focusValue;
 $('ypOutline').onclick=()=>{fieldView.markPatch(null);fieldView.update();legend()};
 $('saveField').onclick=downloadField;
 $('saveSeries').onclick=()=>save(R.csv(a),'CFDLens-'+code+'.csv','text/csv');
 $('dxExport').onclick=guide.saveEvidence;
 $('saveReport').onclick=saveSummary;$('saveHTML').onclick=()=>portableReview();
 $('full').onclick=()=>{tail=false;trends()};$('tail').onclick=()=>{tail=true;trends()};
 $('pickA').onchange=()=>{A=$('pickA').value;cmp()};$('pickB').onchange=()=>{B=$('pickB').value;cmp()};
 $('swap').onclick=()=>{[A,B]=[B,A];cmp()};
 $('import').onclick=()=>$('openDialog').showModal();
 $('example').onclick=()=>save(R.csv(samples.a40m20),'CFDLens-example.csv','text/csv');
 $('wallTemplate').onclick=()=>save(window.CFDWallFeedback.csvTemplate(),'CFDLens-wall-illustration.csv','text/csv');
 function demoWall(){
   const csv=window.CFDWallFeedback.csvTemplate();
   return open(new File([csv],T('Synthetic wall exercise.csv','合成演示 · 壁面反算.csv'),{type:'text/csv'}));
 }
 $('wallDemo').onclick=demoWall;
 $('browse').onclick=()=>$('file').click();
 async function open(f,expectedDigest=null){
   if(document.body.classList.contains('awaiting-desktop'))return;
   const stage=++fileEpoch;$('alert').hidden=true;$('openDialog').close();
   $('import').disabled=true;
   try{
     if(/\.cfdproject$/i.test(f.name)){await reopenProject(f);return}
     const data=await I.open(f);if(stage!==fileEpoch)return;
     if(expectedDigest!==null&&(!data.fileDigest||data.fileDigest!==expectedDigest))throw Error('digest');
     if(data.family==='worksheet'){go('mesh');meshUI.loadWorksheet(data.worksheet);return}
     if(data.family==='engineering'){await go('engineering',true,{input:data.engineering,digest:data.fileDigest});return}
     CFDDiagnostics.diagnose(data,zh?'zh':'en');
     custom=data;translations();choose('custom');go(data.wallTable?'diagnosis':data.mesh&&(data.meshOnly||mode==='mesh')?'mesh':'overview');
     if(expectedDigest!==null&&f.name==='local-flow.json'&&data.post)await go(entryTab||engineeringEntry==='engineering'?'engineering':'post',true,entryTab?{tab:entryTab}:{});
     else if(expectedDigest!==null&&f.name==='local-monitors.json'&&data.monitorHistory)go('diagnosis');
     else if(expectedDigest!==null&&window.CFDWallFeedback.sourceFor(data))linked.open(data);
   }catch(e){if(stage===fileEpoch){guide.rejection(e,f.name,zh?'zh':'en');scrollTo(0,0)}}
   finally{$('import').disabled=false}
 }
 $('file').onchange=()=>{const f=$('file').files[0];$('file').value='';if(f)open(f)};
 for(const event of ['dragover','drop'])window.addEventListener(event,e=>{
   e.preventDefault();if(event==='drop'&&e.dataTransfer?.files?.length===1)open(e.dataTransfer.files[0]);
 });
 let timer;window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(()=>{if(mode==='overview')trends();if(mode==='compare')cmp()},160)});
 // Compact review layout. Keep the original page handlers and numerical outputs.
(function focusLayout(){
 const bar=document.querySelector('.top nav'),header=bar.closest('header');
 const extra=document.createElement('div'),more=document.createElement('button');
 extra.id='extraPages';extra.className='wide';extra.hidden=true;
 more.id='extraToggle';more.type='button';more.setAttribute('aria-controls',extra.id);
 header.append(extra);
 const advanced=['navPolar','navEngine','navCompare','navMethod'];
 for(const id of advanced)extra.append($(id));
 bar.append(more);
 const install=$('getHelp');
 if(install){const group=document.querySelector('.desktopLink');group.append(install);}
 const detailed=document.createElement('button');detailed.type='button';detailed.id='layoutToggle';
 extra.append(detailed);
 let simple=true;
 try{simple=localStorage.getItem('cfdlens.detailed')!=='yes'}catch{}
 function sync(){
  const active=extra.querySelector('[aria-current="page"]');
  more.textContent=(active?active.textContent:T('More','更多功能'))+(extra.hidden?' ▾':' ▴');
  more.classList.toggle('selected',!!active);
  more.setAttribute('aria-expanded',String(!extra.hidden));
  document.body.classList.toggle('focusUI',simple);
  detailed.textContent=simple?T('Show all details','显示全部明细'):T('Simplify layout','精简界面');
  if($('mdGasConstants')&&!simple)$('mdGasConstants').open=true;
  const desc=$('ddesc');
  if(desc&&desc.textContent)$('dselect').title=desc.textContent;
 }
 function close(){extra.hidden=true;sync()}
 more.onclick=()=>{extra.hidden=!extra.hidden;sync();if(!extra.hidden)extra.querySelector('button').focus({preventScroll:true})};
 detailed.onclick=()=>{simple=!simple;try{localStorage.setItem('cfdlens.detailed',simple?'no':'yes')}catch{}close();window.dispatchEvent(new Event('resize'))};
 extra.addEventListener('click',e=>{if(e.target.closest('button')){close();more.focus({preventScroll:true})}});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!extra.hidden){close();more.focus()}});
 document.addEventListener('click',e=>{if(!extra.hidden&&e.target!==more&&!extra.contains(e.target))close()});
 new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['data-route']});
 if($('ddesc'))new MutationObserver(sync).observe($('ddesc'),{childList:true});
 const toggle=document.createElement('button');
 toggle.type='button';toggle.id='expandChecks';toggle.setAttribute('aria-controls','decision');

 function checks(){
  const has=!!$('decision').querySelector('.ruleList');
  toggle.hidden=!has;
  const open=$('decision').classList.contains('checksOpen');
  toggle.textContent=open?T('Hide check details','收起检查明细'):T('Show check details','展开检查明细');
  toggle.setAttribute('aria-expanded',String(open));
 }
 $('decision').append(toggle);
 function mount(){
  if(toggle.parentNode!==$('decision'))$('decision').append(toggle);
  checks()
 }
 new MutationObserver(mount).observe($('decision'),{childList:true});
 toggle.onclick=()=>{$('decision').classList.toggle('checksOpen');checks()};
 sync();checks();
})();

 translations();
 const initial=selected.get('case');
 choose(Object.hasOwn(samples,initial)?initial:'a40m20',false,selected.get('view')==='cut'?'cut':'wall');
 const engineeringEntry=selected.get('page');
 const entryTab=({library:'library',verify:'verify',force:'force',shock:'shock',evidence:'evidence'})[engineeringEntry];
 go(entryTab?'engineering':['compare','method','diagnosis','mesh','post','engineering','propulsion','aeropolar','reporting'].includes(engineeringEntry)?engineeringEntry:'overview',false,
   entryTab?{tab:entryTab}:{});
 const attached=$('localWallPacket');
 if(attached&&location.protocol==='file:'){
   try{
     const digest=attached.dataset.digest;
     const packed=attached.textContent.trim();attached.remove();
     if(packed.length>128*1048576||!/^[a-f0-9]{64}$/.test(digest))throw Error('size');
     const decoded=atob(packed),bytes=new Uint8Array(decoded.length);
     for(let i=0;i<bytes.length;i++)bytes[i]=decoded.charCodeAt(i);
     open(new File([bytes],attached.dataset.mode==='monitors'?'local-monitors.json':attached.dataset.mode==='flow'?'local-flow.json':'local-wall.json',{type:'application/json'}),digest);
   }catch{warning(Error('digest'))}
 }else if(selected.get('page')==='wall')demoWall();
})();

