/* Shared labels, engineering trace, local file formats. No input HTML is trusted. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const M=node?require('./mesh.js'):root.CFDMesh;
 const D=node?require('./mesh-design.js'):root.CFDMeshDesign;
 const plots=node?require('./mesh-plots.js'):root.CFDMeshPlots;
 const esc=x=>String(x??'').replace(/[<>&"']/g,v=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[v]));
 const labels={
   Ma:['Mach number','马赫数'],Re:['Reynolds number','雷诺数'],L:['Reference length','特征长度'],T:['Static temperature','静温'],
   Tt:['Total temperature','总温'],P:['Absolute static pressure','绝对静压'],Pg:['Gauge static pressure','静表压'],Pref:['Reference pressure','参考压力'],
   rho:['Density','密度'],V:['Speed','来流速度'],mu:['Dynamic viscosity','动力黏度'],nu:['Kinematic viscosity','运动黏度'],
   gamma:['Heat capacity ratio','比热比'],R:['Gas constant','气体常数'],a:['Speed of sound','声速'],q:['Dynamic pressure','动压'],
   T0:['Reference temperature','黏度参考温度'],mu0:['Reference viscosity','参考动力黏度'],S:['Sutherland constant','萨瑟兰常数'],
   x:['Local length','局部发展长度'],ReX:['Local Reynolds number','局部雷诺数'],target:['Target Y⁺','目标 Y⁺'],fraction:['Centre fraction','中心距占比'],
   cf:['Local skin friction','局部摩擦系数'],tau:['Wall shear magnitude','壁面剪应力'],uTau:['Friction velocity','摩擦速度'],
   y:['First centre distance','首层中心距'],delta:['Boundary layer','边界层厚度'],h1:['Full first height','首层完整厚度'],h1Check:['First height check','首层等价复算'],
   actual:['Specified first height','已有首层完整厚度'],actualY:['Predicted Y⁺','已有首层预计 Y⁺'],wallScale:['Wall scale','近壁尺度'],
   N:['Layer count','棱柱层数'],r:['Adjacent ratio','相邻层增长率'],rMax:['Maximum ratio','最大增长率'],H:['Prism thickness','棱柱层总厚度'],
   hn:['Last thickness','末层厚度'],Nreal:['Continuous count','理论层数'],ceilingH:['Before adjustment','未修正总厚度'],
   previousH:['One fewer layer','少一层总厚度'],sum:['Sum check','累计复核'],rAdjusted:['Exact-fit ratio','保厚度增长率'],
   yPlus:['Predicted Y⁺','预计 Y⁺'],coverage:['Coverage H / δ₉₉','覆盖比例 H / δ₉₉'],transition:['Core / last layer','核心与末层之比'],
   core:['Core normal spacing','核心网格法向尺寸'],faces:['Meshed wall faces','铺层壁面面数'],bytes:['Bytes per cell','单元内存字节数'],
   cells:['Prism cells, est.','预计棱柱单元数'],memoryMiB:['Prism memory, est.','棱柱内存估算'],base:['Mesh base size','网格基础尺寸'],
   mode:['Stretching function','增长模式'],control:['Distribution mode','分布控制'],stretch:['Hyperbolic factor','双曲正切系数'],ratio:['Last / first thickness','末层与首层厚度比'],
   surfaceGrowth:['Surface growth','表面增长率'],volumeGrowth:['Volume growth','核心体积增长率'],
   viscosity:['Viscosity','黏度模型'],regime:['Plate regime','平板流态'],friction:['Skin friction source','摩擦来源'],medium:['Fluid model','流体模型'],
   growth:['Growth warning above','增长率上限提示'],deviation:['Y⁺ relative tolerance','Y⁺ 相对偏差上限'],compressible:['Compressibility Ma','可压缩提示 Ma'],
   sonicLow:['Transonic Ma lower','跨声速提示下界'],sonicHigh:['Transonic Ma upper','跨声速提示上界'],tolerance:['Consistency tolerance','工况相对容差'],
   targetH:['Requested H','目标总厚度'],useL:['Use x = L','发展长度与 L 联动'],link:['Use designed h₁','采用设计首层'],solve:['Solve for','反算模式'],
   model:['Growth law','增长模式'],name:['Plan','方案']
 };
 const types={native:['Read from SIM','原生读取'],derived:['From stored properties','由原生参数推得'],archive:['Saved reference','存档参考量'],user:['User input','用户输入'],
   preset:['Example input','示例给定'],default:['Default','默认值'],solved:['Solved wall field','求解后壁面场'],calculated:['Calculated','理论计算'],trial:['Y⁺ trial','Y⁺ 联动'],
   missing:['Missing','缺失'],imported:['Imported worksheet','计算单输入'],referenced:['Reference adopted','确认采用的参考量'],selected:['Selected surface count','选定壁面计数']};
 const names={geometric:['Geometric progression','几何级数'],tanh:['Hyperbolic tangent','双曲正切'],unknown:['Not identified','未识别'],stretch:['Stretch factor','拉伸系数'],wall:['Wall thickness','近壁层厚度'],
   ratio:['Thickness ratio','厚度比'],gas:['Ideal gas','理想气体'],fixed:['Constant density','定密度'],constant:['Constant μ','常动力黏度'],
   sutherland:['Sutherland','Sutherland'],laminar:['Laminar','层流'],turbulent:['Turbulent','湍流'],estimate:['Plate estimate','平板估算'],
   manual:['Manual Cf','指定 Cf'],shear:['Manual shear','指定剪应力'],limit:['Minimum layers','最少整数层'],true:['Yes','是'],false:['No','否']};
 const metrics=['h1','yPlus','N','H','r','hn','coverage','transition','cells','memoryMiB'];
 const nativeOrder=['base','mode','control','N','H','h1','r','ratio','stretch','surfaceGrowth','volumeGrowth','V','Ma','rho','mu','muRef','TRef','S','L','T','P','Pg','Pref','R','gamma','cells'];
 const lengthKeys=new Set(['L','x','base','h1','H','y','actual','hn','delta','h1Check','core','sum','previousH','ceilingH','targetH']);
 const inUm=new Set(['h1','y','actual','h1Check']);
 const unitFor=k=>inUm.has(k)?'μm':['L','x','base'].includes(k)?'m':lengthKeys.has(k)?'mm':k==='memoryMiB'?'MiB':M.units[k]||'';
 const symbol=k=>M.symbols[k]||(['Ma','Re','L','T','V','P','a','q','x','y','H','r','S','N','R'].includes(k)?k:'');
 const num=(x,n=8)=>Number.isFinite(x)?String(Number(x.toPrecision(n))):'—';
 function value(k,x,n=8){
   if(!Number.isFinite(x))return '—';
   if(k==='coverage')return num(100*x,n)+'%';
   const u=unitFor(k),m=M.units[k]||(lengthKeys.has(k)?'m':u);
   const v=u!==m?M.convert(x,m,u):x;
   return num(v,n)+(u?' '+u:'');
 }
 function text(lang){
   const zh=lang!=='en',t=(en,cn)=>zh?cn:en;
   const pick=(d,k)=>Object.hasOwn(d,k)?t(...d[k]):k;
   const label=k=>pick(labels,k==='TRef'?'T0':k==='muRef'?'mu0':k);
   const source=k=>pick(types,k);
   const title=k=>label(k)+(symbol(k)&&!label(k).includes(symbol(k))?' '+symbol(k):'');
   return {t,zh,label,source,title,display:k=>pick(names,String(k))};
 }
 function origin(state,area,k){
   const item=state.origins?.[area+'.'+k];
   if(item)return item;
   if(area==='policy'||area==='zoneSetup'||(area==='flow'&&['R','gamma','T0','mu0','S','tolerance'].includes(k))||(area==='wall'&&['fraction','useL'].includes(k)))return 'default';
   return state.example?'preset':'user';
 }
 function table(header,rows,cls=''){
   return '<div class="md-table"><table class="'+esc(cls)+'"><thead><tr>'+header.map(x=>'<th>'+esc(x)+'</th>').join('')+
     '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 }
 function detailSteps(steps,lang){
   const {t,label}=text(lang);
   return !steps.length?'<p>'+t('No step can be derived from this input.','当前输入暂无可推导步骤。')+'</p>':
     '<ol class="md-steps">'+steps.map(x=>'<li><div><span>'+esc(label(x.key))+'</span><b>'+esc(num(x.value,11)+(x.unit==='1'?'':' '+x.unit))+'</b></div>'+
       '<code>'+esc(x.formula)+'</code><code>'+esc(x.substitution)+'</code><p>'+esc(x.description)+' <small>['+esc(x.ref==='re'?'lam':x.ref)+']</small></p></li>').join('')+'</ol>';
 }
 function sourceRows(d){
   const {t,label,source,display}=text(d.language),m=d.inputs.archive,p=d.plans[d.active];
   if(!m)return [];
   const unit=(k,v)=>lengthKeys.has(k)?value(k,v.value):num(v.value,10)+(v.unit&&v.unit!=='1'?' '+v.unit:'');
   const rows=nativeOrder.map(k=>{
     const a=m.values[k],v=a?.value;
     let compare;
     if(['h1','N','H','r'].includes(k))compare=p[k];
     else if(['V','T','P','rho','mu','L','Ma','R','gamma'].includes(k))compare=d.flow.ok?d.flow.values[k]:null;
     const actual=!a?source('missing'):typeof v==='string'?display(v):unit(k,a);
     const delta=pos(v)&&pos(compare)?num((compare/v-1)*100,5)+'%':'—';
     const prop=k==='cells'?t('Stored volume cells','存档体网格单元数'):k==='L'&&m.notes.includes('moment_reference')?t('Moment reference length','力矩参考长度'):label(k);
     return [prop,actual,a?source(a.origin):'—',a?(a.record?'#'+a.record+' · ':'')+a.field:'—',Number.isFinite(compare)?value(k,compare):'—',delta];
   });
   const target=d.wall.values,saved=m.values;
   const compareDesign=(key,label,theory,targetName)=>{
     const entry=saved[key];
     if(!d.wall.ok||!entry||!pos(theory))return;
     rows.push([label,value(key,entry.value),source(entry.origin),'#'+entry.record+' · '+entry.field,targetName+' '+value(key,theory),
       num((theory/entry.value-1)*100,5)+'%']);
   };
   compareDesign('h1',t('From target wall distance','按目标计算的首层'),target.h1,'Y⁺ = '+num(target.target));
   compareDesign('H',t('Plate reference thickness','平板参考厚度'),target.delta,'δ₉₉');
   return rows;
 }
 const pos=x=>Number.isFinite(x)&&x>0;
 function sourceNotes(d){
   const {t}=text(d.language),m=d.inputs.archive;
   if(!m)return [t('No native controls or solved Wall Y⁺ attached.','未关联原生设置与求解后 Wall Y⁺ 分布。')];
   const tags=new Set(m.notes||[]),v=[];
   if(m.state==='table')return [t('This table contains '+m.rowCount+' input rows. Its wall coverage and topology have not been verified. Set meshed face counts separately.',
     '壁面 CSV 共 '+m.rowCount+' 行，未核实壁面覆盖范围或拓扑。铺层面数需另行输入。')];
   if(m.state==='legacy')v.push(t('This earlier archive contains no independent mesh settings.','旧版记录未保存可独立核对的网格设置。'));
   if(m.state==='unsupported'||m.state==='unverified')v.push(t('Mesh settings could not be verified. Review remaining evidence separately.','网格设置未核实，其他证据请分项查看。'));
   if(!m.operation)v.push(t('No unique supported automated mesh operation was identified.','未识别到唯一且受支持的自动网格操作。'));
   if(m.operation)v.push(t('Default controls of operation #','当前显示网格操作的默认控制，记录号 #')+m.operation+t('. These are settings, not measured mesh dimensions.','。该记录为设置值，实际生成尺寸待核实。'));
   if(m.dirty===true)v.push(t('The mesh operation is marked dirty. The stored mesh can predate these settings.','网格操作标记为待更新，已存网格可能早于当前设置。'));
   if(m.custom||tags.has('custom_unknown'))v.push(t('Local mesh overrides may differ from the defaults.','局部控制可能覆盖默认铺层参数。'));
   if(tags.has('moment_reference'))v.push(d.inputs.origins?.['flow.L']==='referenced'?
     t('The moment reference length was explicitly adopted for Re.','已明确采用力矩参考长度计算 Re。'):
     t('Confirm whether the moment reference length also defines Re.','请确认力矩参考长度是否也用于定义 Re。'));
   if(tags.has('size_conflict'))v.push(t('The stored first height conflicts with total thickness.','存档首层厚度与总厚度矛盾。'));
   if(tags.has('tanh'))v.push(t('Geometric predictions are disabled for the hyperbolic tangent setting.','双曲正切设置已禁用几何级数推算。'));
   for(const k of tags)if(k.startsWith('conflicting_'))v.push(t('Conflict between the native control and the case record for ','原生设置与归档参考量冲突，暂停带入 ')+k.slice(12));
   if(!m.wall)v.push(t('No verified solved Wall Y⁺ distribution for this selection.','当前选择没有可核实的求解后 Wall Y⁺ 分布。'));
   return v;
 }
 function native(d){
   const {t}=text(d.language),m=d.inputs.archive;
   if(!m)return '<p>'+t('No native case attached. Actual mesh settings and solved Wall Y⁺ are missing.','没有关联原生案例。原生网格设置与求解后 Wall Y⁺ 均缺失。')+'</p>';
   const w=m.wall;
   return '<p><b>'+esc(m.name)+'</b> · '+esc(m.step!=null?t('Step ','步号 ')+m.step:t('No saved-step match','无配对保存步'))+'</p>'+
     sourceNotes(d).map(note=>'<p class="md-note">'+esc(note)+'</p>').join('')+
     (w?'<section class="md-measured"><h3>'+t('Solved Wall Y⁺ · selected surfaces','求解后 Wall Y⁺ · 已选壁面')+'</h3>'+
       table([t('Faces','面数'),t('Minimum','最小'),t('Median','中位数'),t('P95','第 95 百分位'),t('Maximum','最大'),t('Area mean','面积加权均值')],
         [[w.count,...[w.min,w.median,w.p95,w.max,w.areaMean].map(x=>num(x,7))]])+
       '<div class="md-bars">'+w.bins.map((a,j)=>'<div><span>'+['≤ 1','(1, 5]','(5, 30]','(30, 100]','> 100'][j]+'</span><span class="md-track"><i style="width:'+num(a*100/w.count)+'%"></i></span><b>'+a+' · '+num(a*100/w.count,4)+'%</b></div>').join('')+'</div><p>'+
       t('Bins and nearest-rank percentiles use face count. The mean uses face area. The local planning value is ','分箱和最近秩分位数按面数统计，均值按面积加权。当前方案的局部预计值为 ')+num(d.plans[d.active].yPlus)+
       t('. A pointwise error requires the same location and flow state.','。计算逐点误差还需相同的位置和流动状态。')+'</p></section>':'')+
     table([t('Property','参数'),t('Case','存档值'),t('Source','来源'),t('Record','定位'),t('Current design','当前设计'),t('Change','相对存档')],sourceRows(d))+
     '<p class="md-hash">'+(m.state==='table'?'CSV':'SIM')+' SHA-256 · '+esc(m.source)+(m.digest?'<br>Mesh SHA-256 · '+esc(m.digest):'')+(w?.fieldDigest?'<br>Wall SHA-256 · '+esc(w.fieldDigest):'')+'</p>';
 }
 function layers(d,i,offset=0,n=200){
   const {t}=text(d.language),p=d.plans[i];
   if(!p.rows.length)return '<p>'+t('No validated geometric stack for this plan.','本方案暂无可列出的几何级数层。')+'</p>';
   return table([t('Layer','层号'),t('Height, μm','层厚 μm'),t('Cumulative, mm','累计 mm'),t('Centre, mm','中心距壁 mm'),t('Ratio','与上一层之比')],
     p.rows.slice(offset,offset+n).map(a=>[a.n,num(a.h*1e6,9),num(a.cumulative*1e3,9),num(a.center*1e3,9),num(a.ratio,9)]));
 }
 function compare(d){
   const {t,label}=text(d.language);
   return table([t('Metric','比较项'),...d.plans.map(x=>x.name)],metrics.map(k=>[label(k),...d.plans.map(x=>value(k,x[k]))]),'md-compare');
 }
 function regionTable(d){
   const {t}=text(d.language),z=d.regions;
   if(!z.rows.length)return '';
   const row=v=>[v.name,value('x',v.x,6),num(v.target,5),value('h1',v.h1,6),value('H',v.H,6),num(v.N),num(v.r,7),num(v.yPlus,5),num(v.measured?.p95,5),num(v.measured?.max,6)];
   const detail=v=>[v.name,!v.enabled?t('Excluded','不参与'):v.valid?t('Calculated','已估算'):t('Check inputs','待核实'),
     value('V',v.localSpeed,6),value('hn',v.hn,6),value('coverage',v.coverage,5),num(v.transition,5),num(v.sourceFaces,12),num(v.faces,12),
     v.faceSource==='selected'?t('Saved group','已选面组'):v.faceSource==='user'?t('User','手动'):v.faceSource==='imported'?t('Worksheet','计算单'):'—',num(v.cells,12),num(v.memoryMiB,6)];
   return '<div class="md-zsummary">'+t('Included regions ','参与区域 ')+z.enabled+'　·　'+t('With a count estimate ','可估单元数 ')+z.estimated+
     (z.cells==null?'':'　·　'+t('Estimated prisms on selected faces ','已选壁面预计棱柱单元 ')+z.cells)+'</div>'+
     table([t('Region','区域'),'x',t('Target Y⁺','目标 Y⁺'),'h₁','H','N','r',t('Est. Y⁺','预计 Y⁺'),t('Solved P95','实算 P95'),t('Solved max','实算最大值')],z.rows.map(row),'md-compare')+
     '<h3>'+t('Core transition and cost','核心过渡与资源估算')+'</h3>'+
     table([t('Region','区域'),t('Design','铺层'),'V','hₙ','H / δ₉₉','Δcore/hₙ',t('Original faces','原面数'),t('Plan faces','设计面数'),t('Count from','面数来源'),t('Est. cells','估算单元'),'MiB'],z.rows.map(detail),'md-compare')+
     '<p class="md-hint">'+t('Region estimates share the material properties. Local x starts at the physical boundary-layer origin. Face counts come from a selected surface or an explicit entry. The total covers only disjoint, unchanged, fully parameterized saved groups.',
       '各区共用物性。局部 x 从边界层起点量取。面数来自已选壁面或手动输入，只有互不重叠、未修改面数且输入完整的存档面组才自动合计。')+'</p>';
 }
 function regionReport(d){
   const {t}=text(d.language),z=d.regions;
   if(!z.rows.length)return '';
   const cfg=d.inputs.zoneSetup;
   return '<h2>'+t('Wall regions and local controls','壁面分区与局部控制')+'</h2>'+
     '<p>'+t('Nominal geometric design only. No surface or volume cells were generated.','仅作几何级数铺层设计，未生成表面或体网格。')+
     ' H / δ₉₉ = '+num(cfg.coverage)+' · rmax = '+num(cfg.rMax)+'</p>'+regionTable(d)+
     z.rows.map(v=>'<h3>'+esc(v.name)+'</h3><p>'+esc(v.notes.join(' '))+'</p>'+
       '<p>'+esc(t('Region lengths and sizing targets describe a design assumption. The solved values come only from the linked field.','局部长度及设计目标属于试算输入。实算分布仅来自配对的已保存场。'))+'</p>'+
       (v.enabled&&v.steps?.length?'<p>'+esc(t('Local edge speed','局部参考速度'))+' '+esc(value('V',v.localSpeed))+' · '+
         esc(t('Core spacing','核心法向尺寸'))+' '+esc(value('core',v.core))+' · rmax = '+num(v.rMax)+'</p>'+
         (v.assumptions.H==='coverage'&&v.delta?'<p>H = '+num(cfg.coverage)+' × '+num(v.delta)+' m = '+num(v.H)+' m</p>':'')+
         detailSteps(v.steps,d.language):'')).join('');
 }
 function refs(d){
   const {t}=text(d.language);
   return '<ul class="md-refs">'+d.references.map(([k,name,url,hint])=>'<li><b>['+esc(k)+']</b> '+(url?'<a target="_blank" rel="noreferrer noopener" href="'+esc(url)+'">'+esc(name)+'</a>':esc(name))+' · '+esc(hint)+'</li>').join('')+
     '<li><b>[design]</b> '+t('Layer count, coverage and size ratios follow the displayed geometric definitions. Resource estimates depend on the supplied costs.','层数、覆盖率及尺寸比依照列出的几何定义计算。资源估算依赖输入的单元开销。')+'</li></ul>';
 }
 function warnings(items,lang){
   const {t}=text(lang);
   const label={error:t('Conflict','需更正'),missing:t('Missing','缺项'),warning:t('Review','需复核'),info:t('Note','说明')};
   return items.map(x=>'<p class="md-note md-'+esc(x.severity)+'"><b>'+label[x.severity]+'</b> '+esc(x.message)+'</p>').join('');
 }
 const sections=d=>[['flow',d.flow],['wall',d.wall],...d.plans.map(p=>[p.name,p])];
 function entries(d){
   const {label,source,display}=text(d.language);
   const out=[];
   for(const [key,obj]of [['flow',{...d.flow.inputs,...d.inputs.flow,tolerance:d.flow.tolerance}],['wall',d.inputs.wall],['resources',d.inputs.resources],['policy',d.policy],...d.inputs.plans.map(p=>[p.name,p])]){
     for(const [k,x]of Object.entries(obj)){
       if(x==null||x===''||k==='name'||k==='calibration'||k==='unverifiedWall')continue;
       if(D.modes[obj.solve]&&['h1','H','r','N','rMax'].includes(k)&&(!D.modes[obj.solve].includes(k)||k==='h1'&&obj.link))continue;
       const fallback=(key==='policy'||key==='flow')&&!Object.hasOwn(d.inputs[key],k);
       out.push([key,label(k),typeof x==='number'?num(x,13):display(x),M.units[k]||'1',source(fallback?'default':origin(d.inputs,key,k))]);
     }
   }
   return out;
 }
 function feedbackBlock(d){
   const s=d.inputs.feedback;
   if(!s?.selected)return '';
   const {t}=text(d.language),q=s.selected,p=q.patchLimit,m=q.solved.local,c=s.config;
   const engine=node?require('./wall-feedback.js'):root.CFDWallFeedback;
   const tips=engine.describe(q,c,d.language);
   const unit=(v,u)=>Number.isFinite(v)?num(v,10)+' '+u:'—';
   const h=(v)=>v>0?unit(v*1e6,'μm'):'—';
   const detail=[];
   detail.push([t('Surface group and stored face','面组与存档面号'),q.name+' / '+q.face],
     [t('Original Y⁺ / target','原值 / 试算目标'),num(q.yplus)+' / '+num(c.target)],
     [t('Trial band / fraction / cap','试算区间 / 中心占比 / 上限'),'['+c.lower+', '+c.upper+'] / '+c.fraction+' / '+c.rMax],
     [t('Flagged / total','范围外 / 所选面数'),s.flagged+' / '+s.count],
     [t('Selected group / connected patch','本组超限 / 所在连通片'),q.groupFlagged+' / '+(q.patchCount??'—')],
     [t('Owner / stored wall distance','相邻单元 / 原档壁距'),(q.owner??'—')+' / '+unit(q.distance,'m')],
     [t('Owner density / friction velocity / viscosity','相邻密度 / 摩擦速度 / 黏度'),unit(q.ownerRho,'kg/m³')+' / '+unit(q.ustar,'m/s')+' / '+unit(q.ownerMu,'Pa·s')],
     [t('Shape / normal centroid projection','形状 / 形心法向投影'),(q.geometry?.shape||'—')+' / '+unit(q.geometry?.centroid_normal_m,'m')],
     [t('Pointwise y / h₁','单点中心距 / 完整首层'),h(m.centre)+' / '+h(m.h1)],
     [t('Height from wall shear','壁面剪切估算首层'),h(m.shearHeight)],
     [t('Patch constraint · face / h₁','连通片约束 · 面号 / 首层'),(p?.face??'—')+' / '+h(p?.h1)],
     [t('Local estimate at the limiting face','限制面剪切估算首层'),h(p?.shearHeight)]);
   const formulas=m.basis==='owner'?'Y⁺ = ρowner · Ustar · WallDistance / μ':m.basis==='shear'?'ℓν = μ / √(ρ |τw|)':'ℓν = d / Y⁺';
   return '<section><h2>'+t('Diagnosis to local mesh trial','自动诊断与局部网格联动')+'</h2>'+
     '<p>'+t('Saved source','存档依据')+' · '+esc(s.method)+' · '+esc(m.basis)+' · '+t('step','步号')+' '+esc(s.step??'—')+'</p>'+
     '<p class="md-note">'+esc(tips.action)+'</p>'+table([t('Evidence','证据'),t('Original or reconstructed value','原值或复算值')],detail)+
     '<p>'+esc(formulas)+' · h₁ = Y⁺target × ℓν / f = '+num(c.target)+' × '+num(1/m.scale)+' / '+num(c.fraction)+' m</p>'+
     '<p>'+t('Reference roles when linked. A stores the original controls, B keeps h₁, C is local and D is a point reference. Any subsequent edits must be checked separately.',
       '初始联动时 A 为原案，B 保留首层，C 为局部试算，D 为单点反算对照。后续手动修改需另查。')+'</p>'+
     '<ol>'+tips.tasks.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ol>'+
     '<p class="md-hash">'+esc(s.source||'')+'<br>'+esc(s.field||'')+'</p></section>';
 }
 function csv(d){
   const {t,label}=text(d.language),lines=[];
   const cell=x=>{
     if(typeof x==='number'&&Number.isFinite(x))return String(x);
     const raw=String(x??'').replace(/\0/g,'');
     const s=/^[\s]*[=+@-]/.test(raw)?"'"+raw:raw;
     return '"'+s.replace(/"/g,'""')+'"';
   };
   const row=(...a)=>lines.push(a.map(cell).join(','));
   row('CFDLens.MeshDesign/1',d.version,t('Source SI units','输入以 SI 为基准'),d.inputs.example?'DLR-F6 · example':'worksheet');
   row('input','section','parameter','value','unit','source');
   for(const line of entries(d))row('input',...line);
   row('step','section','parameter','result','unit','formula','substitution','meaning','source');
   for(const [k,s]of sections(d)){
     for(const x of s.steps)row('step',k,x.key,x.value,x.unit,x.formula,x.substitution,x.description,x.ref==='re'?'lam':x.ref);
     for(const i of s.issues)row('check',k,i.code,i.severity,i.message);
   }
   for(const i of d.issues)row('check','worksheet',i.code,i.severity,i.message);
   if(d.inputs.feedback){
     const s=d.inputs.feedback,x=s.selected;
     row('feedback','method','step','source','surface','group','face','Y+','target','full_point_m','limiting_face','limit_h1_m','patch_faces','needs_check');
     row('feedback',s.method,s.step,s.source,s.field,x.name,x.face,x.yplus,s.config.target,x.solved.local.h1,x.patchLimit?.face,x.patchLimit?.h1,x.patchCount,x.requireCheck);
   }
   if(d.inputs.archive){
     const m=d.inputs.archive;
     row('source',m.state==='table'?'CSV SHA-256':'SIM SHA-256',m.source,'step',m.step,'run',m.run);
     if(m.digest)row('source','settings SHA-256',m.digest);
     for(const e of sourceRows(d))row('case',...e);
     if(m.wall){
       for(const k of ['count','min','median','areaMean','p95','max','face','step','fieldDigest'])row('solved','Wall Y+',k,m.wall[k]);
       row('solved','Wall Y+','face count',...m.wall.bins,'≤1 | (1,5] | (5,30] | (30,100] | >100');
     }
     for(const line of sourceNotes(d))row('source',line);
   }else row('missing',t('No linked solved wall distribution or native settings.','未关联原生设置和已求解壁面分布。'));
   for(const v of d.applicability)row('scope',v);
   if(d.regions.rows.length){
     row('zone_settings','H/delta',d.inputs.zoneSetup.coverage,'rMax',d.inputs.zoneSetup.rMax,'sharedX',d.inputs.zoneSetup.sharedX);
     const ids=['name','enabled','valid','source','x','localSpeed','target','ReX','cf','tau','uTau','delta','h1','H','rMax','N','r','hn','coverage','yPlus','core','transition','sourceFaces','faces','faceSource','cells'];
     row('wall_region',...ids,'solved_p95','solved_max','notes');
     for(const z of d.regions.rows){
       row('wall_region',...ids.map(k=>z[k]),z.measured?.p95,z.measured?.max,z.notes.join(' '));
       for(const x of z.steps||[])row('zone_step',z.name,x.key,x.value,x.unit,x.formula,x.substitution,x.description,x.ref);
     }
   }
   for(const a of d.references)row('reference',...a);
   row('plan','name',...metrics);
   for(const p of d.plans)row('plan',p.name,...metrics.map(k=>p[k]));
   row('layer','plan','n','h_m','cumulative_m','center_m','ratio','last_height_m');
   for(const p of d.plans)for(const v of p.rows)row('layer',p.name,v.n,v.h,v.cumulative,v.center,v.ratio,v.n===p.N?p.hn:null);
   return '\ufeff'+lines.join('\r\n')+'\r\n';
 }
 function report(d,log=false){
   const {t,zh}=text(d.language),p=d.plans[d.active],title=t('Mesh design and boundary layers','网格设计与边界层计算');
   const sourceName=d.inputs.archive?.name||(d.inputs.example?t('DLR-F6 · editable example','DLR-F6 · 可编辑验算例'):t('Local worksheet','本地计算单'));
   const parts=sections(d).map(([k,v],j)=>{
     const heading=j===0?t('Flow state','物理工况'):j===1?t('First cell and boundary layer','首层和边界层'):t('Plan ','方案 ')+k;
     return '<section><h2>'+esc(heading)+'</h2>'+warnings(v.issues,d.language)+detailSteps(v.steps,d.language)+
       (j>=2&&v.rows.length?'<h3>'+t('Layer distribution','逐层分布')+'</h3>'+layers(d,j-2)+(v.rows.length>200?'<p>'+
       t('First 200 and last 5 shown. CSV and JSON contain all rows.','列出前 200 层及末 5 层，完整逐层表见 CSV 和 JSON。')+'</p>'+layers(d,j-2,Math.max(200,v.rows.length-5),5):''):'')+'</section>';
   }).join('');
   return '<!doctype html><html lang="'+(zh?'zh-CN':'en')+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>CFDLens · '+title+'</title>'+
    '<style>*{box-sizing:border-box}body{color:#122f41;font:15px/1.6 Segoe UI,Microsoft YaHei,sans-serif;margin:0 auto;max-width:1160px;padding:32px 4%;font-variant-numeric:tabular-nums}header{border-top:6px solid #067568;padding-top:12px}header b,a{color:#006e67}h1,h2,h3,p{margin:10px 0}h1{line-height:1.25}h2{padding:16px 0 6px;border-bottom:1px solid #c8dce1;font-size:21px}h3{font-size:16px}section{min-width:0}.md-table{overflow:auto}table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:7px;border-bottom:1px solid #dae5e7;text-align:right;overflow-wrap:anywhere}td:first-child,th:first-child{text-align:left}th{background:#eff5f6}li,tr,.md-note{break-inside:avoid}.md-note{border-left:3px solid #a9550c;background:#fff5e1;padding:10px}.md-error{color:#922e1e}.md-steps li div{display:flex;gap:2em}.md-steps code{display:block;white-space:normal;overflow-wrap:anywhere}.md-steps li{border-bottom:1px solid #cddde2;padding:8px 0}.md-steps p,.md-hash{font-size:13px;color:#455f70}.md-hash{overflow-wrap:anywhere}.md-bars>div{display:grid;grid-template-columns:96px 1fr 168px;gap:10px}.md-track{background:#e7eff2}.md-track i{display:block;background:#00776c;height:100%}svg{display:block;width:100%;height:auto}.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,416px),1fr));gap:22px}small{color:#465f72}.md-refs{overflow-wrap:anywhere}@media print{body{max-width:none;padding:0;font-size:11pt}.md-table{overflow:visible}table{font-size:8.5pt}td,th{padding:4px}h1,h2,h3{break-after:avoid}thead{display:table-header-group}.charts{display:block}*{print-color-adjust:exact}}</style></head><body>'+
    '<header><b>CFDLens '+d.version+' · '+t('ENGINEERING WORKSHEET','工程计算单')+'</b><h1>'+title+'</h1><p>'+esc(sourceName)+' · '+t('Active plan ','当前方案 ')+esc(p.name)+' · '+
    t('Calculated locally · no solver execution','本地计算 · 未启动求解器')+'</p><p>'+t('First-cell centre / full design height','目标首层中心距 / 完整厚度')+'　<b>'+
    esc(value('y',d.wall.ok?d.wall.values.y:null))+' / '+esc(value('h1',d.wall.ok?d.wall.values.h1:null))+'</b></p></header>'+
    warnings(d.issues,d.language)+'<h2>'+t('Design comparison','方案比较')+'</h2>'+compare(d)+
    '<p>'+t('Geometric relation for layer i','第 i 层的几何关系')+'　hᵢ = h₁rⁱ⁻¹ · Hᵢ = Σⱼ₌₁ⁱ hⱼ · yᵢ = Hᵢ₋₁ + f hᵢ · f = '+num(d.wall.values.fraction)+'</p>'+
    (d.ready?'<h3>'+t('STAR-CCM+ settings for review','STAR-CCM+ 建议参数')+'</h3><pre style="white-space:pre-wrap">'+esc(D.copyText(d))+'</pre>':'<p class="md-note">'+t('No transferable geometric setting for the selected plan.','当前方案尚无可复制的几何级数设置。')+'</p>')+
    feedbackBlock(d)+regionReport(d)+'<h2>'+t('Case evidence','案例依据')+'</h2>'+native(d)+'<h2>'+t('Inputs and adjustable guides','输入与可调提示线')+'</h2>'+
    table([t('Section','类别'),t('Parameter','参数'),t('Value','输入值'),t('Unit','单位'),t('Source','来源')],entries(d))+
    '<h2>'+t('Computed curves','计算曲线')+'</h2><div class="charts">'+plots.print(d,{zh,log,key:'r'})+'</div>'+parts+
    '<h2>'+t('Applicability and checks still required','适用条件与待验证项')+'</h2><ul>'+d.applicability.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'+
    '<h2>'+t('Methods and references','公式及资料来源')+'</h2>'+refs(d)+'</body></html>';
 }
 function json(d){
   const {growth,height,...data}=d;
   return JSON.stringify({...data,unitSystem:'SI',provenance:'Source data are labeled on the inputs. Computed wall and layer values are predictions.',
     calculatedAt:new Date().toISOString(),starSettings:D.copyText(d)||null,unverified:sourceNotes(d),
     units:{...M.units,rows:'h, cumulative, center in m. ratio = h(n)/h(n-1).',coverage:'fraction',transition:'core/hn'}});
 }
 // Restore input cells only. Recalculation never promotes a file to native or solved evidence.
 function restore(o){
   if(!o||o.schema!=='CFDLens.MeshDesign/1'||o.unitSystem!=='SI'||!Array.isArray(o.inputs?.plans)||o.inputs.plans.length!==4)throw Error('worksheet');
   const s=D.empty(),a=o.inputs;
   const fill=(key,dst,src,keys)=>{
     if(!src||typeof src!=='object'||Array.isArray(src))throw Error('worksheet');
     for(const k of keys){
       const x=src[k];if(x==null||x==='')continue;
       if(typeof x!=='number'||!Number.isFinite(x))throw Error('worksheet');
       dst[k]=x;s.origins[key+'.'+k]='imported';
     }
   };
   const choice=(x,choices)=>{if(!choices.includes(x))throw Error('worksheet');return x};
   fill('flow',s.flow,a.flow,['Ma','Re','L','T','Tt','P','Pg','Pref','rho','V','mu','nu','R','gamma','S','T0','mu0','tolerance']);
   fill('wall',s.wall,a.wall,['x','ReX','target','fraction','actual','H','cf','tau']);
   fill('resources',s.resources,a.resources,['core','faces','bytes']);
   fill('policy',s.policy,a.policy,Object.keys(D.defaultPolicy));
   s.flow.viscosity=choice(a.flow.viscosity,['constant','sutherland']);s.flow.medium=choice(a.flow.medium,['gas','fixed']);
   s.wall.regime=choice(a.wall.regime,['turbulent','laminar']);s.wall.friction=choice(a.wall.friction,['estimate','manual','shear']);
   s.wall.useL=choice(a.wall.useL,[true,false]);
   for(const [i,p]of a.plans.entries()){
     const z=s.plans[i];fill(z.name,z,p,['h1','H','N','r','rMax']);
     if(p.calibration||p.unverifiedWall)z.unverifiedWall=true;
     z.model=choice(p.model,['geometric','tanh','unknown']);z.solve=choice(p.solve,Object.keys(D.modes));z.link=choice(p.link,[true,false]);
   }
   if(a.zones!=null){
     if(!Array.isArray(a.zones)||a.zones.length>160)throw Error('worksheet');
     fill('zoneSetup',s.zoneSetup,a.zoneSetup,['coverage','rMax']);
     s.zoneSetup.sharedX=choice(a.zoneSetup.sharedX,[true,false]);
     for(const [i,z]of a.zones.entries()){
       if(!z||typeof z.name!=='string'||z.name.length>100||/[\0-\x1f]/.test(z.name))throw Error('worksheet');
       const item={name:z.name,enabled:z.enabled!==false};
       fill('zone'+i,item,z,['x','V','target','tau','h1','H','core','rMax','faces']);
       s.zones.push(item);
     }
   }
   s.active=choice(a.active,[0,1,2,3]);s.restored=true;return s;
 }
 const api=Object.freeze({text,origin,value,num,unitFor,symbol,table,detailSteps,sourceRows,sourceNotes,native,layers,compare,regionTable,refs,warnings,metrics,report,json,csv,restore});
 if(node)module.exports=api;else root.CFDMeshReport=api;
})(globalThis);
