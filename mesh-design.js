/* Assemble local, reproducible design worksheets from the shared SI engine.
 * The engineering report and interactive application consume the same results. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const M=node?require('./mesh.js'):root.CFDMesh;
 const W=node?require('./wall-feedback.js'):root.CFDWallFeedback;
 const tr=lang=>lang==='en'?(en,zh)=>en:(en,zh)=>zh;
 const pos=x=>Number.isFinite(x)&&x>0,shown=M.fmt;
 const defaultPolicy=Object.freeze({growth:1.25,coverage:1,deviation:.2,transition:2,compressible:.3,sonicLow:.8,sonicHigh:1.2});
 const modes=Object.freeze({r:['h1','N','H'],N:['h1','H','r'],h1:['H','N','r'],H:['h1','N','r'],limit:['h1','H','rMax']});
 const refs=[
   ['gas','NASA Glenn · Isentropic Flow Equations','https://www.grc.nasa.gov/www/k-12/airplane/isentrop.html','Ma, a, T / Tₜ'],
   ['eos','NASA Glenn · Equation of State','https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/equation-of-state/','P = ρRT'],
   ['q','NASA Glenn · Dynamic Pressure','https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/dynamic-pressure-2/','q = ρV²/2'],
   ['suth','B. J. Cantwell · Stanford AA283, `1.3 · 2024','https://web.stanford.edu/~cantwell/AA283_Course_Material/AA283_Course_BOOK/AA283_Aircraft_and_Rocket_Propulsion_BOOK_Brian_J_Cantwell_May_28_2024.pdf#page=25','μ(T), 273.15 K, 110.4 K, 1.716 × 10⁻⁵ Pa·s'],
   ['lam','Caltech · AE101 Guide, `5, p.59','https://shepherd.caltech.edu/T5/resources/AE101_Guide.pdf#page=63','Reₓ, Cf = 0.664/√Reₓ, δ₉₉ = 5x/√Reₓ'],
   ['turb','B. J. Cantwell · Stanford AA210, `8, Eqs. 8.250–8.254','https://web.stanford.edu/~cantwell/AA210A_Course_Material/AA210A_Course_BOOK/AA210_Fundamentals_of_Compressible_Flow_BOOK_Brian_J_Cantwell_Jan_2022.pdf#page=232','Cf, δ, uτ, y⁺'],
   ['sum','Wolfram MathWorld · Finite Geometric Series','https://mathworld.wolfram.com/FiniteGeometricSeries.html','H = ∑ h₁rⁱ'],
   ['star','Siemens · Simcenter STAR-CCM+ 20.06.007 · Prism Layer Mesher Reference','','GUID-4C8A4324-A030-42AB-8726-FD0B5EC80D79'],
   ['regions','Siemens · Simcenter STAR-CCM+ 20.06.007 · Prism Layer Mesher','','GUID-4B9B4787-0BEF-4DC6-834D-59346F0C8316']
 ];
 const limits=lang=>{
   const t=tr(lang);
   return [
     t('Use local, smooth, zero-pressure-gradient flat-plate correlations. Select laminar or turbulent flow explicitly. Transition is not predicted.',
       '采用局部光滑零压力梯度平板关联式。请按实际流态选择层流或湍流，转捩位置需单独判断。'),
     t('Treat estimates as starting values in transonic flow, shocks, strong pressure gradients, curved surfaces, separation and internal engine flows. Recheck with local wall properties, skin friction, heat transfer and mesh quality.',
       '跨声速、激波、强压力梯度、曲面、分离和发动机内部流动只宜用作初值。需按局部壁面物性、摩擦、换热和网格质量复核。'),
     t('Use absolute static pressure and kelvin. Pg needs an explicit reference. Total temperature assumes a calorically perfect gas. Sutherland defaults are for air. Constant density disables the gas law.',
       '状态方程使用绝对静压和开尔文。表压须指定参考压，总温关系假设定比热理想气体。Sutherland 默认参数适用于空气，定密度模式停用气体状态方程。'),
     t('The centre fraction is a normal-distance assumption for each layer. Review the actual centroid distance on curved or skew cells. A projected Y⁺ requires a solved Wall Y⁺ field for verification.',
       '中心距占比是各层法向距离的几何假设。曲面和偏斜单元应复核实际形心。预计 Y⁺ 需用求解后的 Wall Y⁺ 场核查。'),
     t('A fixed geometric ratio only applies to geometric progression. Surface growth, volume growth, thickness ratio and hyperbolic stretch are separate controls.',
       '固定几何增长率仅适用于几何级数。表面增长率、体网格增长率、首末层厚度比和双曲正切拉伸系数必须分别处理。'),
     t('Cell counts assume one prism per supplied face per layer. Retraction, clipping, local overrides and topology can change the generated mesh. Memory uses only the supplied bytes per cell.',
       '单元数按每个给定壁面每层一个单元粗估。削减、截断、局部覆盖及拓扑变化会改变实网格。内存估算只使用用户提供的单元字节数。'),
     t('Compare a local estimate and a global distribution only as context. No test of design suitability or solver execution is included.',
       '局部平板估算与整组壁面分布的对照仅供定位。未启动求解器，未验证设计适用性。')
   ];
 };
 function empty(){
   return {example:false,flow:{viscosity:'constant',medium:'gas',R:287.05,gamma:1.4},wall:{regime:'turbulent',fraction:.5,friction:'estimate',useL:true},
     plans:['A','B','C','D'].map(name=>({name,model:'geometric',solve:'r',link:false})),resources:{},policy:{...defaultPolicy},active:0,origins:{},archive:null,
     zones:[],zoneSetup:{rMax:1.2,coverage:1,sharedX:false}};
 }
 function example(){
   const s=empty();
   s.example=true;
   Object.assign(s.flow,{Ma:.75,Re:3000000,L:.1412,T:300,mu:1.85508e-5});
   Object.assign(s.wall,{target:1,actual:2e-6,H:.0012});
   s.plans=[
     {name:'A',solve:'r',h1:2e-6,N:18,H:.0012},
     {name:'B',solve:'r',h1:2e-6,N:27,H:.00265},
     {name:'C',solve:'limit',h1:2e-6,H:.00265,rMax:1.2},
     {name:'D',solve:'H',h1:2e-6,N:20,r:1.2}
   ].map(p=>({...p,model:'geometric',link:false}));
   return s;
 }
 function fromCase(doc,provided=null){
   const m=doc.mesh,s=empty();
   if(!m)return s;
   const v=m.values;
   s.archive={...m,run:doc.run||null,name:String(doc.name||'').split(/[\\/]/).pop().slice(0,120),step:doc.step??null};
   if(m.groups)s.zones=m.groups.map((g,i)=>m.state==='table'?{name:g.name||'#'+(i+1),enabled:true}:{name:g.name||'#'+(i+1),group:i,faces:g.count,enabled:true});
   function transfer(k,group='flow',dest=k){
     const entry=v[k];
     if(entry==null||m.notes.includes('conflicting_'+k))return;
     const loc=group==='A'?s.plans[0]:s[group];
     loc[dest]=entry.value;s.origins[group+'.'+dest]=entry.origin;
   }
   s.flow.medium=m.fixed?'fixed':'gas';
   for(const k of ['R','gamma','T','Ma','P','Re','mu','V','rho','Tt'])transfer(k);
   if(v.Pref&&v.Pg){transfer('Pref');transfer('Pg')}
   if(v.L&&!m.notes.includes('moment_reference'))transfer('L');
   if(v.muRef&&v.TRef&&v.S){
     s.flow.viscosity='sutherland';transfer('muRef','flow','mu0');transfer('TRef','flow','T0');transfer('S');
   }
   if(v.h1)transfer('h1','wall','actual');
   if(v.H)transfer('H','wall');
   const p=s.plans[0];
   p.model=['geometric','tanh'].includes(v.mode?.value)?v.mode.value:'unknown';
   if(v.mode)s.origins['A.model']=v.mode.origin;
   p.solve=v.control?.value==='stretch'?'h1':'r';
   for(const key of ['h1','H','N','r'])transfer(key,'A');
   if(v.control?.value==='ratio'&&v.mode?.value==='geometric'&&v.N?.value>1&&pos(v.ratio?.value)){
     p.solve='h1';p.r=v.ratio.value**(1/(v.N.value-1));s.origins['A.r']='derived';
   }
   const shot=provided?W?.checked(doc,provided):W?.summary(W.evaluate(doc));
   if(provided&&!shot)throw Error('source');
   if(shot?.selected?.solved?.local)attachFeedback(s,shot,!!provided);
   return s;
 }
 // A is the archived control. B holds the original h1 with the proposed
 // cap. C is local to the selected patch. D preserves the point calculation.
 function attachFeedback(s,shot,activate){
   const x=shot.selected,c=shot.config,L=x.solved.local;
   const basis={face:x.face,name:x.name,scale:L.scale,source:shot.source,target:c.target,fraction:c.fraction,
     patchFace:x.patchLimit?.face,patchScale:x.patchLimit?.scale,method:L.basis,needsReview:!!x.requireCheck,
     low:c.lower,high:c.upper,minScale:x.bounds?.minScale,maxScale:x.bounds?.maxScale,
     originalMode:x.mode,independent:x.mode!=='geometric',directionConflict:x.directionConflict};
   s.feedback=shot;
   s.wall.fraction=c.fraction;s.origins['wall.fraction']='trial';
   const fill=(i,v,role)=>{
     if(!v||!pos(v.h1))return;
     const p=s.plans[i];
     p.link=false;p.model='geometric';p.solve='limit';
     p.h1=v.h1;p.rMax=c.rMax;if(pos(v.H))p.H=v.H;
     p.calibration={...basis,role};
     for(const k of ['h1','H','rMax'])s.origins[p.name+'.'+k]='trial';
   };
   if(x.mode!=='geometric'&&!c.geometric||!x.bounds?.feasible)return;
   fill(1,x.baseline,'baseline');
   fill(2,x.trial,x.trial?.rule==='patch'?'patch':'trial');
   if(x.patchCount>1||x.trial?.rule==='hold')fill(3,x.solved,'point');
   if(x.mode==='geometric'&&s.plans[0].model==='geometric')s.plans[0].calibration={...basis,role:'archive'};
   if(activate)s.active=x.checkGeometry&&s.plans[1].calibration?1:2;
 }
 function resources(state,lang){
   const t=tr(lang),r=state.resources||{},p={},issues=[];
   for(const k of ['core','faces','bytes']){
     if(r[k]==null||r[k]==='')continue;
     const v=M.scalar(r[k]);
     if(!pos(v)||k!=='core'&&!Number.isSafeInteger(v)){
       issues.push({code:'RESOURCE_INPUT',severity:'error',fields:[k],message:t('Use a positive core size and positive whole counts for faces and bytes.','核心尺寸须为正数，面数和字节数须为正整数。')});
     }else p[k]=v;
   }
   return {p,issues};
 }
 function plan(item,wall,resources,policy,lang,withRows){
   const t=tr(lang),cal=item.calibration;
   const v=cal?{wallScale:cal.scale,fraction:cal.fraction,target:cal.target}:item.unverifiedWall?{fraction:wall.values.fraction}:wall.values;
   const args={model:item.model,solve:item.solve,fraction:v.fraction??.5};
   for(const k of modes[item.solve]||[])args[k]=k==='h1'&&item.link?(wall.ok?v.h1:undefined):item[k];
   const result=M.prism(args,lang,withRows);
   const {values:x,issues,steps}=result;
   const p={name:String(item.name||'').slice(0,54),...result,...(result.ok&&result.rows.length||result.ok&&!withRows&&x.hn?x:{}),linked:!!item.link};
   const warn=(code,k,message)=>issues.push({code,fields:[k],severity:'warning',message});
   if(!x.hn||!result.ok)return p;
   if(cal){
     p.calibration=cal;
     if(cal.needsReview)warn('LOCAL_RECHECK','h1',t('Check the wall law and layer continuity before using this local trial.','当前为局部试算，须先核实壁面处理和实际铺层连续性。'));
     if(cal.role==='point')warn('POINT_ONLY','h1',t('Single-face inversion only. Do not apply it to an entire region.','单点反算仅作对照，禁止直接套到整个面组。'));
   }else if(item.unverifiedWall)warn('UNLINKED','h1',t('Geometry restored without its original wall field. Reopen the source to recalculate Y⁺.','仅恢复了几何参数。请重开原档核对近壁证据并复算 Y⁺。'));
   function value(key,y,formula,sub,description,unit='1'){
     if(!pos(y)){warn('NUMERIC',key,t('A derived metric is outside the numerical range.','派生指标超出数值范围。'));return}
     steps.push({key,value:y,formula,substitution:sub,description,unit,ref:key==='yPlus'?'turb':'design'});
     p[key]=y;
   }
   if(wall.ok&&v.wallScale&&!cal?.stale){
     value('yPlus',x.h1*v.fraction*v.wallScale,'Y⁺ = h₁ f uτ/ν',[x.h1,v.fraction,v.wallScale].map(shown).join(' × '),
       cal?t('Frozen saved scale on face '+cal.face+'. Verify after regenerating the mesh.','沿用存档面 '+cal.face+' 的近壁尺度，重新划分后须复验。'):
       t('Predicted with local wall scaling. f is the centre fraction.','采用局部近壁尺度估算，f 为中心距占比。'));
     if(cal&&pos(cal.patchScale))value('limitY',x.h1*v.fraction*cal.patchScale,'Y⁺ = h₁ f / ℓν',
       [x.h1,v.fraction,cal.patchScale].map(shown).join(' × '),
       t('Estimate on the limiting face '+cal.patchFace+' in the original patch.','按原连通片限制面 '+cal.patchFace+' 的尺度预计。'));
     if(cal){
       const low=x.h1*v.fraction*cal.minScale,high=x.h1*v.fraction*cal.maxScale;
       p.bandLow=low;p.bandHigh=high;
       if(low<cal.low*(1-1e-10)||high>cal.high*(1+1e-10))warn('BOUND','h1',t(
         'Part of the estimated range '+shown(low)+'–'+shown(high)+' is outside your trial band. Use this as a control only.',
         '预计该片 Y⁺ 范围 '+shown(low)+'–'+shown(high)+'，仍有面超出试算区间。此档仅供对照。'));
     }else if(v.target&&Math.abs(p.yPlus/v.target-1)>policy.deviation)warn('HEIGHT','h1',t('Predicted Y⁺ deviates from the target. Review the full first height and wall model.','预计 Y⁺ 偏离目标，请复核首层完整厚度和近壁模型。'));
   }
   if(wall.ok&&v.delta){
     value('coverage',x.H/v.delta,'H / δ₉₉',shown(x.H)+' / '+shown(v.delta),t('Coverage relative to the estimated plate thickness.','相对理论边界层厚度的覆盖比例。'));
     if(p.coverage<policy.coverage)warn('COVERAGE','H',t('Coverage falls below your guide. Review H or the layer count.','覆盖比例低于提示线，请复核总厚度或层数。'));
   }
   if(x.r>policy.growth&&x.N>1)warn('GROWTH','r',t('The adjacent-layer growth exceeds the guide. Check a larger layer count.','相邻层增长率偏大，可对比增加层数后的结果。'));
   if(resources.core){
     value('transition',resources.core/x.hn,'Δcore / hₙ',shown(resources.core)+' / '+shown(x.hn),t('Core normal spacing divided by the last layer height.','核心网格法向尺寸除以末层厚度。'));
     if(Math.max(p.transition,1/p.transition)>policy.transition)warn('JUMP','core',t('Large size jump in either direction. Check local core spacing.','末层与核心区的尺寸跳变偏大，请核查局部法向尺寸。'));
   }
   if(resources.faces){
     const cells=resources.faces*x.N;
     if(Number.isSafeInteger(cells)){
       value('cells',cells,'Nprism ≈ Nwall × N',resources.faces+' × '+x.N,t('Nominal prism count without clipping.','未计入削减的名义棱柱单元数。'),t('cells','个'));
       if(resources.bytes)value('memoryMiB',cells*resources.bytes/1048576,'Nprism × B / 2²⁰',cells+' × '+resources.bytes+' / 1048576',
         t('Prism memory only, using the supplied per-cell cost.','仅按输入的单元开销估算棱柱部分。'),'MiB');
     }else warn('COUNT_OVERFLOW','faces',t('Cell count exceeds the exact integer range.','单元数超出可精确表达的整数范围。'));
   }
   return p;
 }
 function curves(p,wall){
   const growth=[],height=[];
   const geometric=p?.ok&&pos(p.r)&&pos(p.h1)&&pos(p.N);
   const base=geometric?p.h1:wall?.ok?(wall.values.h1||wall.values.actual):null;
   const scale=geometric&&pos(p.yPlus)?p.yPlus/p.h1:wall?.ok?wall.values.wallScale*wall.values.fraction:null;
   const spread=geometric?Math.min(.22,5/p.N):0;
   for(let i=-40;i<=40;i++){
     if(geometric){
       const x=i===0?p.r:p.r*Math.exp(i*spread/40),y=M.growth(p.h1,p.N,x);
       if(pos(y)&&x>(growth.at(-1)?.x||0))growth.push({x,y});
     }
     if(pos(base)&&pos(scale)){
       const h=i===0?base:base*Math.exp(i*.05),a=h*scale;
       if(pos(a)&&h>(height.at(-1)?.x||0))height.push({x:h,y:a});
     }
   }
   return {growth,height};
 }
 // The zone pass is a design calculation on the same material state. It
 // makes no inference about physical development length from part bounds.
 function zones(state,flow,baseWall,policy,resources,lang,commonIssues){
   const t=tr(lang),cfg=state.zoneSetup||{},rows=[];
   const geometric=state.plans[state.active]?.model==='geometric';
   for(const [i,z]of (state.zones||[]).entries()){
     const group=Number.isInteger(z.group)?state.archive?.groups?.[z.group]:null;
     const countBound=!!group&&z.faces===group.count&&state.origins?.['zone'+i+'.faces']!=='user';
     const x=z.x??(cfg.sharedX?baseWall.values.x:null);
     const target=z.target??state.wall.target;
     const flowVals=flow.values;
     const local=z.V==null?flow:{...flow,values:{rho:flowVals.rho,mu:flowVals.mu,nu:flowVals.nu,V:z.V,
        q:flowVals.rho*z.V*z.V/2,Ma:flowVals.a?z.V/flowVals.a:null}};
     const w=M.wall(local,{regime:state.wall.regime,fraction:state.wall.fraction,target,x,
        tau:z.tau,friction:z.tau!=null?'shear':'estimate',actual:z.h1,policy},lang);
     const enabled=z.enabled!==false;
     const invalid=['x','V','tau','target','core','H','h1','rMax','faces'].filter(k=>z[k]!=null&&!pos(z[k]));
     if(z.faces!=null&&!Number.isSafeInteger(z.faces))invalid.push('faces');
     if((z.rMax??cfg.rMax)<1||!pos(z.rMax??cfg.rMax))invalid.push('rMax');
     if(z.H==null&&!pos(cfg.coverage))invalid.push('coverage');
     const values=w.ok&&flow.ok?w.values:{};
     const H=z.H??(values.delta&&cfg.coverage?values.delta*cfg.coverage:null);
     const h1=z.h1??values.h1,core=z.core??resources.core;
     const sharedError=commonIssues.some(i=>i.severity==='error')||!baseWall.ok;
     const conflict=invalid.length>0||!w.ok||!flow.ok||sharedError;
     const consent=geometric&&enabled&&!conflict;
     const p=consent?plan({name:z.name,model:'geometric',solve:'limit',H,h1,rMax:z.rMax??cfg.rMax},
       w,{core,faces:z.faces,bytes:resources.bytes},policy,lang,false):null;
     const reasons=[];
     if(group&&!countBound)reasons.push(group.wall?t('The solved distribution covers the original '+group.count+' faces. The entered count affects the estimate only.',
       '实算分布仍基于原 '+group.count+' 个面，手动面数仅影响设计估算。'):t('The original group has '+group.count+' faces without a verified solved Wall Y⁺ distribution.',
       '原面组共 '+group.count+' 个面，缺少已核实的实算 Wall Y⁺。'));
     if(!enabled)reasons.push(t('Excluded from planning','不参与铺层估算'));
     else if(!geometric)reasons.push(t('Geometric law unconfirmed or disabled','当前增长模式未确认或不适用'));
     else if(conflict)reasons.push(sharedError?t('Resolve invalid shared settings first.','请先更正共用设置。'):invalid.length?t('Check ','检查 ')+invalid.join(', '):t('Resolve operating conditions','请先核对工况'));
     else{
       if(!pos(x))reasons.push(t('Supply local x for plate estimates','平板估算还缺局部 x'));
       if(!pos(target)&&!pos(z.h1))reasons.push(t('Set a target Y⁺ or full first height','需要目标 Y⁺ 或完整首层'));
       if(p.issues.length)reasons.push(...p.issues.map(a=>a.message));
       if(w.issues.some(q=>q.code==='COMPRESSIBLE'||q.code==='TRANSONIC'))
         reasons.push(t('Check local compressibility and pressure gradients.','请核查当地可压缩性与压力梯度。'));
       if(!w.complete&&p.N)reasons.push(t('Some wall properties remain unverified','近壁物性尚未全部核实'));
       if(!z.faces)reasons.push(t('No face count','缺少面数'));
     }
     rows.push({i,name:z.name,enabled,bound:!!group,group:group?z.group:null,sourceFaces:group?.count,measured:group?.wall||null,faces:z.faces,
       faceSource:countBound?'selected':z.faces==null?'missing':state.origins?.['zone'+i+'.faces']==='imported'?'imported':'user',
       x,localSpeed:z.V??flowVals.V,target,rMax:z.rMax??cfg.rMax,core,
       model:!geometric?'inactive':z.tau!=null?'shear':state.wall.regime,source:group?'native':'user',
       assumptions:{x:z.x!=null?'zone':cfg.sharedX?'shared':'missing',velocity:z.V!=null?'zone':'freestream',
         H:z.H!=null?'zone':'coverage',h1:z.h1!=null?'zone':'target',faces:countBound?'selected':z.faces==null?'missing':'worksheet'},
       ...(consent?{ReX:values.ReX,cf:values.cf,delta:values.delta,y:values.y,designHeight:values.h1,tau:values.tau,uTau:values.uTau,
          h1:p?.h1||h1,H:p?.H||H,N:p?.N,r:p?.r,hn:p?.hn,coverage:p?.coverage,transition:p?.transition,
          cells:p?.cells,memoryMiB:p?.memoryMiB,yPlus:p?.yPlus,steps:[...w.steps,...p.steps]}:{}),
       valid:!!(p?.ok&&p.complete),notes:reasons});
   }
   const live=rows.filter(x=>x.enabled);
   const known=live.filter(z=>Number.isSafeInteger(z.cells));
   const summed=known.reduce((s,z)=>s+z.cells,0);
   // Only sum the entire selected stack if every contributing face block is
   // disjoint, remains unmodified, and has a complete eligible layer estimate.
   const complete=live.length>0&&live.length===known.length&&live.every(z=>z.bound&&z.valid&&z.faceSource==='selected')&&
      new Set(live.map(r=>r.group)).size===live.length&&Number.isSafeInteger(summed);
   return {rows,enabled:live.length,estimated:known.length,cells:complete?summed:null,geometric};
 }
 function evaluate(state,lang='zh',withRows=true){
   const t=tr(lang),policy={...defaultPolicy},bad=[];
   for(const k of Object.keys(policy)){
     if(!Object.hasOwn(state.policy||{},k))continue;
     const v=M.scalar(state.policy[k]);
     if(!pos(v)||(['transition','growth'].includes(k)&&v<1))bad.push(k);else policy[k]=v;
   }
   if(policy.sonicHigh<=policy.sonicLow)bad.push('sonicHigh','sonicLow');
   const {p,issues}=resources(state,lang);
   if(bad.length)issues.push({severity:'error',code:'POLICY',fields:bad,message:t('Check advisory limits. Use positive values and increasing bounds. Growth and interface jump must be at least 1.',
     '请核对提示线。阈值应为正数，区间上界应大于下界，增长率与过渡倍数不得小于 1。')});
   const flow=M.flow(state.flow,lang);
   const wall=M.wall(flow,{...state.wall,policy},lang);
   const plans=state.plans.map(x=>plan(x,wall,p,policy,lang,withRows));
   const active=Number.isInteger(state.active)&&plans[state.active]?state.active:0;
   const current=plans[active],invalid=issues.some(q=>q.severity==='error')||!flow.ok||!wall.ok;
   const onlyReference=current.calibration?.directionConflict||current.calibration?.role==='point'||
     (['patch','trial'].includes(current.calibration?.role)&&current.issues.some(z=>z.code==='BOUND'));
   const ready=!invalid&&!onlyReference&&!state.plans[active].unverifiedWall&&current.ok&&current.complete&&current.N>=2&&pos(current.r)&&
     !current.calibration?.stale&&current.calibration?.role!=='point';
   const regions=zones(state,flow,wall,policy,p,lang,issues);
   return {schema:'CFDLens.MeshDesign/1',version:'0.4.0',language:lang,inputs:state,flow,wall,resources:p,policy,issues,plans,regions,
     active,ready,solverStarted:false,simulationModified:false,applicability:limits(lang),references:refs,
     ...curves(current,current.calibration||state.plans[active].unverifiedWall?null:wall)};
 }
 function copyText(d,zone=null){
   const local=zone!==null;
   const a=local?d.regions.rows[zone]:d.plans[d.active],f=d.wall.values.fraction;
   if(local?(!a?.valid||!a.r||a.N<2||!d.flow.ok||!d.wall.ok||d.issues.some(x=>x.severity==='error')):!d.ready)return '';
   const lines=['STAR-CCM+ · Prism Layer Mesher · '+a.name,'Stretching Function = Geometric Progression',
     'Distribution Mode = Wall Thickness','Number of Prism Layers = '+a.N,
     'Thickness of Near Wall Prism Layer = '+shown(a.h1*1000)+' mm',
     'Prism Layer Total Thickness (Absolute) = '+shown(a.H*1000)+' mm',
     'Check only · implied adjacent ratio = '+shown(a.r)+' · y/h1 = '+shown(f)];
   if(!local&&a.calibration){
     const z=a.calibration;
     lines.push('Local trial only · '+z.name+' · face '+z.face+' · target Y+ '+shown(z.target));
     if(z.independent)lines.push(tr(d.language)('Independent geometric trial. Original law: ','独立几何级数试算，原始分布为 ')+z.originalMode+tr(d.language)('. Do not copy into a hyperbolic-tangent control.','，不可将此 r 直接填入双曲正切控制。'));
     if(['archive','baseline'].includes(z.role))lines.push(tr(d.language)('Comparison only. This stack may not reach the local target.','仅作对照，此层组未必满足局部目标。'));
     if(a.limitY)lines.push('Patch limiting face '+z.patchFace+' · predicted Y+ '+shown(a.limitY));
     lines.push(tr(d.language)('Inspect local coverage and wall treatment before applying. Keep global controls unchanged.',
        '仅供局部对照。先检查铺层覆盖和壁面处理，不改全局控制。'));
   }
   if(pos(a.yPlus))lines.push('Estimated Y+ = '+shown(a.yPlus));
   if(!a.calibration&&(!pos(a.yPlus)||!pos(a.coverage)||!pos(local?a.target:d.wall.values.target)))lines.push(tr(d.language)(
     'Geometry only. The Y+ target or boundary-layer coverage has not been checked.',
     '仅作几何参数换算，Y⁺ 目标或边界层覆盖率尚未核实。'));
   if(d.inputs.archive?.dirty)lines.push(tr(d.language)('The saved mesh operation needs updating. Generated dimensions are unverified.','存档网格操作待更新，实网格尺寸未核实。'));
   if(!d.flow.values.L&&d.inputs.archive?.notes.includes('moment_reference'))lines.push(tr(d.language)(
      'The moment reference length has not been adopted for Re.','力矩参考长度尚未用于计算 Re。'));
   if(local){
     lines.push(tr(d.language)('Local design. Confirm the surface and transitions to adjacent groups.','分区估算，请核实选面和邻区过渡。'));
     if(a.notes.length)lines.push(a.notes.join(' '));
   }else if(a.issues.length)lines.push(a.issues.map(x=>x.message).join(' '));
   lines.push(tr(d.language)('Confirm local overrides and the generated mesh. This text does not edit a case.',
     '使用壁面厚度模式时，增长率仅用来核对。请复核局部控制和实网格。'));
   return lines.join('\n');
 }
 const api=Object.freeze({empty,example,fromCase,evaluate,copyText,modes,defaultPolicy,refs,limits,curves});
 if(node)module.exports=api;else root.CFDMeshDesign=api;
})(globalThis);
