/* CFDLens | offline pre-processing. SI throughout; no DOM or network access.
 * Calculated, entered, and archived values are never merged into a saved case.
 * Relations, assumptions, and numerical methods are described in MESH.md. */
'use strict';
(function(root){
 const finite=Number.isFinite,limit=100000,EPS=Number.EPSILON;
 const has=x=>x!=null&&!(typeof x==='string'&&!x.trim());
 const positive=x=>finite(x)&&x>0;
 const fmt=x=>finite(x)?String(Number(x.toPrecision(10))):'—';
 const tr=lang=>lang==='en'?(en,zh)=>en:(en,zh)=>zh;
 const factors=Object.freeze({m:1,cm:.01,mm:.001,'μm':1e-6,'µm':1e-6,um:1e-6,Pa:1,kPa:1e3,MPa:1e6,K:1,'℃':1,'°C':1});
 const setOf=u=>['m','cm','mm','μm','µm','um'].includes(u)?'length':['Pa','kPa','MPa'].includes(u)?'pressure':['K','℃','°C'].includes(u)?'temperature':null;
 function scalar(x){
   if(finite(x))return x;
   if(typeof x!=='string'||x.length>90||!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(x.trim()))return NaN;
   const v=Number(x);
   return finite(v)&&!(v===0&&/[1-9]/.test(x.split(/[eE]/)[0]))?v:NaN;
 }
 function convert(x,from,to){
   const n=scalar(x),kind=setOf(from);
   if(!kind||kind!==setOf(to)||!finite(n))throw new RangeError('unit');
   const si=kind==='temperature'&&from!=='K'?n+273.15:n*factors[from];
   const v=kind==='temperature'&&to!=='K'?si-273.15:si/factors[to];
   if(!finite(v)||kind==='temperature'&&si<=0||kind!=='temperature'&&v===0&&n!==0)throw new RangeError('range');
   return v;
 }
 const units=Object.freeze({L:'m',x:'m',T:'K',Tt:'K',P:'Pa',Pg:'Pa',Pref:'Pa',rho:'kg/m³',mu:'Pa·s',nu:'m²/s',R:'J/(kg·K)',
   a:'m/s',V:'m/s',q:'Pa',S:'K',T0:'K',mu0:'Pa·s',tau:'Pa',uTau:'m/s',y:'m',h1:'m',delta:'m',H:'m',hn:'m',actual:'m',core:'m'});
 const symbols=Object.freeze({gamma:'γ',rho:'ρ',mu:'μ',nu:'ν',tau:'τw',target:'Y⁺',yPlus:'Y⁺',uTau:'uτ',delta:'δ₉₉',cf:'Cf',fraction:'y/h₁',
    ReX:'Reₓ',Tt:'Tₜ',T0:'Tμ,ref',mu0:'μref',rMax:'rmax',Pref:'Pref',Pg:'Pg',h1:'h₁',hn:'hₙ',actual:'h₁',Nreal:'N*',actualY:'Y⁺'});
 const name=k=>symbols[k]||k;
 function sheet(lang){
   const t=tr(lang),values={},issues=[],steps=[],inputs={};
   function note(code,severity,fields,message,details={}){
     if(!issues.some(x=>x.code===code&&x.fields.join()===fields.join()))issues.push({code,severity,fields,message,...details});
   }
   const fail=(code,fields,message,details)=>note(code,'error',fields,message,details);
   const need=(code,fields,message)=>note(code,'missing',fields,message);
   function read(input,key,def,rule=positive){
     const used=!has(input[key]),value=used?def:scalar(input[key]);
     if(value==null)return;
     if(!rule(value)){
       fail('RANGE',[key],name(key)+t(' requires a finite positive value in the indicated unit.',' 需要按标注单位输入有限正数。'));
       return;
     }
     inputs[key]=value;values[key]=value;
     return value;
   }
   function record(key,value,formula,substitution,description,ref='gas',unit=units[key]||'1'){
     if(!finite(value)){
       fail('NUMERIC',[key],name(key)+t(' exceeds the numeric range. Check the units and exponents.',' 计算超出数值范围，请检查单位和指数。'));
       return;
     }
     steps.push({key,formula,substitution,value,unit,description,ref});
     return values[key]=value;
   }
   const ok=()=>!issues.some(x=>x.severity==='error');
   // Never display a partial branch of an inconsistent system as a computed
   // result. The conflicting equation and its expected value stay on the issue.
   const result=(extra={})=>({ok:ok(),complete:ok()&&!issues.some(x=>x.severity==='missing'),inputs,
     values:ok()?values:{...inputs},steps:ok()?steps:[],issues,...extra});
   return {t,values,issues,steps,inputs,note,fail,need,read,record,ok,result};
 }
 const close=(a,b,rel=1e-5)=>Math.abs(a-b)<=rel*Math.max(Math.abs(a),Math.abs(b),Number.MIN_VALUE);
 const air=Object.freeze({mu0:1.716e-5,T0:273.15,S:110.4});
 const sutherland=(T,v=air)=>v.mu0*(T/v.T0)**1.5*(v.T0+v.S)/(T+v.S);
 // All powers in a coupled ideal gas state reduce to linear relations in
 // ln(SI value). Only solve individually identified unknowns, never the free ones.
 function coupled(v,gas){
   const eqs=[
     ['Re = ρVL/μ',{Re:1,rho:-1,V:-1,L:-1,mu:1},1],
     ['ν = μ/ρ',{nu:1,mu:-1,rho:1},1],
     ['q = ρV²/2',{q:1,rho:-1,V:-2},.5]
   ];
   if(gas)eqs.push(['a² = γRT',{a:2,T:-1},v.gamma*v.R],['V = Ma·a',{V:1,Ma:-1,a:-1},1],['P = ρRT',{P:1,rho:-1,T:-1},v.R]);
   const keys=[...new Set(eqs.flatMap(x=>Object.keys(x[1])))].filter(k=>v[k]==null);
   if(!keys.length)return null;
   const rows=eqs.map(([formula,terms,rhs])=>{
     const given=Object.keys(terms).filter(k=>v[k]!=null);
     const b=Math.log(rhs)-given.reduce((s,k)=>s+terms[k]*Math.log(v[k]),0);
     return {a:[...keys.map(k=>terms[k]||0),b],source:new Set([formula]),given:new Set(given)};
   });
   let i=0;
   for(let j=0;j<keys.length&&i<rows.length;j++){
     const p=rows.findIndex((r,m)=>m>=i&&Math.abs(r.a[j])>1e-10);
     if(p<0)continue;
     [rows[i],rows[p]]=[rows[p],rows[i]];
     const pivot=rows[i],x=pivot.a[j];pivot.a=pivot.a.map(z=>z/x);
     for(const r of rows)if(r!==pivot&&Math.abs(r.a[j])>1e-10){
       const m=r.a[j];r.a=r.a.map((z,k)=>z-m*pivot.a[k]);
       for(const k of pivot.source)r.source.add(k);
       for(const k of pivot.given)r.given.add(k);
     }
     i++;
   }
   for(const row of rows){
     const active=keys.map((k,j)=>j).filter(j=>Math.abs(row.a[j])>1e-10);
     if(active.length===1){
       const index=active[0],x=row.a.at(-1)/row.a[index];
       return {key:keys[index],value:Math.exp(x),formula:[...row.source].join(' · '),
         sub:[...row.given].map(k=>name(k)+'='+fmt(v[k])).join(', ')+', ln('+name(keys[index])+')='+fmt(x)};
     }
   }
   return null;
 }
 function flow(input={},lang='zh'){
   const s=sheet(lang),{t,read,need,fail,record,values:v}=s;
   const gas=input.medium!=='fixed',model=input.viscosity||'constant';
   const tolerance=has(input.tolerance)?scalar(input.tolerance):1e-5;
   if(!positive(tolerance)||tolerance>.02)fail('TOLERANCE',['tolerance'],t('Use a relative consistency tolerance in (0, 0.02].','一致性相对容差须大于 0 且不超过 0.02。'));
   if(!['constant','sutherland'].includes(model))fail('VISCOSITY',['viscosity'],t('Unknown viscosity model.','黏度模型无法识别。'));
   for(const k of ['Ma','Re','L','T','P','rho','V','mu','nu','Tt'])read(input,k);
   read(input,'Pref',undefined,x=>finite(x)&&x>=0);
   if(gas){
     read(input,'R',287.05);read(input,'gamma',1.4);
     if(v.gamma<=1)fail('GAMMA',['gamma'],t('The specific heat ratio must exceed one.','比热比 γ 须大于 1。'));
   }
   if(model==='sutherland')for(const k of Object.keys(air))read(input,k,air[k]);
   if(has(input.Pg)){
     read(input,'Pg',undefined,finite);
     if(v.Pref==null)need('GAUGE',['Pref'],t('Gauge pressure requires an explicit absolute reference pressure.','表压需要同时给出绝对参考压，不能默认大气压。'));
   }
   const output=()=>s.result({model,gas,tolerance,missing:(gas?['Ma','Re','L','T','P','rho','V','mu','nu','a','q']:['Re','L','rho','V','mu','nu','q']).filter(k=>!positive(v[k]))});
   if(!s.ok())return output();
   const desc={
     a:t('Sound speed from static temperature.','用静温计算当地声速。'),Ma:t('Speed divided by the local sound speed.','来流速度与当地声速之比。'),
     T:t('Static thermodynamic temperature.','静态热力学温度，须使用开尔文。'),Tt:t('Calorically perfect gas with adiabatic deceleration to rest.','定比热理想气体绝热减速到静止时的总温。'),
     P:t('Absolute static pressure for the gas law.','状态方程使用绝对静压。'),V:t('Free-stream speed in this reference frame.','当前参考系的来流速率。'),
     Re:t('Reynolds number based on the specified length L.','基于指定特征长度 L 的雷诺数。'),L:t('Reference length used for Re, not the mesh base size.','定义 Re 的参考长度，需与网格基础尺寸区分。'),
     mu:t('Dynamic viscosity under the selected model.','所选物性模型下的动力黏度。'),rho:t('Free-stream density at the static state.','来流静态条件下的密度。'),
     nu:t('Kinematic viscosity, μ divided by ρ.','运动黏度等于动力黏度除以密度。'),q:t('Dynamic pressure for force scaling, distinct from total pressure.','力系数的动压基准，与总压分开使用。')
   };
   const n=k=>fmt(v[k]);
   const conflicts=new Set();
   const assign=(k,y,formula,sub,deps,ref='gas',explain=desc[k])=>{
     if(!positive(y)){
       fail('IMPOSSIBLE',[k,...deps],formula+t(' gives no finite positive solution. Check the state, units and references.',' 无有限正解，请检查工况、单位与参考量。'));
       return false;
     }
     if(v[k]!=null){
       if(!close(v[k],y,tolerance)&&!conflicts.has(formula)){
         conflicts.add(formula);
         fail('CONFLICT',[k,...deps],name(k)+' = '+n(k)+t(' conflicts with ',' 与 ')+formula+t(' giving ',' 推得的 ')+fmt(y)+' '+(units[k]||'')+t('. Check the inputs.',' 不一致，请核对输入。'),
           {formula,supplied:v[k],predicted:y,relative:Math.abs(y-v[k])/Math.max(v[k],y)});
       }
       return false;
     }
     record(k,y,formula,sub,explain,ref);
     return true;
   };
   // Each reversible product is expressed once. The inverse solves for just
   // one missing operand and preserves the original formula in the audit trail.
   function product(k,coeff,terms,formula,ref){
     const list=Object.keys(terms),unknown=list.filter(x=>v[x]==null);
     if((v[k]==null?1:0)+unknown.length>1)return;
     const i=unknown[0],known=list.filter(x=>x!==i);
     const product=known.reduce((p,x)=>p*Math.pow(v[x],terms[x]),coeff);
     const sub=(coeff===1?[]:[fmt(coeff)]).concat(known.map(x=>n(x)+(terms[x]===1?'':'^('+terms[x]+')'))).join(' × ')||'1';
     if(i){
       const p=terms[i];
       assign(i,Math.pow(v[k]/product,1/p),formula,name(i)+' = ('+n(k)+' / ('+sub+'))^('+fmt(1/p)+')',[k,...known],ref);
     }else assign(k,product,formula,name(k)+' = '+sub,list,ref);
   }
   const S=T=>sutherland(T,v);
   function invert(composed,target,fn,deps,sub){
     // All supported air-viscosity products are increasing on T>0.
     let lo=1e-5,hi=1e7;
     if(!(fn(lo)<=target&&target<=fn(hi))){fail('INVERSION',deps,t('No positive temperature in the numerical search range.','温度反算超出数值搜索范围。'));return}
     for(let i=0;i<112;i++){const m=lo+(hi-lo)/2;if(fn(m)<target)lo=m;else hi=m}
     assign('T',(lo+hi)/2,composed,sub,deps,'suth',t('Positive solution by bisection with air viscosity. Check the property model range.','采用空气黏度关系二分求温度正根，须另查物性适用范围。'));
   }
   for(let iteration=0;iteration<24&&s.ok();iteration++){
     const before=s.steps.length;
     if(v.Pg!=null&&v.Pref!=null)assign('P',v.Pref+v.Pg,'P = Pg + Pref',n('Pg')+' + '+n('Pref'),['Pg','Pref']);
     if(gas){
       const b=(v.gamma-1)/2,cp=v.gamma*v.R/(v.gamma-1);
       if(s.inputs.Tt!=null&&v.T&&v.Tt<=v.T)fail('TOTAL_T',['Tt','T'],t('Positive flow speed requires total temperature above static temperature.','有来流速度时，总温必须高于静温。'));
       if(!v.T&&v.Tt&&v.Ma)assign('T',v.Tt/(1+b*v.Ma*v.Ma),'T = Tₜ / [1 + (γ−1)Ma²/2]',n('Tt')+' / (1 + '+fmt(b)+' × '+n('Ma')+'²)',['Ma','Tt']);
       if(!v.T&&v.Tt&&v.V)assign('T',v.Tt-v.V*v.V/(2*cp),'T = Tₜ − V²/(2Cp)',n('Tt')+' − '+n('V')+'² / '+fmt(2*cp),['V','Tt']);
       if(v.T&&v.Tt&&!v.Ma&&v.Tt>v.T)assign('Ma',Math.sqrt((v.Tt/v.T-1)/b),'Ma = √[(Tₜ/T − 1)·2/(γ−1)]','√(('+n('Tt')+'/'+n('T')+' − 1)/'+fmt(b)+')',['Tt','T']);
       product('a',Math.sqrt(v.gamma*v.R),{T:.5},'a = √(γRT)');
       product('V',1,{Ma:1,a:1},'V = Ma × a');
       if(v.T&&v.Ma)assign('Tt',v.T*(1+b*v.Ma*v.Ma),'Tₜ = T [1 + (γ−1)Ma²/2]',n('T')+' × (1 + '+fmt(b)+' × '+n('Ma')+'²)',['Ma','T']);
       product('P',v.R,{rho:1,T:1},'P = ρRT');
     }
     if(model==='sutherland'){
       if(v.T)assign('mu',S(v.T),'μ = μref (T/Tref)^1.5 (Tref + S)/(T + S)',
         n('mu0')+' × ('+n('T')+'/'+n('T0')+')^1.5 × ('+n('T0')+' + '+n('S')+') / ('+n('T')+' + '+n('S')+')',['T','mu0','T0','S'],'suth');
       else if(v.mu)invert('μ(T) = μ',v.mu,S,['mu'],'μ(T) = '+n('mu'));
       else if(gas&&v.Ma&&v.rho&&v.Re&&v.L){
         // With a prescribed density and Mach number V is proportional
         // to sqrt(T). The Sutherland denominator leaves a finite lower
         // bound on Re even as temperature tends to infinity.
         const C=v.rho*v.Ma*Math.sqrt(v.gamma*v.R)*v.L*v.T0**1.5/(v.mu0*(v.T0+v.S));
         if(!positive(C)||v.Re<=C||close(v.Re,C,16*EPS))fail('SUTHERLAND_BOUND',['Re','Ma','rho','L'],
           t('No finite positive temperature. The given Re must exceed the Sutherland lower bound ',
             '按当前密度、马赫数与黏度模型，有限正温度要求 Re 大于下界 ')+fmt(C)+t('. Check the length and units.','，请核对特征长度和单位。'),
           {supplied:v.Re,lowerBound:C});
         else assign('T',v.S*C/(v.Re-C),'Re = C(1 + S/T), C = ρ Ma √(γR) L Tref^1.5 / [μref (Tref + S)]',
           'T = '+n('S')+' × '+fmt(C)+' / ('+n('Re')+' − '+fmt(C)+')',['Re','rho','L','Ma'],'suth',
           t('Solve the coupled Mach, Reynolds and Sutherland relations. Check the air model at the resulting temperature.',
             '联立马赫数、雷诺数和 Sutherland 关系，需核实该温度下的空气物性适用性。'));
       }else if(gas&&v.P&&(v.nu||v.Re&&v.L&&(v.V||v.Ma))){
         const root=!v.nu&&!v.V,a=root?v.Ma*Math.sqrt(v.gamma*v.R):v.V;
         const b=v.P*(v.nu||a*v.L/v.Re)/v.R;
         invert(root?'√T·μ(T) = P·Ma·√(γR)·L/(R·Re)':'T·μ(T) = P·ν/R',b,T=>S(T)*(root?Math.sqrt(T):T),
           ['P',...(v.nu?['nu']:['Re','L',root?'Ma':'V'])],(root?'√T':'T')+' × μ(T) = '+fmt(b));
       }
     }
     product('Re',1,{rho:1,V:1,L:1,mu:-1},'Re = ρVL/μ','re');
     product('nu',1,{mu:1,rho:-1},'ν = μ/ρ','re');
     product('Re',1,{V:1,L:1,nu:-1},'Re = VL/ν','re');
     product('q',.5,{rho:1,V:2},'q = ρV²/2');
     if(s.steps.length===before){
       const x=coupled(v,gas);
       if(!x||!assign(x.key,x.value,x.formula,x.sub,[]))break;
     }
   }
   const missing=output().missing;
   if(missing.length&&s.ok())need('UNDERDETERMINED',missing,t('Insufficient independent inputs for ','独立已知量不足，尚不能确定 ')+missing.map(name).join('、')+
     t('. Supply an independent reference or property.','。请补充独立的工况或物性参数。'));
   return output();
 }
 function wall(state,input={},lang='zh'){
   const s=sheet(lang),{values:v,t,note,read,need,fail,record}=s;
   const a=state.values||state,regime=input.regime||'turbulent',laminar=regime==='laminar';
   const method=input.friction||(has(input.tau)?'shear':has(input.cf)?'manual':'estimate');
   const ref=laminar?'lam':'turb',tol=state.tolerance||1e-5;
   const out=()=>s.result({regime,method});
   if(state.ok===false){fail('FLOW_BLOCKED',[],t('Resolve the operating-condition conflicts first.','请先处理工况输入矛盾。'));return out()}
   if(!['turbulent','laminar'].includes(regime)||!['estimate','manual','shear'].includes(method))
     fail('MODEL',['regime','friction'],t('Unknown wall correlation or shear model.','未识别的边界层或摩擦模型。'));
   read(input,'fraction',.5);read(input,'target');read(input,'actual');read(input,'H');read(input,'x');read(input,'ReX');
   if(v.fraction>=1)fail('CENTRE',['fraction'],t('The centre must lie inside the cell, 0 < y/h₁ < 1.','中心必须在单元内，0 < y/h₁ < 1。'));
   if(method==='manual'||has(input.cf))read(input,'cf');
   if(method==='shear'||has(input.tau))read(input,'tau');
   if(!s.ok())return out();
   const n=fmt;
   const eta=t('Distance from the start of boundary-layer development.','从边界层开始发展的位置量起。');
   if(input.useL===true&&a.L!=null){
     if(v.x!=null&&!close(v.x,a.L,tol))fail('X_CONFLICT',['x','L'],t('x differs from L. Remove the length link or revise x.','x 与 L 不同，请解除长度联动或修改 x。'));
     else if(v.x==null)record('x',a.L,'x = L',n(a.L),eta,'re');
   }
   const nu=a.nu||(a.mu&&a.rho?a.mu/a.rho:null);
   const vOverNu=a.V&&nu?a.V/nu:a.Re&&a.L?a.Re/a.L:null;
   if(vOverNu&&v.x==null&&v.ReX!=null)record('x',v.ReX/vOverNu,'x = Reₓ / (V/ν)',n(v.ReX)+' / '+n(vOverNu),eta,'re');
   if(v.x&&vOverNu){
     const z=v.x*vOverNu;
     if(v.ReX!=null&&!close(v.ReX,z,tol))fail('RE_X_CONFLICT',['ReX','x'],t('Reₓ differs from the local estimate ','局部 Reₓ 与工况及 x 推得的数值不符，复算值为 ')+n(z),{predicted:z,supplied:v.ReX});
     if(v.ReX==null)record('ReX',z,a.V&&nu?'Reₓ = Vx/ν':'Reₓ = Re·x/L',
       a.V&&nu?n(a.V)+' × '+n(v.x)+' / '+n(nu):n(a.Re)+' × '+n(v.x)+' / '+n(a.L),
       t('The local Reynolds number uses x, which can differ from L.','局部雷诺数采用发展长度 x，允许与 L 不同。'),'re');
   }
   if(!s.ok())return out();
   const z=v.ReX;
   if(!v.x||!z)need('DELTA_INPUTS',['x','ReX'],t('δ₉₉ needs x and its local Reynolds number.','计算 δ₉₉ 需要 x 和对应的局部雷诺数。'));
   if(v.x&&z)record('delta',laminar?5*v.x/Math.sqrt(z):.37*v.x*z**(-.2),
     laminar?'δ₉₉ = 5x / √Reₓ':'δ₉₉ = 0.37x Reₓ⁻⁰·²',
     laminar?'5 × '+n(v.x)+' / √'+n(z):'0.37 × '+n(v.x)+' × '+n(z)+'^(-0.2)',
     t('Smooth flat plate, zero pressure gradient. Distance to about 99% of edge speed.','光滑零压力梯度平板，速度达到外缘速度约 99% 处的法向距离。'),ref);
   if(v.H&&v.delta)record('coverage',v.H/v.delta,'H / δ₉₉',n(v.H)+' / '+n(v.delta),t('Nominal coverage of the estimated layer.','棱柱层对理论边界层的名义覆盖比例。'),ref);
   if(method==='estimate'){
     if(z){
       const cf=laminar ? .664/Math.sqrt(z) : .0592*z**(-.2);
       if(v.cf!=null&&!close(cf,v.cf,tol))fail('CF_CONFLICT',['cf'],t('Switch to manual Cf or remove the conflicting value.','输入 Cf 与估算不符，请改用手动模式或清空该值。'));
       if(v.cf==null)record('cf',cf,laminar?'Cf = 0.664 / √Reₓ':'Cf = 0.0592 Reₓ⁻⁰·²',
         laminar?'0.664 / √'+n(z):'0.0592 × '+n(z)+'^(-0.2)',
         t('Local skin friction at x for the chosen regime, not a plate average.','所选流态在 x 处的局部摩擦系数，区别于整板平均值。'),ref);
     }else need('CF_RE',['ReX'],t('Supply Reₓ to estimate Cf.','估算 Cf 需要局部 Reₓ。'));
   }
   if(method==='manual'&&!v.cf)need('MANUAL_CF',['cf'],t('Enter local Cf.','请填写局部 Cf。'));
   if(method==='shear'&&!v.tau)need('MANUAL_TAU',['tau'],t('Enter the wall shear magnitude in Pa.','请以 Pa 填写壁面剪切应力的大小。'));
   const q=a.q??(a.rho&&a.V ? .5*a.rho*a.V*a.V : null);
   if(v.tau&&v.cf&&q&&!close(v.tau,q*v.cf,tol))fail('SHEAR_CONFLICT',['tau','cf'],t('Supplied shear and q·Cf disagree.','给定剪切应力与 q·Cf 矛盾。'),{predicted:q*v.cf,supplied:v.tau});
   if(!s.ok())return out();
   if(!v.cf&&v.tau&&q)record('cf',v.tau/q,'Cf = |τw| / q',n(v.tau)+' / '+n(q),t('Friction referenced to the supplied dynamic pressure.','由给定剪应力及动压换算。'),'turb');
   if(!v.tau&&v.cf&&q)record('tau',q*v.cf,'|τw| = ρV²Cf / 2',n(q)+' × '+n(v.cf),t('Wall shear magnitude based on free-stream dynamic pressure.','按来流动压计算剪应力大小。'),'turb');
   const friction=t('Friction velocity sets the viscous wall scale.','摩擦速度决定近壁黏性尺度。');
   if(v.tau&&a.rho)record('uTau',Math.sqrt(v.tau/a.rho),'uτ = √(|τw|/ρ)','√('+n(v.tau)+' / '+n(a.rho)+')',friction,'turb');
   else if(v.cf&&a.V)record('uTau',a.V*Math.sqrt(v.cf/2),'uτ = V√(Cf/2)',n(a.V)+' × √('+n(v.cf)+' / 2)',friction,'turb');
   const inverse=v.uTau&&nu?v.uTau/nu:v.cf&&v.x&&z?z/v.x*Math.sqrt(v.cf/2):v.cf&&vOverNu?vOverNu*Math.sqrt(v.cf/2):null;
   if(positive(inverse)){
     if(v.uTau&&nu)record('wallScale',inverse,'uτ / ν',n(v.uTau)+' / '+n(nu),t('Wall units per metre.','每米对应的壁面单位。'),'turb','1/m');
     else record('wallScale',inverse,'uτ/ν = (Reₓ/x)√(Cf/2)',n(z&&v.x?z/v.x:vOverNu)+' × √('+n(v.cf)+' / 2)',t('Reynolds form of the inverse viscous length.','用雷诺数得到黏性长度的倒数。'),'turb','1/m');
     const factor=v.fraction;
     if(v.target){
       record('y',v.target/inverse,'y = Y⁺ν / uτ',n(v.target)+' / '+n(inverse),
         t('Normal distance to the first cell centre.','从壁面到首层单元中心的法向距离。'),'turb');
       record('h1',v.y/factor,'h₁ = y / (y/h₁)',n(v.y)+' / '+n(factor),
         t('Full layer thickness. The default centre fraction of 0.5 gives h₁ ≈ 2y.','首层完整厚度。中心距占比为 0.5 时 h₁ ≈ 2y。'),'turb');
       if(v.cf&&v.x&&z){
         const short=v.target*v.x/(factor*z*Math.sqrt(v.cf/2));
         record('h1Check',short,'h₁ = Y⁺x / [(y/h₁) Reₓ √(Cf/2)]',n(v.target)+' × '+n(v.x)+' / ('+n(factor)+' × '+n(z)+' × √('+n(v.cf)+' / 2))',
           t('Independent length form. With x = L and y/h₁ = 0.5 this gives 2Y⁺L/(Re√(Cf/2)).','等价的长度形式。x = L 且 y/h₁ = 0.5 时，为 2Y⁺L/(Re√(Cf/2))。'),'turb','m');
         if(!close(short,v.h1,4*tol))fail('WALL_CLOSURE',['ReX','cf','tau'],t('The two first-height expressions disagree.','两种首层厚度算法未能闭合，请核实 Reₓ 和剪应力。'));
       }
     }else need('TARGET',['target'],t('Set target Y⁺ to design h₁.','设计首层完整高度需要目标 Y⁺。'));
     if(v.actual)record('actualY',v.actual*factor*inverse,'Y⁺ = h₁ (y/h₁) uτ/ν',n(v.actual)+' × '+n(factor)+' × '+n(inverse),
       t('Prediction from the specified full height. Only a solved wall field provides actual Wall Y⁺.','使用给定首层完整高度反算的预计值，求解后的 Wall Y⁺ 需从壁面场读取。'),'turb');
   }else need('WALL_SCALE',['mu','rho','V','cf','tau'],t('Supply ν and friction velocity, or Reₓ, x and Cf, to relate y to Y⁺.','换算中心距与 Y⁺ 需要 ν 和摩擦速度，或 Reₓ、x 与 Cf。'));
   if(!v.tau||!v.uTau)need('SHEAR_SCALE',['rho','V'],t('Some dimensional shear quantities are unavailable.','部分有量纲的剪应力量缺少密度、速度或壁面依据。'));
   if(a.Ma>=(input.policy?.compressible??.3))note('COMPRESSIBLE','warning',['Ma'],t('The plate model uses uncorrected free-stream properties. Check compressibility, wall temperature and the local edge state.','平板式使用未修正的来流物性，需复核可压缩性、壁温和边界层外缘状态。'));
   if(a.Ma>=(input.policy?.sonicLow??.8)&&a.Ma<=(input.policy?.sonicHigh??1.2))note('TRANSONIC','warning',['Ma'],t('Near sonic conditions, shocks can strongly change wall shear.','接近声速时，激波可显著改变局部壁面剪应力。'));
   for(const k of ['delta','y','h1','actualY','cf','wallScale','uTau','tau'])if(v[k]!=null&&!positive(v[k]))fail('NUMERIC',[k],t('Nonpositive result. Check input range.','结果非正，请检查输入量级。'));
   return out();
 }
 // Stable geometric sums. The exact r=1 branch avoids 0/0. expm1
 // and log1p keep the tiny change that is lost in (r^N - 1)/(r - 1).
 const logRatio=r=>r>.5?Math.log1p(r-1):Math.log(r);
 function factor(N,r){
   if(N===1)return 1;
   if(r===1)return N;
   return Math.expm1(N*logRatio(r))/(r-1);
 }
 function growth(h1,N,r){
   if(!positive(h1)||!positive(r)||!Number.isInteger(N)||N<1||N>limit)return NaN;
   const f=factor(N,r);
   if(finite(f))return f*h1;
   return Math.exp(Math.log(h1)+N*logRatio(r)-Math.log(r-1));
 }
 function findRatio(h1,H,N){
   if(!positive(h1)||!positive(H)||!Number.isInteger(N)||N<=1||N>limit||H<=h1)return null;
   if(close(N*h1,H,5*EPS))return 1;
   let lo=0,hi=1;
   // Monotone for r>0 and N>1. Double the bracket, not the layer count.
   while(growth(h1,N,hi)<H&&hi<Number.MAX_VALUE/2){lo=hi;hi*=2}
   if(growth(h1,N,hi)<H)return null;
   for(let i=0;i<128;i++){
     const m=lo+(hi-lo)/2;
     if(m===lo||m===hi)break;
     if(growth(h1,N,m)<H)lo=m;else hi=m;
   }
   return lo===0||Math.abs(growth(h1,N,hi)-H)<=Math.abs(growth(h1,N,lo)-H)?hi:lo;
 }
 function minimalLayers(h1,H,r){
   if(!positive(h1)||!positive(H)||!positive(r)||H<h1)return null;
   if(h1===H)return {exact:1,N:1};
   if(r<1&&(H>=h1/(1-r)||close(H,h1/(1-r),16*EPS)))return null;
   const z=(H/h1)*(r-1);
   const exact=r===1?H/h1:(finite(z)?Math.log1p(z):r>1?Math.log(H)-Math.log(h1)+Math.log(r-1):NaN)/logRatio(r);
   if(!positive(exact))return null;
   if(exact>limit+1)return {exact,N:Math.ceil(exact)};
   const reaches=n=>{const t=growth(h1,n,r);return t>=H||close(t,H,24*EPS)};
   let N=Math.max(2,Math.ceil(exact));
   // Resolve near-integer round-off by testing the target against both bounds.
   if(N>2&&reaches(N-1))N--;
   if(!reaches(N))N++;
   return {exact,N};
 }
 function prism(input={},lang='zh',withRows=true){
   const s=sheet(lang),{read,values:v,t,record,note,need,fail}=s;
   const solve=input.solve||'H',model=input.model||'geometric',rows=[];
   const out=()=>s.result({model,solve,rows});
   if(model!=='geometric'){
     need('NON_GEOMETRIC',['model'],model==='tanh'?t('This hyperbolic tangent setting does not use a fixed geometric ratio.',
       '双曲正切分布不采用固定增长率，已停用几何级数计算。'):t('The saved stretching function is unknown. Check the source or create a separate geometric plan.',
       '原档的增长模式缺失，暂停按几何级数反算。请核查原档，或另建几何级数设计。'));
     return out();
   }
   const known={H:['h1','N','r'],N:['h1','H','r'],r:['h1','H','N'],h1:['H','N','r'],limit:['h1','H','rMax'],check:['h1','H','N','r']};
   if(!Object.hasOwn(known,solve)){fail('MODE',['solve'],t('Unknown prism calculation.','未识别的棱柱层模式。'));return out()}
   const required=known[solve];
   for(const k of required)read(input,k);
   const frac=read(input,'fraction',.5);
   const {h1,H,N,r,rMax}=v;
   if(frac>=1)fail('CENTRE',['fraction'],t('Use 0 < centre fraction < 1.','中心距占比应大于 0 且小于 1。'));
   if(N!=null&&(!Number.isInteger(N)||N>limit))fail('LAYERS',['N'],t('Enter an integer from 1 to 100,000.','层数应为 1 到 100,000 的整数。'));
   if(rMax!=null&&rMax<1)fail('R_MAX',['rMax'],t('The nondecreasing-layer limit must be at least 1.','非递减层厚的增长率上限不得小于 1。'));
   if(!s.ok())return out();
   const absent=required.filter(k=>v[k]==null);
   if(absent.length){
     need('PRISM_INPUTS',absent,t('Supply ','还需输入 ')+absent.map(name).join('、'));return out();
   }
   if(h1&&H&&(H<h1||N&&N>1&&H<=h1)){
     fail('TOTAL_SMALL',['h1','H'],t('The stack cannot be thinner than the first layer. Multiple positive layers require H > h₁.',
       '总厚度不可小于首层，正厚度的多层网格要求 H > h₁。'));return out();
   }
   const n=fmt,save=(key,value,formula,sub,desc,unit)=>record(key,value,formula,sub,desc,'sum',unit);
   const sumformula='H = h₁ (rᴺ−1)/(r−1)';
   const calc=(h,count,g)=>n(h)+' × '+(g===1?String(count):'('+n(g)+'^'+count+' − 1) / ('+n(g)+' − 1)');
   const ratio=(count)=>{
     const found=findRatio(h1,H,count);
     if(found==null){
       if(count===1&&close(H,h1,1e-12))need('NON_UNIQUE',['r'],t('One layer with H = h₁ has no adjacent pair. The rate is undefined.','单层时 H = h₁，没有相邻层，增长率不能唯一确定。'));
       else fail('NO_ROOT',['r','N'],t('No positive adjacent-layer ratio satisfies the supplied constraints.','不存在满足约束的正增长率。'));
       return;
     }
     return save('r',found,'∑ h₁rⁱ = H, i=0…N−1',n(h1)+' × ∑ rⁱ = '+n(H)+', N = '+count,
       t('Bisection of the increasing sum, followed by direct substitution.','逐步二分求单调级数的正根，随后回代总厚度。'));
   };
   if(solve==='H'){
     save('H',growth(h1,N,r),r===1?'H = N h₁':sumformula,calc(h1,N,r),t('Total of all full layers.','所有层完整厚度之和。'));
   }else if(solve==='h1'){
     const f=factor(N,r);
     const first=finite(f)?H/f:Math.exp(Math.log(H)+Math.log(r-1)-N*logRatio(r));
     save('h1',first,r===1?'h₁ = H/N':'h₁ = H(r−1)/(rᴺ−1)',n(H)+' / '+(finite(f)?n(f):'∑ rⁱ'),
       t('Full height of the layer nearest the wall.','最靠近壁面的第一层完整厚度。'));
   }else if(solve==='r'){
     ratio(N);
   }else if(solve==='N'||solve==='limit'){
     const max=solve==='limit',k=max?rMax:r,m=minimalLayers(h1,H,k);
     if(k<1&&(H>=h1/(1-k)||close(H,h1/(1-k),16*EPS))){
       fail('NO_LAYERS',['r','H'],t('For decreasing thickness H must be strictly below the asymptote h₁/(1 − r). No finite layer count can be resolved here.',
         '递减层厚的 H 必须严格小于 h₁/(1 − r)。当前目标达到或超出数值上可区分的极限，无法得到有限层数。'));return out();
     }
     if(!m||m.N>limit){
       fail('NO_LAYERS',['N','H'],t('The target cannot be reached within 100,000 positive layers. Check the units and the limiting sum.',
         '在 100,000 层内无法达到目标，请检查单位及递减级数的极限。'));return out();
     }
     save('Nreal',m.exact,k===1?'N* = H/h₁':'N* = ln[1 + H(r−1)/h₁] / ln r',k===1?n(H)+' / '+n(h1):
       'ln[1 + '+n(H)+' × ('+n(k)+' − 1) / '+n(h1)+'] / ln '+n(k),
       t('Continuous count before rounding.','取整前的连续层数。'));
     save('N',m.N,'N = ⌈N*⌉','⌈'+n(m.exact)+'⌉',t('Smallest integer reaching the target at the specified rate.','按指定增长率达到目标所需的最少整数层数。'));
     v.targetH=H;
     if(v.N>1)save('previousH',growth(h1,v.N-1,k),'H(N−1)',calc(h1,v.N-1,k),t('One fewer layer at the specified rate.','按给定增长率少一层时的总厚度。'),'m');
     save('ceilingH',growth(h1,v.N,k),'H(N)',calc(h1,v.N,k),t('Stack thickness before adjusting the rate.','按原增长率取整后、修正增长率前的总厚度。'),'m');
     if(max){
       if(v.N===1)note('NON_UNIQUE','info',['r'],t('One layer reaches H exactly. No adjacent-layer ratio applies.','单层已恰好达到总厚度，无相邻层，增长率不适用。'));
       else if(v.N*h1>H&&!close(v.N*h1,H,1e-13)){
         fail('LIMIT_INFEASIBLE',['H','rMax'],t('No integer count and nondecreasing rate can attain both constraints. Change h₁ or the rate limit.',
           '无整数层数能在不递减且满足增长率上限时精确达到 H，请调整 h₁ 或上限。'));
       }else{
         ratio(v.N);
         if(v.r>k&&close(v.r,k,1e-13))v.r=k;
         if(v.r>k||v.r<1&&!close(v.r,1,1e-13))fail('LIMIT_RATE',['rMax'],t('The recomputed rate does not meet the limit.','反算增长率未满足上限。'));
       }
     }else{
       const exact=findRatio(h1,H,v.N);
       v.H=v.ceilingH;
       if(exact!=null&&close(v.H,H,1e-12)){
         save('rAdjusted',r,'H(N,r) = H',calc(h1,v.N,r),t('The integer count already meets H. No adjustment is needed.','整数层数已达到目标总厚度，增长率无需修正。'));
       }else if(exact!=null){
         save('rAdjusted',exact,'∑ h₁r*ⁱ = H',n(h1)+' × ∑ r*ⁱ = '+n(H)+', N = '+v.N,
           t('Rate that exactly meets the target with this count. The present plan keeps the entered rate.','在该整数层数下恰好达到目标的备选增长率，当前方案保持给定 r。'));
         note('N_ROUNDED','warning',['N'],t('After rounding, H changes. Use the rate-limit mode to hold H fixed.','层数已向上取整，实际 H 随之变化。若要保持 H，请改用增长率上限模式。'));
       }
     }
   }
   if(s.ok()&&v.N===1&&!v.r&&close(v.H,v.h1,1e-12)){
     save('hn',v.h1,'hₙ = h₁',n(v.h1),t('The only layer is both the first and the last.','唯一的一层同时是首层和末层。'));
     save('sum',v.h1,'H = h₁',n(v.h1),t('The thickness is independent of a ratio.','单层总厚度与增长率无关。'),'m');
     if(withRows)rows.push({n:1,h:v.h1,cumulative:v.h1,center:v.h1*frac,ratio:null});
   }
   if(!s.ok()||!v.r)return out();
   if(['h1','r','H','N'].includes(solve)&&has(input[solve])&&
       (!positive(scalar(input[solve]))||!close(scalar(input[solve]),v[solve],1e-8))){
     fail('OVERDEFINED',[solve],t('The supplied fourth value conflicts with the three design inputs.','同时给出的第四项与其余三个设计输入矛盾。'),
       {supplied:scalar(input[solve]),predicted:v[solve]});return out();
   }
   if(![v.h1,v.r,v.H].every(positive)){fail('OVERFLOW',['r','N'],t('The layer dimensions exceed numeric precision.','层厚超出数值精度范围。'));return out()}
   if(v.r<1)note('DECREASING','warning',['r'],t('Thickness decreases away from the wall. Confirm the growth direction.','厚度沿远离壁面的方向递减，请确认方向。'));
   if(v.N===1)note('SINGLE_LAYER','info',['r'],t('There is one layer. The entered rate has no effect.','只有一层，输入增长率不影响厚度。'));
   const log=logRatio(v.r),last=v.h1*Math.exp((v.N-1)*log);
   save('hn',finite(last)?last:Math.exp(Math.log(v.h1)+(v.N-1)*log),'hₙ = h₁rⁿ⁻¹',n(v.h1)+' × '+n(v.r)+'^'+(v.N-1),
     t('Full thickness at the interface to the core mesh.','与核心网格相邻的最外一层完整厚度。'));
   if(!positive(v.hn)){fail('RANGE_LAST',['N','r'],t('The last height underflows or overflows.','末层高度超出数值范围。'));return out()}
   const sum=growth(v.h1,v.N,v.r);
   save('sum',sum,v.r===1?'H = N h₁':sumformula,calc(v.h1,v.N,v.r),t('Check against the design thickness.','用实际层数和增长率回代检查总厚度。'),'m');
   if(!close(sum,v.H,2e-10)){
     fail('CLOSURE',['H','N','r','h1'],t('The four parameters do not close. Recalculated H is ','四项参数无法闭合，总厚度回代值为 ')+n(sum)+' m',{predicted:sum,supplied:v.H});
     return out();
   }
   if(withRows){
     let h=v.h1,acc=0,carry=0;
     for(let i=1;i<=v.N;i++){
       const centre=acc+h*frac,term=h-carry,total=acc+term;
       carry=(total-acc)-term;
       if(!positive(h)||!finite(total)||total<=acc||!(centre>acc&&centre<total)){
         rows.length=0;fail('ROW_PRECISION',['r','N'],t('Layer centres are beyond floating-point resolution. Reduce the size ratio.','部分层中心已超出浮点分辨率，请减小尺寸差。'));break;
       }
       rows.push({n:i,h,cumulative:total,center:centre,ratio:i===1?null:v.r});
       h*=v.r;acc=total;
     }
     if(rows.length&&!close(acc,v.H,2e-10)){
       rows.length=0;fail('SUM_CHECK',['H','r'],t('Direct layer summation did not close.','独立逐层累加与总厚度不符。'));
     }
   }
   return out();
 }
 const api=Object.freeze({flow,wall,prism,convert,scalar,growth,findRatio,minimalLayers,sutherland,limit,air,units,symbols,fmt});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else root.CFDMesh=api;
})(globalThis);
