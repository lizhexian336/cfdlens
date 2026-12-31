/* CFDLens diagnostic rules. Inputs are records, never instructions.
 * Thresholds characterize the supplied evidence and do not qualify a design.
 * All numeric localization happens at the presentation boundary.
 */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const review=node?require('./review.js'):root.CFDReview;
 const L=review.limits,version='0.4.1',policy='steady-external/1';
 const finite=Number.isFinite;
 const maxAbs=v=>Math.max(...v.map(Math.abs));
 const mean=v=>v[0]+v.reduce((s,x)=>s+(x-v[0]),0)/v.length;
 const f=v=>finite(v)?Number(v.toPrecision(6)).toString():'—';
 const median=v=>{
   const b=v.slice().sort((a,b)=>a-b),k=b.length>>1;
   return b.length%2?b[k]:(b[k-1]+b[k])/2;
 };
 const span=v=>Math.max(...v)-Math.min(...v);
 const center=(x,m)=>x.map(t=>t-m);
 function fit(y){
   const n=y.length,mid=(n-1)/2,m=mean(y),v=center(y,m);
   const xy=v.reduce((s,y,i)=>s+y*(i-mid),0),xx=n*(n*n-1)/12,yy=v.reduce((a,x)=>a+x*x,0);
   const b=xx?xy/xx:0;
   return {slope:b,fit:xx&&yy?Math.min(1,xy*xy/(xx*yy)):0,detrended:v.map((x,i)=>x-b*(i-mid))};
 }
 function acf(v,lag){
   let xx=0,xy=0,yy=0;
   for(let i=lag;i<v.length;i++){
     const x=v[i],y=v[i-lag];xx+=x*x;xy+=x*y;yy+=y*y;
   }
   return xx&&yy?xy/Math.sqrt(xx*yy):0;
 }
 function repeated(y){
   const n=y.length;
   if(n<12||span(y)===0)return null;
   const model=fit(y),v=model.detrended;
   if(model.fit>.62||span(v)<span(y)*.45)return null;
   const limit=Math.floor(n/2);
   let best=null;
   for(let lag=2;lag<=limit;lag++){
     const corr=acf(v,lag),half=acf(v,Math.round(lag/2));
     if(corr<.8||half>-.23)continue;
     // Reject a single large excursion and its flat tails.
     const a=span(y.slice(0,Math.floor(n/2))),b=span(y.slice(Math.floor(n/2)));
     if(Math.min(a,b)<.35*span(y))continue;
     if(!best||corr>best.correlation+.06)best={lag,correlation:corr,halfCorrelation:half};
   }
   return best;
 }
 // An isolated event requires an actual return on the following sample.
 function excursion(y){
   const m=median(y),dif=y.map(v=>Math.abs(v-m)),max=Math.max(...dif);
   if(max===0)return null;
   const i=dif.indexOf(max),rest=dif.filter((_,j)=>j!==i);
   if(max<4*Math.max(...rest)||max<8*median(dif))return null;
   return {i,base:m,delta:y[i]-m,recovered:i>0&&i<y.length-1};
 }
 function pulseTrain(y){
   if(y.length<12)return null;
   const mid=median(y),d=y.map(n=>Math.abs(n-mid)),peak=Math.max(...d);
   if(!peak)return null;
   const indices=d.flatMap((n,i)=>n>=.37*peak?[i]:[]);
   if(!indices.length||indices.length>Math.floor(y.length/5))return null;
   const events=[];
   for(const i of indices){
     const prev=events.at(-1);
     if(prev&&i===prev.end+1)prev.end=i;
     else events.push({start:i,end:i});
   }
   const threshold=.17*peak;
   if(events.some(z=>z.end-z.start>2||!z.start||z.end>=y.length-1||d[z.start-1]>threshold||d[z.end+1]>threshold))return null;
   return {events,index:d.indexOf(peak)};
 }
 function stepEdge(y){
   const d=y.slice(1).map((v,i)=>Math.abs(v-y[i]));
   if(!d.length||span(y)===0)return -1;
   const j=d.indexOf(Math.max(...d));
   if(d[j]<.75*span(y)||d[j]<8*median(d))return -1;
   const before=y.slice(0,j+1),after=y.slice(j+1);
   // An edge must separate two distinct levels. A train of impulses
   // can have a large first interval but no persistent shift.
   return Math.abs(median(after)-median(before))>=.65*span(y)&&
     Math.max(span(before),span(after))<=.4*span(y)?j+1:-1;
 }
 function shape(y){
   const a=mean(y.slice(0,25)),b=mean(y.slice(-25));
   const fitLine=fit(y);
   const jumps=excursion(y),jump=stepEdge(y);
   const periodic=repeated(y);
   const drift=b-a;
   const high=Math.max(...y),low=Math.min(...y);
   const info={early:a,late:b,change:drift,span:high-low,minIndex:y.indexOf(low),maxIndex:y.indexOf(high),
     slope:fitLine.slope,rSquared:fitLine.fit};
   if(jumps?.recovered)return {...info,pattern:'spike',index:jumps.i};
   const bursts=pulseTrain(y);
   if(bursts&&bursts.events.length===1)return {...info,...bursts,pattern:'spike'};
   if(bursts&&!periodic)return {...info,...bursts,pattern:'pulses'};
   if(jump>=0)return {...info,pattern:'step',index:jump};
   if(periodic)return {...info,pattern:'oscillation',...periodic};
   if(fitLine.fit>=.62&&Math.abs(drift)>=.2*(high-low))return {...info,pattern:'drift'};
   return {...info,pattern:'variation'};
 }
 function describeResidual(seq,first){
   const y=seq.map(Math.abs),hi=Math.max(...y),peak=y.indexOf(hi);
   const low=Math.min(...y),ex=excursion(y),over=y.filter(v=>v>L.residual).length;
   const early=median(y.slice(0,10)),late=median(y.slice(-10));
   const floor=Math.max(Number.MIN_VALUE,hi*1e-14),logs=y.map(v=>Math.log10(Math.max(floor,v)));
   const fitLine=fit(logs),osc=repeated(y),jump=stepEdge(y);
   const base={early,late,count:over,peak:hi,step:first+peak,min:low,last:y.at(-1),logSlope:fitLine.slope,
     firstExceeded:first+y.findIndex(t=>t>L.residual)};
   let pattern='high';
   if(ex?.recovered&&ex.i===peak&&y[peak]>L.residual)pattern='spike';
   else if(!osc&&pulseTrain(y)?.events.length>1)pattern='pulses';
   else if(osc&&(hi-low)>.12*hi)return {...base,pattern:'oscillation',...osc};
   else if(late>0&&(late>=Math.max(floor,early)*2&&fitLine.fit>=.45||jump>0&&y[jump]>y[jump-1]&&late>=Math.max(early,floor)*2))pattern='rise';
   else if(early>0&&late<=.5*early&&fitLine.fit>=.45)pattern='fall';
   else if((hi-low)<=.12*hi)pattern='plateau';
   else if(jump>=0&&y[jump]>y[jump-1])pattern='jump';
   return {...base,pattern};
 }
 function context(lang){
   const T=(en,zh)=>lang==='zh'?zh:en;
   const windowName=(i,j)=>T('Steps '+i+'–'+j,'第 '+i+'–'+j+' 步');
   const stepName=i=>T('Step '+i,'第 '+i+' 步');
   const ev=(label,value,at='',limit=null,unit='',source='')=>{
     const record={label,value};
     if(at)record.at=at;
     if(limit!=null)record.limit=limit;
     if(unit)record.unit=unit;
     if(source)record.source=source;
     return record;
   };
   const hyp=(hypothesis,reason)=>({hypothesis,reason});
   const findings=[];
   function add(code,severity,symptom,impact,evidence,causes,actions,retest,meta={}){
     const level=meta.level||(causes.length>=2&&severity!=='missing'?'L3':'L2');
     const issue={code,severity,level,symptom,impact,evidence,causes,actions,retest,...meta};
     findings.push(issue);
     return issue;
   }
   return {T,windowName,stepName,ev,hyp,add,findings};
 }
 function monitorIssues(a,s,c){
   const {T,windowName,stepName,ev,hyp,add}=c;
   const at=windowName(s.first,s.end),tail=a.values.slice(-50),norm=s.residuals;
   const checkForces=T('Recheck both coefficients over a new, independent 50-step window. Keep the axes and references fixed.',
     '固定参考量和力轴，在新的不重叠 50 步窗口分别复查 CL 和 CD。');
   const checkEq=T('Confirm the active equations and normalization, then compare a new full 50-step window with this one.',
     '确认启用方程和归一化因子后，比较新的完整 50 步窗口与当前窗口。');
   const loadPeaks=[ev('CL '+T('range','极差'),s.cl.range,at,L.clRange),ev('CD '+T('range','极差'),s.cd.range,at,L.cdRange)];
   if(s.count<L.min){
     const r=a.replay,saved=a.values.findIndex(row=>row[0]===r?.saved);
     const proof=[ev(T('Consecutive rows','连续样本'),s.count,windowName(a.values[0][0],s.end),'≥ '+L.min),
       ev(r?T('Additional samples for the log window','日志端尚缺样本'):T('Rows needed','尚缺样本'),L.min-s.count)];
     if(saved>=0&&saved+1<s.count){
       proof.push(ev(T('Rows up to saved state','至保存步的连续样本'),saved+1,windowName(a.values[0][0],r.saved),'≥ '+L.min),
         ev(T('Additional samples for the saved window','保存端尚缺样本'),L.min-saved-1,stepName(r.saved)));
     }
     add('SHORT_HISTORY','missing',T('Too few steps to judge load stability','载荷历史太短，无法判断是否稳定'),
       T('A short flat trace may only describe initialization.','短时平稳可能仅反映初始化过程。'),
       proof,
       [],[T('Check the export start and end steps. Keep different restart segments separate.','检查导出起止步号，不同重启段分别评估。')],
       T('Recheck after supplying at least 150 consecutive iterations for this force definition.','按同一受力定义提供至少 150 个连续迭代步，再复查。'),{target:'loads',priority:23});
   }
   if(!norm.length){
     const raw=a.replay?.raw||[],data=[ev(T('Verified normalized columns','已核实归一化的列数'),0,at)];
     if(raw.length){
       data.unshift(ev(T('Recorded residual histories','原档残差曲线'),raw.length));
       for(const m of raw.slice(0,16))data.push(ev(m.name+' · '+T('recorded endpoint','记录末值'),m.last,
         windowName(m.start,m.end)+' · '+m.count+T(' rows',' 点'),null,'',m.source));
     }
     add('NO_RESIDUALS','missing',raw.length?T('Residuals found, normalization unverified','已读取残差，归一化口径待核实'):T('No normalized equation histories supplied','缺少归一化方程残差'),
       raw.length?T('Do not compare these recorded values to 0.001 without verifying how each equation was scaled.','在核实每个方程的归一化方法前，不能把原档数值与 0.001 直接比较。'):
        T('No equation check is possible. A force trace alone cannot establish convergence.','缺少方程检查，不能只凭载荷曲线确认收敛。'),
       data,[],
       [T('Check which equations are active and export each normalized monitor with its step number.','核对实际启用的方程，按步号导出各方程的归一化监视器。'),
        T('In a CSV, label these columns res:Name. Keep raw residuals separate.','CSV 残差列命名为 res:方程名，原始未归一化残差应另存。')],checkEq,{target:'eq',priority:22});
   }
   if(s.n<50&&norm.length){
     add('SHORT_RESIDUAL_WINDOW','missing',T('Equation window is incomplete','方程残差窗口不完整'),
       T('There are too few steps to apply the peak limit.','步数不足，不能做末 50 步峰值验收。'),
       [ev(T('Window size','窗口长度'),s.n,at,'≥ 50')],[],[T('Check that no restart or export truncation removed earlier steps.','核对重启或导出截断是否丢失早期记录。')],checkEq,{target:'eq'});
   }
   if(s.loads==='pass'&&s.res==='fail'){
     const worst=norm.reduce((x,y)=>x.peak>=y.peak?x:y);
     add('LOADS_FLAT_RESIDUAL_HIGH','fail',T('Stable forces hide a missed equation check','升阻力已平稳，方程残差仍超限'),
       T('The forces pass their windows, but the saved equations do not meet this steady screen. Limit conclusions to trends.',
         '载荷窗口满足要求，但方程未满足本次定常筛查条件。暂时只看变化趋势。'),
       [...loadPeaks,ev(T('Equations over limit','超限方程'),s.failed+' / '+norm.length,at),
        ev(worst.name+' '+T('peak','峰值'),worst.peak,stepName(worst.step),L.residual)],
       [hyp(T('The force monitor may be insensitive to the remaining equation error','整体受力可能对剩余方程误差不敏感'),
         T('Both force ranges and drifts are within limits while '+worst.name+' reaches '+f(worst.peak)+'. Integrated quantities can average out local variation.',
           '两项载荷的极差与漂移均在限内，但 '+worst.name+' 峰值为 '+f(worst.peak)+'。面积积分可能抵消局部变化。')),
        hyp(T('Stopping and residual definitions may differ','停止条件和残差口径可能不同'),
         T('This check uses the largest absolute normalized value, not the final row or a solver stop flag.','本检查取归一化残差绝对峰值。原生停止条件可能使用末步或其他监视量。'))],
       [T('Check the peak step and nearby iterations against the solver log and its recorded normalization.','先在原日志中核对峰值步和相邻步，再核对归一化因子。'),
        T('Locate residual concentrations for that equation if cell residuals exist. Compare the same region at two saved steps.','若保存了逐单元残差，定位该方程的高值区，比较同一区域两个保存步。')],checkEq,
       {priority:10,target:'eq',step:worst.step,series:worst.name});
   }
   if(s.loads==='fail'&&s.res==='pass'){
     add('RESIDUAL_LOW_LOADS_UNSTABLE','fail',T('Residual limits pass while forces still move','方程残差在限内，载荷仍未稳定'),
       T('Force differences between designs may be smaller than the remaining iteration variation.','设计间的载荷差可能小于当前迭代波动。'),
       [...loadPeaks,ev(T('CL drift','CL 漂移'),s.cl.drift,at,L.clDrift),ev(T('CD drift','CD 漂移'),s.cd.drift,at,L.cdDrift),
        ev(T('Maximum normalized residual','归一化残差最大值'),Math.max(...norm.map(z=>z.peak)),at,L.residual)],
       [hyp(T('Slow redistribution of the loading','载荷分布可能仍在缓慢调整'),
         T('The supplied equation peaks are small but an integrated load still varies across the window.','所给方程峰值均较小，但积分载荷仍随窗口变化。')),
        hyp(T('Unobserved dynamics or a changed monitor definition','未监测的流动变化或监视器定义改变'),
         T('Equation thresholds do not check pressure and shear contributions or the selected walls.','仅凭方程限值不能核实压力与剪切分量或受力壁面选择。'))],
       [T('Compare pressure and shear histories and their report axes on the same walls.','比对同一组受力面上的压力、剪切历史与报告投影轴。'),
        T('Check the physical time model before interpreting an oscillation.','在解释振荡前核对物理时间模型。')],checkForces,{priority:10,target:'loads'});
   }
   for(const [j,key] of [[1,'cl'],[2,'cd']]){
     const d=s[key],label=key.toUpperCase(),rangeLimit=L[key+'Range'],driftLimit=L[key+'Drift'];
     const failed=s.count>=L.min&&(review.exceeds(d.range,rangeLimit,d)||review.exceeds(d.drift,driftLimit,d));
     if(!failed)continue;
     const values=tail.map(r=>r[j]),shapeInfo=shape(values);
     const {early,late,change,pattern,minIndex,maxIndex}=shapeInfo;
     const loc=shapeInfo.index!=null?shapeInfo.index:Math.abs(d.mean-d.low)>Math.abs(d.high-d.mean)?minIndex:maxIndex;
     const step=s.first+loc;
     const evidence=[
       ev(label+' '+T('range','极差'),d.range,at,rangeLimit),
       ev(label+' '+T('half-window drift','半窗漂移'),d.drift,at,driftLimit),
       ev(T('First 25 mean','前 25 步均值'),early,windowName(s.first,s.first+24)),
       ev(T('Last 25 mean','后 25 步均值'),late,windowName(s.first+25,s.end)),
       ev(T('Minimum','最小值'),d.low,stepName(s.first+minIndex)),
       ev(T('Maximum','最大值'),d.high,stepName(s.first+maxIndex))];
     let code,text,impact,causes,actions;
     if(pattern==='pulses'){
       code='LOAD_PULSES';
       const events=shapeInfo.events;
       text=T(label+' has '+events.length+' short excursions',label+' 有 '+events.length+' 次分离的短时异常');
       impact=T('Repeated peaks inflate the range and can be lost in a window average.','重复短峰扩大极差，窗口平均值会掩盖这些事件。');
       for(const z of events){
         const begin=s.first+z.start,end=s.first+z.end,ix=values.slice(z.start,z.end+1).reduce((j,x,k)=>Math.abs(x-median(values))>Math.abs(values[j]-median(values))?z.start+k:j,z.start);
         evidence.push(ev(T('Excursion peak','短峰值'),values[ix],stepName(s.first+ix)),ev(T('Recovered value','回落值'),values[z.end+1],stepName(end+1)));
       }
       causes=[hyp(T('Brief disturbances during iteration','迭代中反复受到短时扰动'),T('Each excursion returns near the window median. A lasting change of level does not explain those returns.','每次短峰后均回到窗口中位值附近，不符合持续阶跃特征。')),
         hyp(T('Sampling or output events','采样或输出时序的影响'),T('Separated short events could line up with repeated corrections or monitor writes.','短峰可能与重复修正或写出监视量的时刻重合。'))];
       actions=[T('Align each event and its recovery with solver messages. Compare the same steps on the other force axis.','逐个对齐短峰和回落时刻的日志，查看另一受力方向的同一步数据。'),
        T('Check the monitor write interval and any periodic controls. Retain all of the original rows.','核对写出间隔及周期控制，保留原行。')];
     }else if(pattern==='spike'){
       code='LOAD_SPIKE';
       text=T(label+' has an isolated excursion at step '+step,label+' 在第 '+step+' 步出现孤立尖峰');
       impact=T('One observation dominates the load range. Removing that observation would conceal a real event or a recording problem.',
         '单个观测值主导了极差。直接删除可能掩盖真实事件或记录问题。');
       const event=shapeInfo.events?.[0]||{start:loc,end:loc};
       evidence.push(ev(T('Before','前一步'),values[event.start-1],stepName(s.first+event.start-1)),ev(T('After','后一步'),values[event.end+1],stepName(s.first+event.end+1)));
       causes=[
         hyp(T('A brief solver or boundary disturbance','求解或边界短时扰动'),T('Both immediate neighbors are close to the window baseline.','相邻两步均接近窗口常值。')),
         hyp(T('Monitor or export discontinuity','监视器或导出记录不连续'),T('An isolated point can also come from a restarted or misaligned report.','单点异常也可能来自重启拼接或报告步号错位。'))];
       actions=[T('Match the selected step to equation peaks, limiter events and boundary changes.','对齐同一步的方程峰值、限幅记录和边界变化。'),
         T('Compare all three rows with the original monitor before changing the solver.','修改求解设置前，核对原始监视器中该步及前后两行。')];
     }else if(pattern==='step'){
       code='LOAD_STEP';
       text=T(label+' changes abruptly at step '+step,label+' 在第 '+step+' 步发生突变');
       impact=T('A single transition can make a window average misleading.','单次跳变会使窗口均值混合两种状态。');
       evidence.push(ev(T('Change from prior step','相邻步增量'),values[loc]-values[loc-1],stepName(step)));
       causes=[
         hyp(T('A changed input or restart state','工况切换或重启状态改变'),T('One transition separates the levels. If it is at an endpoint its persistence is unknown.','一个间隔内发生了主要变化。若在端点，尚无证据判断能否持续。')),
         hyp(T('A shift in a force reference','载荷参考量发生变化'),T('The coefficient alone cannot separate altered scaling from a changed force.','仅凭系数不能分离归一化基准改变和实际受力改变。'))];
       actions=[T('Check solver events and reference values on each side of this step.','检查该步前后的求解事件、力轴和参考量。'),
         T('If settings changed, separate the histories. Wait for a full window after the transition.','若定义变化，分段分析，并在切换后积累一个完整窗口。')];
     }else if(pattern==='oscillation'){
       code='LOAD_OSCILLATION';
       text=T(label+' repeats about every '+shapeInfo.lag+' iterations',label+' 呈重复波动，间隔约 '+shapeInfo.lag+' 步');
       impact=T('The observed range changes with the endpoints. The lag is measured in iterations and cannot determine a physical frequency.',
         '窗口端点会影响所见波幅。该间隔以迭代步计，不能换算为物理频率。');
       evidence.push(ev(T('Estimated lag','估计重复间隔'),shapeInfo.lag,at,null,T('iterations','步')),ev(T('Detrended correlation','去趋势相关系数'),shapeInfo.correlation,at,'≥ 0.80'));
       causes=[
         hyp(T('Repeating iterations in the coupled solve','耦合迭代中可能有重复调整'),T('The detrended load repeats over at least two cycles within the window.','去趋势后的载荷在窗口内至少重复两个周期。')),
         hyp(T('Time-dependent loading or imposed forcing','随时间变化的载荷或外加周期激励'),T('A periodic force trace is also consistent with a physical transient. Time semantics are needed to distinguish it.','周期载荷也符合物理瞬态的表现，需要先核实时间含义。'))];
       actions=[T('Separate steady iterations, inner corrections and physical time steps.','先分清定常迭代、步内修正和物理时间步。'),
         T('Inspect several more periods and compare force and residual phases. Use block means over physical cycles for transient data.','再检查几个周期，把载荷与残差相位对齐。物理瞬态应按真实周期分块统计。')];
     }else if(pattern==='drift'){
       code='LOAD_DRIFT';
       text=T(label+(change>0?' drifts upward':' drifts downward')+' through the final window',label+' 在末窗持续'+(change>0?'上升':'下降'));
       impact=T('The estimated mean depends on when the run was stopped.','此时取均值会受停止步号影响。');
       evidence.push(ev(T('Linear slope','线性斜率'),shapeInfo.slope,at,null,T('per step','每步')),ev('R²',shapeInfo.rSquared,at,'≥ 0.62'));
       causes=[hyp(T('The load may still be adjusting','受力分布可能仍在调整'),
         T('The later mean moves by '+f(change)+' with a consistent trend.','后半窗均值相对前半窗改变 '+f(change)+'，趋势方向较一致。')),
         hyp(T('Changing conditions or coefficient scales','边界条件或系数基准发生变化'),
         T('A changing reference velocity or force axis can produce the same trend.','参考速度或力轴逐步变化时也能出现相似趋势。'))];
       actions=[T('Verify a constant inlet state, selected surfaces, reference area and force axes.','先核对入口状态、受力面、参考面积和力轴是否保持一致。'),
         T('With the inputs fixed, compare pressure and shear contributions over the last two windows.','在输入一致时，对比前后两个窗口的压力与剪切分项。')];
     }else{
       code='LOAD_VARIATION';text=T(label+' exceeds its stability limits',label+' 的载荷稳定性未达标');
       impact=T('The window cannot be represented by a reliable steady force.','暂时不能用一个定常值代表该窗口的载荷。');
       causes=[hyp(T('Unresolved load redistribution','载荷变化尚未平复'),T('The supplied history exceeds a range or drift limit.','所给记录的极差或漂移超限。')),
         hyp(T('Irregular solver events or changing inputs','求解事件或输入发生不规则变化'),T('The window does not establish a persistent slope or repeated period.','当前窗口不能证实持续斜率或稳定重复间隔。'))];
       actions=[T('Check the two extremum steps against solver warnings and the original report definition.','对齐极值步的求解警告并核实报告定义。'),
         T('Separate operating conditions, then examine adjacent windows.','先分开不同工况，再检查相邻窗口。')];
     }
     add(code,'fail',text,impact,evidence,causes,actions,checkForces,{target:'loads',series:label,step,pattern,priority:15});
   }
   if(s.count>=L.min&&s.loads==='pass'){
     for(const [i,key]of [[1,'cl'],[2,'cd']]){
       const previous=a.values.slice(-100,-50).map(r=>r[i]);
       const offset=s[key].mean-mean(previous);
       if(Math.abs(offset)>2*L[key+'Range']&&span(previous)<=L[key+'Range']){
         const l=key.toUpperCase();
         add('LOAD_BASELINE_SHIFT','warning',T('Adjacent '+l+' windows have different baselines','相邻 '+l+' 窗口的基线不同'),
           T('The final window alone misses a change in level.','只看最后一个窗口会漏掉基准改变。'),
           [ev(T('Previous mean','上一窗口均值'),mean(previous),windowName(s.first-50,s.first-1)),ev(T('Current mean','当前窗口均值'),s[key].mean,at),ev(T('Absolute shift','均值偏移量'),Math.abs(offset),at,'> '+2*L[key+'Range'])],
           [hyp(T('A change at the window boundary','窗口交界处发生切换'),T('Both ranges are narrow but the means differ.','两个窗口极差小，均值却相差明显。')),
            hyp(T('Different report references','报告参考量不同'),T('A scaling or selection change can shift the entire force series.','归一化或选面变化能使整条曲线平移。'))],
           [T('Read the transition rows. Compare restart settings, inlet values and report surfaces.','回查窗口交界步，核对重启设置、入口参数与选面。')],checkForces,
           {target:'loads',series:l,step:s.first,priority:18});
       }
     }
   }
   if(s.cd.low<=0){
     add('DRAG_SIGN','warning',T('CD reaches zero or changes the expected sign','CD 出现零值或与常规阻力符号不同'),
       T('A conventional positive-drag lift-to-drag ratio is undefined or misleading.','常规正阻力定义的升阻比无法计算或容易误读。'),
       [ev('CD '+T('minimum','最小值'),s.cd.low,stepName(s.first+tail.findIndex(row=>row[2]===s.cd.low)))],
       [hyp(T('Force axis or sign convention','力轴或正负号约定'),T('A drag projection may oppose the chosen positive axis.','阻力投影可能与约定的正方向相反。')),
        hyp(T('A thrust-producing configuration','存在推进作用的工况'),T('Negative net drag can be meaningful for a powered system.','动力系统的净阻力允许为负，需要分离推力。'))],
       [T('Verify the positive drag axis, reference area and selected parts before using the ratio.','核实阻力正向、参考面积和部件范围，再解释升阻比。')],
       T('Recompute the signed force projection and its coefficient using the documented reference.','按记录的参考量复算有符号受力投影及系数。'),
       {level:'L2',priority:24,target:'loads',series:'CD'});
   }
   // A separate diagnosis for each failed equation preserves the exact step
   // and avoids masking an isolated peak behind another equation's plateau.
   for(const [i,row]of norm.entries()){
     if(row.status!=='fail')continue;
     const v=tail.map(r=>r[i+3]),z=describeResidual(v,s.first),key=row.name;
     const evidence=[ev(key+' '+T('absolute peak','绝对峰值'),z.peak,stepName(z.step),L.residual),
       ev(T('Steps over limit','超限步数'),z.count,at,'≤ 0'),ev(T('First exceedance in window','本窗首次超限'),z.firstExceeded,at),
       ev(T('First ten median','前十步中位数'),z.early,windowName(s.first,s.first+9)),
       ev(T('Last ten median','末十步中位数'),z.late,windowName(s.end-9,s.end)),
       ev(T('Absolute final value','末步绝对值'),z.last,stepName(s.end),L.residual)];
     let code='RESIDUAL_HIGH',headline,primary,reason,action;
     const alt=hyp(T('Normalization or monitor semantics','归一化或监视器定义需要核实'),
       T('The same numerical limit may not be comparable across equation scales, restarts or inner iterations.','不同方程尺度、重启段或步内迭代的归一化口径可能不同。'));
     if(z.pattern==='spike'){
       code='RESIDUAL_SPIKE';
       headline=T('isolated residual spike','残差孤立尖峰');
       primary=T('A local disturbance or limiter event','局部扰动或限幅事件');
       reason=T('A single peak dominates the deviation and the next row returns near the window baseline.','偏差集中在一个峰值，下一步回到接近基线的水平。');
       action=T('Match this step to clipping, reverse-flow and linear-solver messages in the original log.','对齐该步的限幅、回流和线性求解日志。');
       evidence.push(ev(T('Adjacent absolute values','相邻两步绝对值'),f(Math.abs(v[z.step-s.first-1]))+' / '+f(Math.abs(v[z.step-s.first+1])),stepName(z.step-1)+' · '+stepName(z.step+1)));
     }else if(z.pattern==='pulses'){
       code='RESIDUAL_PULSES';headline=T('repeated short excursions','多次短时异常');
       primary=T('Intermittent solver events','间歇性求解事件');
       const bursts=pulseTrain(v.map(Math.abs)).events;
       reason=T('Separated events return close to the baseline within three steps.','多个分离事件在三步内回到基线附近。');
       for(const e of bursts)evidence.push(ev(T('After event','事件后残差绝对值'),Math.abs(v[e.end+1]),stepName(s.first+e.end+1)));
       action=T('Check whether each event coincides with repeated solver warnings or correction steps.','检查各事件是否与求解警告或修正步重合。');
     }else if(z.pattern==='rise'||z.pattern==='jump'){
       code=z.pattern==='rise'?'RESIDUAL_RISE':'RESIDUAL_JUMP';
       headline=z.pattern==='rise'?T('residual growth warrants a stability check','残差上升，需排查稳定性'):T('abrupt increase in residual','残差突增');
       primary=T('The equation may be losing stability','该方程的数值稳定性可能下降');
       reason=z.pattern==='rise'?T('The last ten median is at least twice the first ten with a rising trend or a step.','末十步中位数至少为前十步的两倍，并出现上升趋势或突变。'):
         T('One step accounts for most of the residual range. Sustained growth is not established.','单步变化占了大部分极差，还不能确定是否持续增长。');
       action=T('Locate the first growth in the log and compare changes in time step, Courant number, boundary conditions and linear iterations.','定位最早上升点，查时间步、库朗数、边界变化和线性迭代次数。');
     }else if(z.pattern==='fall'){
       code='RESIDUAL_FALL';
       headline=T('residual is falling but missed the window limit','残差在下降，末窗仍有超限');
       primary=T('The equation may still be relaxing','方程可能仍在衰减');
       reason=T('The late median is at most half the early median. Earlier high values remain in the peak test.','尾段中位数已降至起始段一半以下，但峰值检查仍包含较早的高值。');
       action=T('Compare another uninterrupted window under unchanged settings before adjusting numerical controls.','先检查相同设置下另一段连续窗口，再考虑改动数值控制。');
     }else if(z.pattern==='oscillation'){
       code='RESIDUAL_OSCILLATION';headline=T('a repeating residual pattern','残差有重复波动');
       primary=T('Coupling or forcing may be recurring','耦合迭代或外部激励可能重复出现');
       reason=T('A repeating lag appears within the normalized history. Iteration spacing alone is not physical time.','归一化曲线有重复间隔。迭代间隔不能直接视为物理时间。');
       action=T('Compare the lag against corrector schedules and force histories, then confirm the time formulation.','比对步内修正周期和载荷历史，再核实时间推进模型。');
       evidence.push(ev(T('Estimated lag','估计间隔'),z.lag,at,null,T('iterations','步')),ev(T('Detrended correlation','去趋势相关系数'),z.correlation,at,'≥ 0.80'));
     }else if(z.pattern==='plateau'){
       headline=T('residual plateau above the limit','残差在限值上方形成平台');
       primary=T('Persistent local imbalance or limited linear reduction','局部不平衡持续存在或线性迭代降幅受限');
       reason=T('The range is no greater than 12% of the peak while the peak remains high.','全窗波动不超过峰值的 12%，峰值仍高于限值。');
       action=T('Check local residual hotspots, inner iteration limits and boundary fluxes in the same window.','检查同一窗口内残差高值区、内迭代上限和边界流量。');
       evidence.push(ev(T('Range / peak','极差与峰值比'),(z.peak-z.min)/z.peak,at,'≤ 0.12'));
     }else{
       headline=T('normalized residual exceeds the limit','归一化残差超限');
       primary=T('Incomplete equation reduction','方程误差可能尚未充分衰减');
       reason=T(z.count+' of 50 values exceed the limit. A unique cause is unresolved.','50 步中有 '+z.count+' 步超限。现有数据不足以唯一确定原因。');
       action=T('Compare the peak step with the linear solver trace and neighboring field values.','核对峰值步的线性求解记录和邻近场值。');
     }
     add(code,'fail',key+' · '+headline,T('This equation misses the steady peak check. The last value alone cannot clear the window.',
       '该方程未通过定常峰值检查。不能只用最后一个点替代整窗。'),evidence,[hyp(primary,reason),alt],
       [action,T('Verify the factor and series definition before comparing residual magnitudes.','在比较幅值之前核对归一化因子和曲线定义。')],checkEq,
       {step:z.step,series:key,pattern:z.pattern,priority:['rise','spike','jump'].includes(z.pattern)?12:21,target:'eq'});
   }
 }
 function components(a,s,c){
   const v=a.components;
   if(!v)return;
   const {T,stepName,windowName,add,ev,hyp}=c,at=windowName(s.first,s.end);
   const tail=a.values.slice(-50);
   const rows=[];
   for(const [axis,col]of [['CL',1],['CD',2]]){
     const first=v[axis+'p'],second=v[axis+'f'];
     if(!first&&!second)continue;
     const total=tail.map(r=>r[col]);
     const src=axis+' = '+axis+'p + '+axis+'f';
     const tag={target:'loads',series:axis};
     if(!first||!second){
       add('COMPONENT_MISSING','missing',axis+T(' split is incomplete',' 分量不完整'),
         T('The supplied total cannot be checked against both force contributions.','无法核对两项分量与总量的加和。'),
         [ev(T('Missing column','缺列'),axis+(!first?'p':'f'),at)],[],
         [T('Supply both signed pressure and skin-friction projections on the same surfaces.','提供同一组面上带符号的压力与摩擦投影。')],
         T('Recheck the stepwise sum on common iterations.','在相同步号上逐步核对分量之和。'),tag);
       continue;
     }
     for(const list of [first,second])review.check(Array.isArray(list)&&list.length===a.values.length&&list.every(n=>finite(n)&&Math.abs(n)<=1e60),'history');
     const p=first.slice(-50),q=second.slice(-50);
     const errors=total.map((x,i)=>Math.abs(x-p[i]-q[i]));
     const scale=total.map((x,i)=>Math.max(Math.abs(x),Math.abs(p[i]),Math.abs(q[i])));
     const limit=scale.map(value=>1e-7+1e-5*value);
     const worst=errors.reduce((k,x,i)=>x/limit[i]>errors[k]/limit[k]?i:k,0);
     const step=s.first+worst;
     const dt=x=>mean(x.slice(25))-mean(x.slice(0,25));
     const ok=errors[worst]<=limit[worst];
     rows.push({axis,ok,maxAbsError:Math.max(...errors),worstRelativeStep:step,pressureMean:mean(p),frictionMean:mean(q),
       pressureDrift:s.n===50?dt(p):null,frictionDrift:s.n===50?dt(q):null});
     if(!ok){
       add('COMPONENT_CLOSURE','fail',axis+T(' differs from pressure plus shear',' 与压差、摩擦分项之和不一致'),
         T('The total and component curves cannot be used together until their definitions agree.','总量和分量不能一起用于贡献分析。'),
         [ev(axis,total[worst],stepName(step)),ev(axis+'p',p[worst],stepName(step)),ev(axis+'f',q[worst],stepName(step)),
          ev(T('Absolute closure error','加和绝对偏差'),errors[worst],stepName(step),limit[worst],'',src)],
         [hyp(T('Different force selections or sign conventions','选面或力轴正负号可能不一致'),T('The three signed terms fail the stepwise sum.','同一步的带符号分项无法还原总量。')),
          hyp(T('Inconsistent scale or unreported force terms','量纲基准不同或总量中含其他力项'),T('Reference area, dynamic pressure, included contributions and export precision all affect closure.','参考面积、动压、附加项和导出精度都会影响加和结果。'))],
         [T('Check the same faces, force axis, sign and coefficient denominator on all three reports.','核对三项的受力面、投影轴、符号和系数分母。'),
          T('Read the source values at this step, including any extra porous or momentum contributions.','回查这一迭代步的原始值，确认是否还含多孔阻力或动量项。')],
         T('Re-export synchronized series at full precision. Check every row of the same window.','按足够精度重新导出同步曲线，逐行重算同一窗口。'),{...tag,step,priority:5});
       continue;
     }
     if(s.count<L.min)continue;
     const P=dt(p),F=dt(q),net=dt(total),k=axis.toLowerCase(),limitDrift=L[k+'Drift'];
     if(P*F<0&&Math.abs(P)>limitDrift&&Math.abs(F)>limitDrift&&
        Math.abs(net)<=limitDrift&&span(total)<=L[k+'Range']){
       add('COMPONENT_CANCELLATION','warning',axis+T(' is steady because its components offset each other',' 总量平稳，两个分量反向变化'),
         T('The total conceals changes in the distribution of pressure and shear.','总量掩盖了压差与摩擦分量的重新分配。'),
         [ev('Δ'+axis+'p',P,at,null,'',src),ev('Δ'+axis+'f',F,at),ev('Δ'+axis,net,at),ev(T('Maximum closure error','最大加和偏差'),Math.max(...errors),at)],
         [hyp(T('Pressure and shear are redistributing','压力与剪切载荷正在重新分配'),T('Both component shifts exceed the total drift criterion with opposite signs, while their sum closes.','两项半窗增量方向相反，各自均大于总量漂移判据，且逐步加和闭合。')),
          hyp(T('A shared change of axis or grouping','共同的投影轴或受力分组变化'),T('A consistent total cannot by itself establish identical report definitions.','总量加和一致仍不能确认监视器定义始终相同。'))],
         [T('Verify coefficient definitions first. Inspect pressure and wall shear at the beginning and end of the window.','先核验系数定义，再比对窗口首尾的表压与壁面剪切。')],
         T('Check the signed component shifts in the following independent window.','在下一段不重叠窗口内分别确认分项漂移与符号。'),{...tag,priority:16});
     }
     // The attribution below is an arithmetic decomposition, not a cause of the flow.
     const issue=c.findings.find(x=>x.series===axis&&x.code==='LOAD_DRIFT');
     if(issue&&Math.abs(net)>limitDrift){
       issue.evidence.push(ev('Δ'+axis+'p',P,at,null,'',src),ev('Δ'+axis+'f',F,at),ev('Δ'+axis,net,at));
       const dominant=Math.abs(P)>Math.abs(F)?axis+'p':axis+'f';
       issue.causes.unshift(hyp(T('Check '+dominant+' first','优先复核 '+dominant),
         T('Its absolute half-window change is larger. The split closes within tolerance. This narrows the search, without identifying a physical cause.',
          '该分量的半窗变化绝对值较大，逐步加和在容差内。这只能缩小排查范围。')));
     }
   }
   if(v.CM){
     review.check(Array.isArray(v.CM)&&v.CM.length===a.values.length&&v.CM.every(z=>finite(z)&&Math.abs(z)<=1e60),'history');
     const cm=v.CM.slice(-50);
     rows.push({axis:'CM',mean:mean(cm),range:span(cm),drift:s.n===50?mean(cm.slice(25))-mean(cm.slice(0,25)):null,
       status:'no_limit'});
   }
   return rows;
 }
 function spatial(a,c){
   const {T,stepName,add,ev,hyp}=c,at=a.step!=null?stepName(a.step):T('Saved record','保存记录');
   if(finite(a.mass)&&a.mass>L.mass){
     const m=a.balance;
     const proof=[ev(T('Boundary imbalance','边界不平衡比'),a.mass,at,L.mass)];
     if(m)for(const [k,s]of [['inward',T('Total inflow','总流入量')],['outward',T('Total outflow','总流出量')],['net',T('Net outflow','净流出量')]]){
       if(finite(m[k]))proof.push(ev(s,m[k],at,null,'kg/s','balance.'+k));
     }
     add('MASS_IMBALANCE','fail',T('Net boundary flow exceeds the screening limit','边界净流量超限'),
       T('Flux-dependent quantities need review. The sampled boundary ratio alone cannot determine the complete mass balance.','依赖通量的结果需复查。仅凭边界净流量比不能判定完整控制体守恒。'),
       proof,[hyp(T('An omitted surface, sign or unit mismatch','边界遗漏、符号或单位差异'),
         T('The absolute net boundary flow exceeds the chosen fraction of the incoming flow.','净流量绝对值超过了总流入量的允许比例。')),
        hyp(T('Storage, sources or unresolved flow','储存、源项或未稳定流动'),T('The ratio does not include volume sources or accumulation.','边界比值未计入体源和域内质量变化率。'))],
       [T('List each exterior patch once, using a common outward sign. Check mass rate versus flux density.','采用统一外法向逐组核对外边界，检查质量流率与单位面积通量。'),
        T('Check periodic interfaces, sources and storage before attributing the deficit to convergence.','先核对周期接口、体源和储存项，再判断是否与收敛有关。')],
       T('Recompute the signed budget over the same region and time with documented source terms.','按同一区域、时刻和源项重新计算带符号的收支。'),
       {target:'mass',priority:12});
   }
   const p=a.pressure;
   if(!p||!p.above_gate)return;
   const map=p.spatial,src=p.kind||'face';
   const evidence=[ev('Cp '+T('maximum','最高值'),p.maximum,at,p.gate,'','pressure.maximum'),
      ev(T('Faces above gate','超过筛查线的面'),p.above_gate+' / '+p.faces,at),
      ev(T('Source face','原始面号'),p.face,at,null,'',src)];
   if(Number.isSafeInteger(p.owner))evidence.push(ev(T('Adjacent cell','所属体单元'),p.owner,at,null,'','volume_storage_zero_based'));
   if(map){
     if(map.regions!=null)evidence.push(ev(T('Patches connected by edges','共边连通片数'),map.regions,at),
       ev(T('Faces in peak patch','峰值所在片的面数'),map.size,at),
       ev(T('Above-gate area','超限面积占比'),map.fraction*100,at,null,'%'),
       ev(T('Largest patch','最大连通片面数'),map.largest,at));
     if(map.xyz)evidence.push(ev(T('Peak face centroid','峰值面形心'),map.xyz.map(v=>f(v)).join(', '),at,null,'m'));
     if(map.groupName)evidence.push(ev(T('Group and offset','面组和组内偏移量'),map.groupName+' / '+map.offset,at));
     if(finite(p.ownerCp))evidence.push(ev(T('Adjacent-cell Cp','所属单元 Cp'),p.ownerCp,at));
     if(finite(p.local?.deltaP0))evidence.push(ev('Δp₀',p.local.deltaP0,at,null,'Pa'),ev('ΔT₀',p.local.deltaT0,at,null,'K'));
     if(finite(p.local?.fluxRatio))evidence.push(ev(T('Local flux ratio','局部通量比'),p.local.fluxRatio,at));
   }
   const isolated=map?.size===1;
   const region=map?.size>1;
   const text=isolated?T('The peak Cp face is isolated by the gate','最高 Cp 面是孤立超限面'):
     region?T('The highest Cp lies in a connected patch','最高 Cp 位于连续超限区域'):T('Wall pressure exceeds its screening reference','壁面压力超过筛查参考');
   const local=hyp(T('Check the peak face and neighboring reconstruction','检查峰值面及邻近单元重构'),
       T('The maximum is above the reference. Compare face and adjacent-cell pressure and inspect local geometry.',
       '最大值高于参考线。核对面和邻接单元压力差，以及附近网格几何。'));
   const reference=hyp(T('Check the reference state and boundary setup','检查压力基准与边界设置'),
     T('Cp depends on reference pressure and dynamic pressure. The screening gate also depends on the assumed flow regime.',
       'Cp 受参考压力与动压影响，筛查线还依赖适用的来流假设。'));
   const ranked=isolated?[hyp(T('Localized face or cell reconstruction','局部面或邻接单元重构'),
     T('No selected face sharing an edge with the maximum crosses the same gate.','在选中面内，与峰值面共边的面都没有超过同一道筛查线。')),reference]:
     region?[hyp(T('A common effect over the patch','同一局部区域内的共同影响'),
       T(map.size+' above-gate faces are connected to the maximum. Check a shared stagnation region, boundary condition or reconstruction stencil.',
         map.size+' 个超限面与峰值面连成一片。复查共享的驻点区域、边界设定和重构范围。')),reference,local]:[reference,local];
   add('PRESSURE_PEAK','warning',text,
     T('Review local pressures before using peak loads. A Cp limit alone cannot establish numerical error or an energy source.',
       '峰值载荷用于判断前需复查局部压力。单靠 Cp 超限不能判定数值误差或能量来源。'),
     evidence,ranked,[
       isolated?T('Match the face and owner IDs, then compare its immediate neighbors before adjusting the scheme.','按原面号和体单元号定位，先比较一圈相邻面与单元。'):
       region?T('Inspect the full connected patch and its edge. Compare the common inlet reference and local velocity.','检查整片区域和边缘，核对共用来流基准及局部速度。'):
       T('Recover the original surface before deciding whether the peak is isolated.','先读取原始表面，确认高值是局部单面还是成片出现。'),
       T('Check gauge versus absolute pressure and recalculate Cp with the original dynamic pressure.','核对表压与绝对压力的换算，以原档动压重算 Cp。')],
     T('Compare the same physical location and selected area at another saved step. Change only one numerical setting in a controlled copy if needed.',
       '在另一保存步核对同一位置及面积。需要对照时，在受控副本中只改变一个数值设置。'),
     {target:'peak',priority:27,face:p.face,pattern:isolated?'isolated':region?'connected':'unresolved'});
 }
 function archiveIssues(a,s,c,facts){
   const {T,stepName,ev,hyp,add}=c;
   const label=a.step!=null?stepName(a.step):T('Saved state','保存状态');
   const fact=(label,value)=>facts.push({label,value:String(value)});
   const indexName=z=>z.kind==='local_zero_based'?T('Local face index','局部面序号'):T('Original face','原始面号');
   const g=a.ref;
   if(a.partialWall){
     add('WALL_PARTIAL','missing',T('Pressure-only surface. Reconstructed Cp.','保留了原面表压，Cp 已按基准复算'),
       T('Cp was derived from recorded pressure, gauge offset and dynamic pressure. No direct load density or owner cell was recovered.',
         'Cp 来自原始表压、参考表压及动压，不能据此补造载荷面密度或所属体单元。'),
       [ev(T('Reference pressure','参考表压'),a.ref.pressure-a.ref.offset,label,null,'Pa'),ev('q',a.ref.q,label,null,'Pa')],
       [],[T('Retain the pressure cut. Reopen the original archive when resources allow to check direct force fields.',
         '保留已有压力场。资源允许时重新导入原档，核对完整的力轴投影字段。')],
       T('Compare the derived Cp at the same original face with the new export.','在同一原面逐项核对复算 Cp 和新读档。'),{priority:28,target:'peak'});
   }
   if(g){
     fact(T('Force reference','受力参考量'),f(g.area)+' m²  ·  q = '+f(g.q)+' Pa');
     fact(T('Free stream','来流'),f(g.speed)+' m/s  ·  '+f(g.rho)+' kg/m³');
   }
   if(a.monitorProof){
     const m=a.monitorProof;
     fact(T('Residual inventory','方程残差清单'),m.confirmed?
       T(m.equations.length+' raw histories cross-checked',m.equations.length+' 条曲线已用原始值和因子核对'):T('Incomplete','不完整'));
     if(!m.confirmed){
       add('RESIDUAL_SCOPE','missing',T('The equation inventory is incomplete','启用方程或原始曲线未完全核对'),
         T('The displayed window can only characterize the supplied columns.','当前窗口只代表已提供的残差列。'),
         [ev(T('Missing identifiers','缺少的标识'),m.missing.join(', '),label)],[],
         [T('Recover the active equation list and each original series with its normalization factor.','补齐启用方程清单、原始监视器及归一化因子。')],
         T('Check the original value divided by its factor at every retained step.','逐步复算原始监视值与因子的比值。'),{target:'eq',priority:15});
     }
   }
   if(a.stopping?.used){
     fact(T('Native stopping monitors satisfied','已满足的原生停止监视器'),a.stopping.met+' / '+a.stopping.used);
     if(a.stopping.used===a.stopping.met&&s?.res==='fail'){
       add('STOPPING_MISMATCH','warning',T('Solver stopping conditions and equation limits disagree','原生停止条件满足，方程筛查仍未通过'),
         T('A stored stop flag cannot replace the equation check. Both outcomes are retained.','存档停止标志与方程筛查分开记录，不能互相替代。'),
         [ev(T('Stopping monitors met','停止条件满足数'),a.stopping.met+' / '+a.stopping.used,label),
          ev(T('Residual peaks above the limit','残差峰值超限数'),s.failed+' / '+s.residuals.length,label)],
         [hyp(T('Different monitored quantities','停止条件使用了不同监视量'),T('The stop flags belong to the stored monitor set. This screen uses normalized equations.','停止标志来自原监视器集合，当前检查使用归一化方程残差。')),
          hyp(T('Different window or normalization','窗口或归一化定义不同'),T('The peak over 50 consecutive steps may differ from a mean or asymptotic stop test.','连续 50 步峰值与均值或渐近停止判据可能给出不同结果。'))],
         [T('Read the stopping criterion type, active monitors, normalization and sample count at this saved step.','逐一核实本步的停止准则类型、监视量、归一化和样本数。')],
         T('Reproduce each definition on its own window and retain both conclusions.','按各自的窗口重算每套条件，分别给出结论。'),{target:'eq',priority:11});
     }
   }
   for(const k of a.invalidFields||[]){
     const positive=['temperature','p_abs','density'].includes(k.name);
     const unit={temperature:'K',p_abs:'Pa',density:'kg/m³',speed:'m/s'}[k.name]||'1';
     const where=k.kind==='wall'?T('Face ','面 '):T('Cell ','单元 ');
     add('FIELD_DOMAIN','fail',T('Invalid physical range for ','物理量超出取值范围 · ')+k.name,
       T('Do not use results derived from this field until its units and sign are confirmed.','核实单位和符号前，暂缓使用由该场计算的量。'),
       [ev(k.name,k.min,where+k.minId,positive?'> 0':'≥ 0',unit,k.idKind)],
       [hyp(T('A unit or reference mismatch','单位或参考零点错误'),T('The stated field type is inconsistent with its minimum.','最小值与字段声明的物理含义不符。')),
        hyp(T('A solver bound or divergence event','求解限幅或失稳'),T('If the definition is confirmed, inspect the saved state at this element.','若字段定义已确认，需要回查该单元的保存状态。'))],
       [T('Verify units and absolute versus gauge definitions. Inspect this value, its neighbors and the same step in the log.','先核实单位及绝对量与相对量，再查此处、邻格和同一步日志。')],
       T('Confirm the minimum across the full selected field after checking the source.','核实来源后重新检查整个选定场的最小值。'),
       {target:'field',map:k.kind,field:k.name,index:k.minIndex,priority:1});
   }
   const t=a.thermal;
   if(t&&g){
     fact(T('Wall static temperature peak','壁面静温峰值'),f(t.max)+' K · '+t.face);
     if(t.over>0){
       const values=[ev(T('Maximum wall static temperature','最高壁面静温'),t.max,label,t.gate,'K','temperature'),
         ev(T('Free-stream total temperature','来流总温'),t.reference,label,null,'K'),
         ev(T('Excess above free-stream total','高出来流总温'),t.max-t.reference,label,null,'K'),
         ev('γ',g.gamma,label),ev('Ma',g.mach,label),ev(indexName(t),t.face,t.groupName,null,'',t.kind),
         ev(T('Face center','面形心'),t.xyz.map(f).join(', '),label,null,'m'),
         ev(T('Above reference screen','超过筛查线的面'),t.over+' / '+t.faces,label),ev(T('Area share','面积占比'),t.fraction*100,label,null,'%')];
       if(t.size)values.push(ev(T('Faces connected to peak','峰值所在片的面数'),t.size,label));
       if(finite(t.cutOffset))values.push(ev(T('Peak to current plane','热峰到当前截面距离'),t.cutOffset,label,null,'m'),
          ev(T('Maximum on current cut','当前截面最高静温'),t.cutMax,label,null,'K'));
       add('WALL_HOTSPOT','warning',T('Wall static temperature exceeds the inlet total-temperature screen','局部壁面静温超过来流总温筛查线'),
         T('The peak warrants a heat-transfer review. It cannot establish an energy error without wall heat flux, work and source terms.',
           '局部高温可能影响热载荷。未核对壁面热通量、外功和源项前，无法认定能量不守恒。'),
         values,[hyp(T('Heat addition or a specified hot wall','存在加热、给定壁温或其他能量输入'),
           T('The screening reference assumes a calorically perfect gas with adiabatic flow and no added work. Verify those assumptions first.',
             '参考线采用定比热理想气体、绝热且无外加功的假设，需先核实这些前提。')),
           hyp(T('Local reconstruction or incomplete iteration','局部重构或迭代未充分收敛'),
             T(t.over+' faces exceed 1.01 times inlet total temperature. Check the affected area before extrapolating.',
               t.over+' 个面高于来流总温的 1.01 倍，需在局部复查，不能外推全场。'))],
         [T('Check the temperature definition, wall thermal condition and energy sources.','先确认静温与总温定义、壁面热条件和能量源项。'),
          T('Inspect face '+t.face+' and the cut through Y = '+f(t.xyz[1])+' m. Check nearby cells and solver clipping at this step.',
            '定位面 '+t.face+'，在 Y = '+f(t.xyz[1])+' m 取面。检查邻近单元和同一步的限幅记录。')],
         T('On an equivalent thermal setup, compare the local peak, affected area and signed energy balance at another saved step.',
           '保持热边界一致，比较另一保存步的峰值、超限面积及带符号能量收支。'),
         {target:'field',map:'wall',field:'temperature',index:t.index,face:t.face,priority:8,cut:{axis:'y',coord:t.xyz[1]}});
     }
   }
   const y=a.wallY;
   if(y){
     fact(T('Wall y⁺ · area mean / maximum','壁面 y⁺ · 面积均值 / 最大值'),f(y.areaMean)+' / '+f(y.maximum));
     if(y.areaMean>0&&y.maximum>10*y.areaMean){
       add('WALL_Y_SPREAD','warning',T('Area-mean y⁺ hides a local contrast','面积平均 y⁺ 掩盖局部差异'),
         T('The mean cannot establish wall-model compatibility. The contrast rule only selects a location to inspect.',
           '仅靠均值不能确认壁面模型适用性。此项对比仅用于定位。'),
         [ev(T('Area-weighted y⁺','面积加权 y⁺'),y.areaMean,label),ev(T('Maximum y⁺','最大 y⁺'),y.maximum,T('Face ','面 ')+y.face),
          ev(T('Max / mean','最大值与均值比'),y.maximum/y.areaMean,label,'> 10'),ev(T('Group and offset','面组与偏移量'),y.groupName+' / '+y.offset,label)],
         [hyp(T('Localized wall-distance or layer variation','局部壁距或首层变化'),T('The maximum is more than ten times the mean on the selected surfaces.','在所选受力面上，最大值超过均值十倍。')),
          hyp(T('A local change of wall stress or viscosity','壁面应力或黏度局部变化'),T('At constant spacing, friction velocity and local viscosity can still change y⁺.','即使间距不变，摩擦速度和局部黏度仍能改变 y⁺。'))],
         [T('Compare first-cell distances, shear and viscosity near the indicated face. Verify the wall treatment and its own target range.','比对该面附近的首层壁距、剪切和黏度，核实实际近壁处理及其目标范围。')],
         T('Report area fractions in the model-specific target band on each wall group.','按各壁面组复查落在模型目标区间内的面积比例。'),
         {target:'field',map:'wall',index:y.index,field:'yplus',face:y.face,priority:31});
     }
   }else if(a.checks?.yplus==='MISSING'){
     add('NO_YPLUS','missing',T('No verified wall y⁺','缺少核实过的壁面 y⁺'),
       T('First-layer suitability cannot be evaluated.','暂时无法判断首层是否适合当前近壁处理。'),[ev(T('Wall y⁺','壁面 y⁺'),T('Unavailable','缺失'),label)],[],
       [T('Export wall y⁺ on the actual force surfaces with IDs, areas and the selected wall model.','导出真实受力面的 y⁺、面号、面积和近壁模型。')],
       T('Check the bound surfaces and the area within the model-specific target.','核对选面，并按该模型的目标区间复查有效面积。'),{priority:41});
   }
   if(a.taps){
     const q=a.taps;
     fact(T('Uniquely mapped taps','唯一配对测孔'),q.pairs+' / '+q.total);
     if(q.pairs<q.total)add('TAP_COVERAGE','missing',T('Pressure-tap coverage is incomplete','测压孔没有全部配对'),
       T('The stated error covers the matched subset only.','报告的误差只适用于成功配对的子集。'),
       [ev(T('Matched / measured','配对 / 实测'),q.pairs+' / '+q.total,label),ev('Cp RMSE',q.rmse,label,null,'','m6_face_rmse')],[],
       [T('Check each station, side, chord coordinate and unique intersection. Preserve unmatched taps.','逐站核对上下表面、弦向坐标和唯一交点，保留未配测孔。')],
       T('Recompute error on the same matched IDs. List any change of coverage separately.','按相同测孔集合重算误差，单列覆盖范围变化。'),{priority:31,target:'ref'});
   }
   if(a.tunnel){
     const r=a.tunnel;
     if(Math.abs(r.deltaCl)>L.clRange){
       const values=[ev(T('Test point','试验点号'),r.point,label),ev('ΔCL',r.deltaCl,label),ev('ΔCD',r.deltaCounts,label,null,'counts')];
       if(r.match)values.push(ev(T('Reference CL bracket','升力系数插值点号'),r.match.first+' – '+r.match.last,label),
         ev(T('Interpolated α','插值迎角'),r.match.alpha,label,null,'°'),ev(T('Interpolated Ma','插值马赫数'),r.match.mach,label),
         ev(T('Remaining ΔCD at matched CL','匹配 CL 后的 ΔCD'),r.deltaMatched,label,null,'counts'));
       add('LIFT_MISMATCH','warning',T('The same angle does not give the same CL','同迎角的升力系数不同'),
         T('The direct drag gap includes a change of lift level. A matched-CL interpolation also changes the comparison angle and Mach number.',
           '直接阻力差包含升力水平变化。按 CL 插值时，比较的迎角和马赫数又会改变。'),
         values,[hyp(T('Different positions on the lift curve','升力曲线上的比较位置不同'),
           T('The measured and computed CL at the matched angle differ by '+f(r.deltaCl)+'.',
             '同迎角下 CFD 减实测的 ΔCL 为 '+f(r.deltaCl)+'。')),
           hyp(T('Different test and simulation conditions','试验与模拟条件可能不等效'),
             T('Mach and angle alone cannot establish transition, deformation, support or reference equivalence.',
               '马赫数和迎角不能单独证明转捩、变形、支撑及参考量等效。'))],
         [T('Verify force axes, geometry and the same test correction convention. Separate same-angle from matched-CL differences.','先核对力轴、几何和试验修正口径，分列同迎角和匹配 CL 的差值。')],
         T('Use a matched run with known uncertainty. Never treat a reference-curve shift as an improved prediction.',
           '用有不确定度说明的匹配工况复查。风洞曲线取值点移动不能证明模拟精度提高。'),
         {target:'ref',priority:24});
     }
   }
 }

 function replayChecks(a,r,c,fact){
   const {T,ev,hyp,add,stepName,windowName}=c;
   if(r.raw?.length)fact(T('Residuals with unverified scaling','归一化待核的残差曲线'),r.raw.length);
   const tap=r.sectionTaps;
   if(tap){
     const worst=tap.sides.map(x=>x.worst).sort((x,y)=>Math.abs(y.delta)-Math.abs(x.delta))[0];
     const side=k=>k==='upper'?T('Upper','上表面'):T('Lower','下表面');
     const at=side(worst.side)+' · x/c = '+f(worst.u);
     fact(T('Paired taps / listed','已匹配测孔 / 总数'),tap.pairs+' / '+tap.total);
     const proof=[ev(T('Matched taps','匹配测孔'),tap.pairs+' / '+tap.total,'taps.csv'),ev(T('Tap-weighted Cp RMSE','测孔等权 Cp 均方根误差'),tap.rmse),
       ...tap.sides.map(v=>ev(side(v.side)+' · Cp RMSE',v.rmse,v.n+T(' taps',' 孔'))),
       ev(T('Largest signed error by magnitude','绝对偏差最大处的有符号差'),worst.delta,at),
       ev(T('Linear interpolation','线性插值'),worst.cp,at,null,'','edges.csv / wall.csv'),
       ev(T('Measured Cp','实测 Cp'),worst.y,at,null,'','taps.csv'),
       ev(T('Bracketing x/c','插值区间 x/c'),f(worst.x0)+' – '+f(worst.x1),at)];
     add('SECTION_CP_COMPARISON','missing',T('Check the test conditions before using the Cp difference','先核实实验条件，再解释翼型 Cp 偏差'),
       T('Each side is interpolated separately, without extrapolation. Matched positions alone cannot establish test equivalence.',
         '上下表面分别插值，未外插。测孔位置的匹配无法确认实验条件等效。'),
       proof,[],[T('Check the largest difference at ','先查偏差最大的位置 ')+at+T('. Verify tap position, side and pressure reference.','，核对孔位、上下表面和压力基准。'),
         T('Verify Mach, incidence, Reynolds number, wind-tunnel corrections, transition and experimental uncertainty.','核对马赫数、攻角、雷诺数、风洞修正、转捩与实验不确定度。')],
       T('Repeat the paired comparison on the same tap subset and report coverage and uncertainty.','使用相同的测孔子集复算，同时给出覆盖率和不确定度。'),{target:'ref',priority:28});
   }
   const v=a.values;
   if(!v)return;
   const saved=v.findIndex(row=>row[0]===r.saved);
   if(saved>=49&&saved<v.length-1&&saved+1<L.min){
     const sub=v.slice(saved-49,saved+1),at=windowName(sub[0][0],r.saved),proof=[];
     const shifts=[];
     for(const [name,j]of [['CL',1],['CD',2],['CM',3]]){
       const values=j===3?a.components?.CM?.slice(saved-49,saved+1):sub.map(t=>t[j]);
       if(!values)continue;
       const delta=mean(values.slice(25))-mean(values.slice(0,25)),range=span(values);
       const k=name.toLowerCase();
       if(j<3&&(Math.abs(delta)>L[k+'Drift']||range>L[k+'Range']))shifts.push(name);
       proof.push(ev(name+' '+T('range','极差'),range,at),ev('Δ'+name+' · '+T('last 25 minus first 25','后 25 步均值减前 25 步均值'),delta,at));
       if(j===3){
         const max=Math.max(...values),i=values.indexOf(max);
         if(i>0&&i<49)proof.push(ev('CM '+T('maximum','最大值'),max,stepName(sub[i][0])),
           ev('CM '+T('at saved step','保存步值'),values.at(-1),stepName(r.saved)));
       }
     }
     if(shifts.length)add('SAVED_LOAD_VARIATION','warning',T('The saved window already shows variation in ','保存步之前已出现明显变化的系数为 ')+shifts.join(' / '),
       T('The short history cannot qualify stability. A signed half-window change need not be monotone. There is no CM limit. No log-only steps are included.',
         '短记录不能完成稳定性判定。半窗差的正负不代表单调变化，CM 未设阈值。本项剔除了只写入日志的尾段。'),proof,
       [hyp(T('The saved loads may still be evolving','保存时载荷可能仍在调整'),T('The last 50 saved-step samples already exceed a paired-load range or change guide.','截至保存步的 50 个样本已有极差或半窗差越过载荷提示线。')),
        hyp(T('Restart or monitor definition change','续算或监视器定义变更'),T('This segment alone does not establish continuity with earlier iterations.','当前记录不足以确认与之前迭代段口径一致。'))],
       [T('Check report axes, reference quantities and the earlier history ending at the saved step.','固定报告力轴与参考量，补查截至保存步的前段历史。'),
        T('Compare CM extrema and endpoint values before interpreting its direction.','先核对 CM 极值与端点，再解释变化方向。')],
       T('Obtain at least 150 consecutive saved-state monitor steps and repeat the 50-step check.','补足截至保存步的至少 150 个连续样本，重新检查末 50 步。'),
       {priority:13,target:'loads',step:r.saved,series:shifts[0],windowEnd:r.saved,windowSize:50});
   }
   for(const x of r.longShifts||[]){
     if(Math.abs(x.pct)<=1)continue;
     const name=x.key.toUpperCase(),end=v.at(-1)[0],at=windowName(end-199,end);
     const proof=[ev(T('Earlier 100-step mean','前百步均值'),x.left,windowName(end-199,end-100)),
       ev(T('Later 100-step mean','后百步均值'),x.right,windowName(end-99,end)),
       ev(T('Signed change','有符号变化率'),x.pct,at,'±1','%','history.csv')];
     let primary;
     const p=a.components?.[name+'p']?.slice(-200),s=a.components?.[name+'f']?.slice(-200);
     if(p&&s&&v.slice(-200).every((row,i)=>{
       const total=row[name==='CL'?1:2];
       return Math.abs(total-p[i]-s[i])<=1e-7+1e-5*Math.max(Math.abs(p[i]),Math.abs(s[i]),Math.abs(total));
     })){
       const change=w=>mean(w.slice(100))-mean(w.slice(0,100)),P=change(p),F=change(s);
       proof.push(ev('Δ'+name+'p',P,at),ev('Δ'+name+'f',F,at));
       if(Math.abs(P)!==Math.abs(F))primary=name+(Math.abs(P)>Math.abs(F)?'p':'f');
     }
     add('LONG_WINDOW_SHIFT','warning',name+T(' changes between consecutive 100-step windows',' 在相邻百步窗口间发生变化'),
       T('The 1% guide describes a longer time scale than the final 50-step test. Their outcomes can differ.',
         '1% 是百步均值变化的提示线。末 50 步检查覆盖更短时段，两项结论可能不同。'),proof,
       [primary?hyp(T('Inspect ','优先查 ')+primary,T('It has the larger signed-term change in magnitude. The 200 rows close within tolerance.','该分项变化的绝对值较大，两个窗口内逐步加和均在容差内。')):
        hyp(T('Slow adjustment of the mean load','平均载荷仍在缓慢调整'),T('The longer-window change exceeds the guide.','较长时段均值的变化超过提示线。')),
        hyp(T('A restart or change of reference','重启或参考量变化'),T('Window means alone do not distinguish a jump in definition from a flow change.','只看两个均值无法区分定义突变和流场变化。'))],
       [T('Inspect all 200 steps and check the same surface group, signs, reference and operating point.','检查这 200 步的受力面分组、符号、参考量和工况是否一致。'),
        T('Compare component changes on the same two windows before changing solver controls.','先对同一对窗口比较分量增量，再考虑调整求解控制。')],
       T('Compare the next 100 steps with the current 100 and repeat the final 50-step screen separately.','用下一百步对照当前百步，另行复核末 50 步。'),
       {target:'loads',series:name,windowSize:200,priority:19});
   }
 }
 function savedSolver(a,c,facts){
   const {T,ev,hyp,add,stepName}=c;
   const fact=(label,value)=>facts.push({label,value:String(value)});
   const r=a.replay;
   const openAlerts=[
     [r?.stopMissing,'STAR.INTERRUPTED',T('Unverified end of the run','运行终点待查')],
     [r?.thermalMissing,'STAR.THERMAL',T('Missing temperature history for a reported thermal failure','温度保护失败记录缺少可用温度历史')],
     [a.foam?.linearMissing,'SOLVER.P_LIMIT',T('A pressure warning lacks a matching trace or controls','压力超差警告缺少配对曲线或控制参数')],
     [a.foam?.phi?.cellGap,'MASS.LOCAL',T('Local flux location or units could not be verified','局部通量单元号或单位未核实')],
     [a.foam?.fluxMissing,'MASS.BALANCE',T('A flow warning lacks matching rates or units','通量警告缺少对应流量或单位')]
   ];
   for(const [tripped,rule,title]of openAlerts)if(tripped){
     add('SOURCE_'+rule.replaceAll('.','_'),'missing',title,
       T('The source warning remains open. A new numerical check cannot be reconstructed from the remaining inputs.',
         '保留原告警，现有输入不足以独立复算该项。'),
       [ev(T('Archived rule','归档规则'),rule,'findings')],[],
       [T('Check the original log and the matching configuration or saved state. Preserve the missing columns and units on re-export.',
          '回查原始日志和同一工况的配置或存档。再次导出时补齐所需列和单位。')],
       T('Match each record to its own saved step and repeat this check.','按各自保存步配对后重做该检查。'),{target:'record',priority:12});
   }
   if(r){
     const v=r.temperature;
     replayChecks(a,r,c,fact);
     if(finite(r.saved)&&finite(r.logEnd)){
       fact(T('Saved / logged step','保存步 / 日志终点'),r.saved+' / '+r.logEnd);
       if(r.logEnd!==r.saved||r.interrupted&&!v?.stopped){
         const gap=r.logEnd-r.saved;
         add('CHECKPOINT_GAP',gap<0?'fail':'warning',
           gap>0?T(gap+' logged steps have no matching saved field','有 '+gap+' 个后续日志步没有对应保存场'):
              gap===0?T('No verified normal solver exit','未核实正常求解结束'):T('The archive extends beyond the log','存档步号晚于日志终点'),
           T('A log row is not sufficient to recover a flow field. Comparisons must identify the actual saved state.','日志行不能恢复流场，对照必须明确实际保存状态。'),
           [ev(T('Saved step','保存步'),r.saved,'saved_step'),ev(T('Last logged step','日志末步'),r.logEnd,'log_last'),
            ev(T('Step difference','步号差'),gap,T('Log minus save','日志减保存'))],
           [hyp(gap>0?T('A save interval or an interrupted write','写出间隔或写入中断'):T('Incomplete log segment','日志段不完整'),
             T('The last log and checkpoint do not establish a normal completed handoff.','末行与检查点不能共同证明本次正常完成。')),
            hyp(T('Mixed runs or an incomplete export','多次运行混用或导出缺段'),
             T('Verify that case identity and both endpoints belong to one uninterrupted source.','需证明两端来自同一运行，且工况标识一致。'))],
           [T('Check the source archive at the actual saved step. Inspect stop messages, archive times and the last complete monitor block.','按真实保存步重读原档，核对中断信息、写出时间与最后完整监视器块。')],
           T('Use a matching checkpoint and continuous log. Keep any log-only tail separate.','按配对的保存步与连续日志复核，单列只有日志的尾段。'),{target:'record',priority:7});
       }
     }
     if(v){
       fact(T('Peak recorded static temperature','记录的最高静温'),f(v.peak)+' K');
       const ref=v.baseline;
       if(v.stopped||v.peak>0&&ref>0&&v.peak>2*ref||v.low<=0){
         const values=[ev(T('Peak static temperature','最高静温'),v.peak,stepName(v.peakStep),null,'K','t_max'),
           ev(T('Lowest static temperature','最低静温'),v.low,stepName(v.lowStep),null,'K','t_min')];
         if(ref>0)values.push(ev(T('Free-stream static temperature','来流静温'),ref,'temperature',null,'K'),
            ev(T('Peak / free-stream','峰值与来流之比'),v.peak/ref,stepName(v.peakStep)));
         if(v.xyz)values.push(ev(T('Matched maximum in saved subset','保存子集中匹配的最高点'),v.xyz.map(f).join(', '),stepName(v.peakStep),null,'m','cloud.points'));
         if(v.clips>0)values.push(ev(T('Temperature limit messages','温度限幅记录'),v.clips,'temp_clip_count'));
         if(v.amg>0)values.push(ev('AMG',v.amg,v.amgSource||'amg_count'));
         if(v.firstCorrection!=null)values.push(ev(T('First correction label','首次修正记录'),v.firstCorrection,'first_correction'));
         if(v.cflPeak)values.push(ev(T('Largest sampled CFL','采样序列 CFL 最大值'),v.cflPeak[1],stepName(v.cflPeak[0]),null,'','cfl'));
         if(v.cell)values.push(ev(T('CGNS cell, 1-based','CGNS 单元，从 1 计数'),v.cell,'extremes.csv:'+v.cellRow));
         if(finite(v.localMach))values.push(ev(T('Local Mach','局部马赫数'),v.localMach,'extremes.csv:'+v.cellRow));
         if(v.clipping)values.push(ev(T('First clipping limit','首次限幅值'),v.clipping.limit,T('Before step ','在输出步之前 · ')+v.clipping.beforeStep,null,'K',v.clipping.source));
         if(v.amgEvent)values.push(ev('AMG · CFL',f(v.amgEvent.old)+' → '+f(v.amgEvent.updated),T('Before step ','在输出步之前 · ')+v.amgEvent.beforeStep,null,'',v.amgSource));
         if(v.control)values.push(ev(T('First run / control at same step','同一步原工况 / 对照静温峰值'),f(v.control.original)+' / '+f(v.control.other),stepName(v.control.step),null,'K'));
         const activity=v.clips>0||v.amg>0;
         const boundary=hyp(T('Temperature definition or energy input','温度定义或能量输入需要复查'),
            T('Inspect static versus total temperature, units, initial state, boundaries, wall heat and volume sources.','核对静温与总温、单位、初场、边界、壁面换热和体热源。'));
         const numerics=hyp(T('Numerical instability near the recorded maximum','峰值附近可能存在数值失稳'),
            activity?T('The same run includes limiter or AMG messages. They are evidence of numerical stress, not proof of a single cause.','同段存在限幅或 AMG 信息。它们提示数值异常，无法唯一归因。'):
              T('The extreme alone cannot distinguish a physical rise from failed local reconstruction.','仅靠极值无法区分实际升温与局部重构异常。'));
         if(v.amgEvent&&v.clipping&&v.clipping.beforeStep<v.amgEvent.beforeStep){
           numerics.reason=T('The first temperature clip was logged before the first AMG rejection. The rejection cannot explain the onset on its own.',
             '第一次温度限幅早于第一次 AMG 拒解，不能把更晚的拒解直接当作起因。');
         }
         add('THERMAL_EXCURSION',v.stopped||v.low<=0?'fail':'warning',
           v.stopped?T('A temperature safeguard stopped the run','温度保护已触发停算'):T('The temperature range needs review','温度范围需要复查'),
           T('Do not use the affected field to validate loads or temperature margins.','暂停用异常场判断气动力精度或温度裕度。'),
           values,activity?[numerics,boundary]:[boundary,numerics],
           [T('Locate the earliest correction and temperature limit messages. Match the peak with the saved region and local cells.','定位首个修正与限幅记录，按保存区域和单元查实峰值位置。'),
            T('Verify thermal conditions. Compare mesh quality, initialization and local pressure in that neighborhood.','核实热边界及能量来源，再查局部网格、初值和压力。'),
            T('If appropriate, vary only one numerical control in a copy. A lower CFL by itself cannot clear the temperature issue.','需要对照时，在副本仅改一项数值控制。降低 CFL 本身不能证明问题已解决。')],
           T('Compare the same step and region, extrema, limiter counts and energy budget after the change.','复核同一步同一区域的极值、限幅次数及能量收支。'),
           {target:'record',priority:2,step:v.peakStep});
       }
     }
   }
   if(!a.foam)return;
   const {mode,linear,phi,closed,badMesh,meshGap}=a.foam;
   fact(T('Time model','时间模型'),mode==='transient'?T('Transient','瞬态'):mode==='steady'?T('Steady','定常'):T('Not established','未核实'));
   if(mode==='transient')fact(T('Steady load window','定常载荷窗口'),T('Not applicable','不适用'));
   if(closed)fact(T('Throughflow ratio','进出相对差'),T('No external denominator confirmed','缺少可用的外通流分母'));
   const proof=a.foam.meshProof;
   if(badMesh&&proof?.metrics?.length){
     const evs=[ev('checkMesh',T('Failed','未通过'),proof.line)];
     for(const m of proof.metrics)evs.push(ev(m.key,m.value,m.source,null,m.unit));
     for(const item of proof.sets)evs.push(ev(item.group,item.count,'constant/polyMesh/sets'));
     const ar=proof.metrics.find(t=>t.key==='max_ar');
     const non=proof.metrics.find(t=>t.key==='nonorth');
     add('FOAM_ARCHIVE_MESH','fail',T('The saved mesh failed checkMesh','保存网格未通过 checkMesh'),
       T('Degraded cells or faces may affect local gradients. Confirm the association between this log and the mesh before using the result.',
         '异常单元或面可能影响局部梯度。使用结果前要核实日志对应的网格版本。'),
       evs,[hyp(T('Inspect the flagged cell and face sets','先查已标记的单元集和面集'),
         T('The failed log is accompanied by '+proof.sets.length+' nonempty diagnostic sets. Sets may overlap.',
           '失败日志同时有 '+proof.sets.length+' 个非空诊断集合，集合可能重叠。')),
         hyp(T('Check size transitions or local layer distortion','检查尺寸过渡或局部贴壁网格变形'),
         T('Maximum aspect ratio '+f(ar?.value)+', maximum non-orthogonality '+f(non?.value)+'°. The maxima alone do not identify the location or cause.',
         '最大长宽比 '+f(ar?.value)+'，最大非正交角 '+f(non?.value)+'°。仅凭极值不能确定位置和成因。'))],
       [T('Match the check options, cell count and topology to this case. Locate each written set in the original grid.','核实检查选项、单元数和网格版本，在原网格中分别定位写出的集合。'),
        T('Inspect layer termination and size growth near the flagged elements. Document expected anisotropy separately.',
          '查看异常区域的边界层终止方式及尺寸增长率，单独记录有设计依据的各向异性。')],
       T('Repeat the original mesh checks with identical options. Verify local changes separately from force stability.',
         '按原选项复查网格，用相同位置核对局部变化，另查载荷稳定性。'),{priority:3,target:'record'});
   }else if(badMesh||meshGap){
     add('FOAM_ARCHIVE_MESH',badMesh?'fail':'missing',badMesh?T('Archived mesh check reports a failure','归档网格检查存在失败'):T('Missing mesh verification','缺少网格验证'),
       T('The mesh basis is insufficient for accepting a field.','网格依据不足，不能据此验收场值。'),
       [ev('MESH.CHECK',badMesh?'FAIL':'INCOMPLETE','findings')],[],
       [T('Check the original log.checkMesh against the current topology. Import the raw log to locate individual checks.','核对当前拓扑和 log.checkMesh。可单独导入日志定位每项检查。')],
       T('After a mesh change, review a new log for that exact mesh.','若网格改变，用对应新网格的检查记录复查。'),{priority:badMesh?3:31,target:'record'});
   }
   if(a.foam.componentMismatch){
     const r=a.foam.componentMismatch;
     add('FOAM_FORCE_SPLIT','fail',T('A signed component sum disagrees with ','带符号的分项与总量不一致 · ')+r.axis,
       T('Pressure, friction and internal contributions cannot be interpreted as a consistent decomposition.','暂缓按压力、摩擦与内部作用解释总量。'),
       ['total','pressure','friction','internal'].map(k=>ev(k,r[k],'Time = '+r.label)),
       [hyp(T('Component mapping','分量对应关系'),T('A nonzero internal term or different selection can change the total.','非零内部项或选面不同均会影响总量。')),
        hyp(T('Output timing or precision','输出时序或精度'),T('The aligned label has a sum mismatch. The original table may be rounded.','在对齐的标签上出现差异，需核实原始输出精度。'))],
       [T('Check forceCoeffs columns and selected patches on the indicated label.','核对指定时标的 forceCoeffs 表头与选面。')],
       T('Repeat the four-term check on a full-precision export.','用足够精度重新导出并核对四项。'),{target:'record',priority:6});
   }
   if(a.foam.labelConflict){
      add('FOAM_TIME_MISMATCH','missing',T('Field and monitor endpoints differ','场与监视器终点不匹配'),
        T('The force sketch is withheld.','本次不合并显示力曲线。'),
        [ev('Field',a.foam.labelConflict.field),ev('Log',a.foam.labelConflict.log)],[],
        [T('Find records from the same end time.','核对相同时刻的记录。')],T('Check a single matching run segment.','在同一运行段复核。'),{target:'record',priority:8});
   }
   if(linear?.missed){
     const x=linear.worst;
     const at='Time = '+x.label,cap=linear.limited>0;
     add('FOAM_PRESSURE_TOLERANCE','warning',
       cap?T('Pressure solves hit the configured iteration limit before meeting tolerance','压力线性求解达到迭代上限仍未达到容差'):
        T('Pressure solve ended above the configured tolerance','压力线性求解结束值高于设定容差'),
       T('Pressure correction may be incomplete. The linear tolerance cannot establish physical convergence.','压力修正可能不足。线性容差不能证明物理收敛。'),
       [ev(T('Above tolerance','超出容差'),linear.missed+' / '+linear.count,'p_tolerance_fraction'),
        ev(T('Misses at the iteration cap','同时触及迭代上限'),linear.limited,'p_linear_iter'),
        ev(T('Initial residual','初始残差'),x.initial,at,null,'',linear.source),ev(T('Final residual','最终残差'),x.final,at,x.bound,'',linear.source),
        ev(T('Iterations','迭代次数'),x.iterations,at,linear.cap),ev('tolerance',linear.tolerance,'system/fvSolution'),
        ev('relTol',linear.relative,'system/fvSolution')],
       [hyp(cap?T('The configured cap may constrain the pressure correction','线性迭代上限可能过紧'):T('Check the effective solver block','检查实际生效的求解器条目'),
          cap?T('Missed tolerances and the configured cap occur together on '+linear.limited+' labels.','有 '+linear.limited+' 个时间标签同时超差并触及上限。'):
             T('The reported residuals did not meet the explicit settings. An override may be active.','打印残差未满足显式设置，需核对是否另有覆盖。')),
        hyp(T('Pressure system conditioning or boundary inconsistency','压力系统条件或边界设置异常'),
          T('Even more iterations may not help if the pressure reference, solver or mesh is unsuitable.','压力基准、求解器或网格不适用时，单纯提升迭代次数可能无效。'))],
       [T('Match the active p and pFinal dictionaries and verify max(tolerance, relTol × initial).','核对实际使用的 p 和 pFinal 字典，重算 max(tolerance, relTol × 初始值)。'),
        T('Check the same saved fluxes and boundary conditions. If appropriate, change only the cap in a copy.','检查同一步通量与边界，必要时仅在副本上改变迭代上限。')],
       T('Repeat the same step range and compare pressure misses and fluxes separately.','按相同步数分别复核压力超差与通量，不把线性达标当作守恒通过。'),{target:'record',priority:14});
   }
   if(phi){
     fact(T('Net flux over mean throughflow','净差相对进出均值'),f(phi.fraction));
     if(phi.fraction>L.mass){
       const evidence=[ev(T('Incoming','总流入'),phi.input,phi.location,null,phi.unit,'phi_in'),
         ev(T('Outgoing','总流出'),phi.output,phi.location,null,phi.unit,'phi_out'),
         ev(T('Absolute net / mean throughflow','净差绝对值 / 进出均值'),phi.fraction,phi.location,L.mass,'','phi_error')];
       if(Number.isSafeInteger(phi.cell)&&finite(phi.peak))evidence.push(ev(T('Peak absolute cell net','最大单元净通量绝对值'),phi.peak,T('Cell ','单元 ')+phi.cell,null,phi.unit));
       const pressure=linear?.limited>0;
       add('FOAM_FLUX_IMBALANCE',mode==='steady'?'fail':'warning',
         phi.unit==='m³/s'?T('Volume flux imbalance in the saved region','保存区域体积流量不平衡'):T('Mass flux imbalance in the saved region','保存区域质量流量不平衡'),
         T('This boundary screen excludes sources and storage. Local and global cancellation must be examined separately.',
           '此边界筛查未计入源项和储存项。局部偏差与全局抵消需分开复核。'),
         evidence,[hyp(pressure?T('Check pressure correction first','优先检查压力修正'):T('Check the boundary inventory','检查外边界清单'),
           pressure?T('Pressure tolerance misses at the cap coexist in the archive. Verify the log-to-field association.','归档中同时发现压力超差且触顶，需复核日志和场的对应关系。'):
             T('Signed inlet and outlet totals differ in the stored fluxes.','保存的入口与出口通量总量不一致。')),
          hyp(T('Check dimensionality, sources and storage','核实量纲、源项及储存项'),
           T('A volume flow need not be a mass flow. A transient budget also needs the storage term.','体积流量不一定等于质量流量，瞬态控制体还需要储存项。'))],
         [T('Match phi dimensions, patch normals, cyclic pairs and the exact time directory.','核对 phi 量纲、面组法向、周期配对及保存时刻。'),
          T('Reconcile the signed flux with density, storage and volume sources. Check the worst cell separately.','将通量与密度、储存及源项配平，单独查最差单元。')],
         T('Reintegrate the same boundaries and local cells at the same physical condition.','保持同一物理工况，重新积分相同外边界和局部单元。'),{target:'record',priority:13});
     }
   }
 }

 function finish(c,scope,base={}){
   const {T,findings}=c;
   const list=findings.map((r,i)=>({i,r})).sort((a,b)=>(a.r.priority??40)-(b.r.priority??40)||a.i-b.i).map(p=>p.r);
   const status=base.invalid?'invalid':list.some(d=>d.severity==='fail')?'fail':
     list.some(d=>d.severity==='warning')?'warning':list.some(d=>d.severity==='missing')?'missing':'limited';
   return {schema:'CFDLens.Diagnosis/1',version,policy,level:list.some(x=>x.level==='L3')?'L3':base.invalid?'L1':'L2',
     scope,status,designApproval:false,solverStarted:false,changesApplied:false,issues:list,
     disclaimer:T('Causes are hypotheses in inspection order. Check the evidence before changing inputs.',
       '原因按建议排查顺序排列，尚未证实。请核对证据后再调整输入。'),...base};
 }
 function invalid(err,lang='en'){
   const c=context(lang),{T,ev,add}=c;
   const reason=err?.message,detail=err?.detail;
   const keys={steps:'STEPS',header:'HEADER',number:'NUMBER',format:'FORMAT',history:'HISTORY',digest:'DIGEST',size:'LIMIT',wallMode:'WALL_MODE',length:'LENGTH',source:'SOURCE',mesh:'MESH',report:'REPORT',foamFormat:'LOG',foamLimit:'LIMIT',input:'READ',browser:'BROWSER',pair:'PAIR'};
   const code=Object.hasOwn(keys,reason)?keys[reason]:'UNREADABLE';
   const badStep=reason==='steps';
   const evidence=[];
   if(err?.line>0)evidence.push(ev(T('File line','原始行号'),err.line));
   if(err?.column>0)evidence.push(ev(T('Column','列号'),err.column));
   if(err?.field)evidence.push(ev(T('Field','字段'),String(err.field).slice(0,90)));
   if(finite(err?.prev))evidence.push(ev(T('Previous step','前一步'),err.prev));
   if(finite(err?.step))evidence.push(ev(T('Current step','当前步'),err.step));
   if(finite(err?.found))evidence.push(ev(reason==='format'?T('Number of fields','本行字段数'):T('Recorded value','记录值'),err.found,
     err.at!=null?T('Record ','记录位置 ')+err.at:'',finite(err.expected)?String(err.expected):null));
   evidence.push(ev(T('Input check','输入检查'),code));
   const titles={wallMode:T('Use geometric, tanh or unknown for the wall stretching law.','壁面增长模式仅识别 geometric、tanh 或 unknown。'),steps:detail==='repeat'?T('Duplicate iteration','存在重复迭代步'):detail==='restart'?T('Iteration order reversed or restarted','步号回退，可能存在重启段'):
      detail==='gap'?T('Iteration gap','迭代步号不连续'):T('Invalid iteration index','步号不是有效的非负整数'),
     number:T('Invalid or nonfinite value','数值非法、非有限或超出可读量级'),
     header:detail==='duplicate'?T('Duplicate column name','列名重复'):detail==='required'?T('Required columns are missing','缺少必要列'):T('Unsupported column definition','列定义不受支持'),
     length:T('Invalid history length','历史长度不符合要求'),format:T('Empty field or inconsistent row','存在空值或行宽不一致'),size:T('File or field exceeds the reader limit','超出文件或场的读取上限'),
     source:T('Saved source, region or step mismatch','存档来源、区域或步号不一致'),
     digest:T('Field bytes do not match the record','字段字节与记录摘要不一致'),mesh:T('Geometry and field do not agree','几何、拓扑或字段不一致'),
     pair:T('The stored grids do not match','网格配对失败'),history:T('The saved summary and source series disagree','摘要与原始曲线或物理定义不一致'),
     report:T('Unsupported or incomplete report','报告版本或内容不符合要求'),foamFormat:T('Unrecognized OpenFOAM log','无法识别 OpenFOAM 日志'),
     foamLimit:T('Log exceeds reader limits','日志超过读取上限'),browser:T('Required browser feature is unavailable','浏览器缺少必要接口')};
   const action=badStep?T('Identify restarts and sampling intervals. Export one uninterrupted series. Never fill missing steps by interpolation.',
     '核实重启段和输出频率，重导一个连续运行段，不要插值补行。'):['number','header','length','format'].includes(reason)?
     T('Check the header, column count, decimal format and missing values. Preserve the original export.','按行核对表头、列数、十进制格式和空值，保留原始导出。'):
     T('Recover an intact export from the same case and saved step. Check the source and reader limits.','从同一工况、同一保存步重新取得完整导出，并核实格式与读取上限。');
   add('INPUT_'+code,'fail',Object.hasOwn(titles,reason)?titles[reason]:T('Input could not be verified','无法核实输入'),
     T('No engineering diagnosis is issued for this input.','本次输入不生成工程诊断。'),evidence,[],[action],
     T('Check the original file and import a new copy.','回查原件，重新导入有效副本。'),{level:'L1',priority:0});
   return finish(c,T('Input validation','输入校验'),{invalid:true});
 }
 function wallReview(record,c,lang,settings){
   const engine=node?require('./wall-feedback.js'):root.CFDWallFeedback;
   const view=engine?.evaluate(record,settings);
   if(!view)return null;
   const {ev,T,hyp,add}=c;
   if(view.invalid)return {invalid:view.invalid};
   const summary=engine.summary(view),x=summary.selected;
   if(!x)return summary;
   const cfg=view.c,regular=x.solved.local,tr=x.trial,loc=x.name+' · '+T('Face ','面 ')+x.face;
   const details=[
     ev(T('Trial target Y⁺','试算目标 Y⁺'),cfg.target,T('Editable design input','可编辑设计输入')),
     ev(T('Screened faces','范围外面数'),summary.flagged+' / '+summary.count,T('Trial range ','试算区间 ')+cfg.lower+' – '+cfg.upper),
     ev(T('Wall Y⁺','壁面 Y⁺'),x.yplus,loc,null,'',summary.method==='owner_cells'?'ρowner · Ustar · WallDistance / μ':'Wall Y+')
   ];
   if(summary.areaFraction!=null)details.push(ev(T('Selected wall area outside band','范围外壁面面积占比'),100*summary.areaFraction,T('Selected walls','已选壁面'),null,'%'));
   if(x.owner!=null)details.push(ev(T('Owner cell','相邻体单元'),x.owner,loc));
   if(x.distance)details.push(ev(T('Stored wall distance','原档壁距'),x.distance*1000,loc,null,'mm','WallDistance'));
   if(x.patchCount)details.push(ev(T('Faces in connected patch','所在连通片面数'),x.patchCount,loc));
   if(regular){
     details.push(ev(T('Target centre distance','目标中心距'),regular.centre*1e6,loc,null,'μm'),
       ev(T('Pointwise full height','单点完整首层'),regular.h1*1e6,loc,null,'μm'));
     if(regular.ratio)details.push(ev(T('Effective / nominal centre distance','等效与名义中心距之比'),regular.ratio,loc));
     if(x.patchLimit)details.push(ev(T('Limiting face in patch','片内限制面'),x.patchLimit.face,x.name));
     if(tr?.N)details.push(ev(T('Trial first layer','试算完整首层'),tr.h1*1e6,x.name,null,'μm'),ev(T('Trial total','试算总厚度'),tr.H*1000,x.name,null,'mm'),
       ev(T('Minimum layer count','最少层数'),tr.N,x.name),ev(T('Adjacent ratio','相邻层增长率'),tr.r??T('N/A','不适用'),x.name,cfg.rMax));
   }
   const explanation=engine.describe(x,cfg,lang),acts=[explanation.action,...explanation.tasks];
   const causes=regular?[
     hyp(T('Local interruption, compression or stretching of the wall layers','局部铺层中断、压缩或拉伸'),
       x.geometry?.shape==='transition'?T('The saved owner has no verified opposite face. Inspect the actual stack locally.','相邻单元没有可核实的唯一对面，需检查该区的实际铺层。'):
       T('Y⁺ changes with the first distance even if global controls stay fixed.','即便全局控制固定，局部首个相邻单元的实际壁距仍可能改变。')),
     hyp(T('Wall shear or the definition of friction velocity','局部剪应力或摩擦速度的定义'),
       T('Check the local wall treatment and fluid properties before treating a scale difference as a mesh error.',
         '近壁处理和物性会影响尺度。需对照 Ustar、壁面剪应力与密度来源。'))
   ]:[];
   add('WALL_Y_REDESIGN',regular?'warning':'missing',regular?
     T('Local Y⁺ needs a wall-layer review','局部 Y⁺ 超出试算范围，已反算近壁尺寸'):
     T('Local Y⁺ needs matching inputs','局部 Y⁺ 超出试算范围，反算依据待补'),
     T('This adjustable band is a design scenario. Confirm the intended wall treatment. Applying the maximum to the whole surface can over-refine it.',
       '试算区间须与实际近壁模型匹配。把一个峰值应用于整组壁面可能造成过度加密。'),
     details,causes,acts.slice(0,-1),acts.at(-1),
     {level:regular?'L3':'L2',priority:regular?18:32,face:x.face,index:x.index,target:'feedback',map:'wall',field:'yplus'});
   return summary;
 }
 function historyScope(m,c,facts){
   const {T,ev,add}=c;
   const paired=m.state==='paired';
   const excluded=m.inventory.filter(x=>['excluded','representation_unverified','unpaired'].includes(x.status));
   const pairCount=T('Paired CL / CD steps','升阻力配对步数');
   const longest=T('Longest saved coefficient history read','已读系数历史最长步数');
   const unknown=T('Unknown','待核实');
   facts.push({label:pairCount,value:m.paired},{label:longest,value:m.maxSamples??unknown});
   const retry=T('Match the original SIM, active region, reference quantities, axes and iteration indices.',
     '用同一保存步核对 SIM、活动区域、参考量、受力方向及迭代索引。');
   if(paired){
     if(excluded.length){
       add('MONITOR_PARTIAL_EXCLUSION','warning',T('Other reports were kept out of the combined check','部分报告单独隔离，升阻力历史已保留'),
         T('Independent selections cannot be counted twice. The validated lift and drag window is still available.',
           '分区或不一致的报告不能混入总量。已核实的升阻力仍可用于末窗检查。'),
         [ev(pairCount,m.paired,c.windowName(m.start,m.end)),...excluded.map(x=>ev('#'+x.id+' '+x.name,x.reason))],[],
         [...new Set(excluded.map(x=>x.recovery))],retry,{priority:37,target:'record'});
     }
     return T('Steady STAR reports · synchronized saved histories','STAR 定常报告 · 已核实同一步号的保存历史');
   }
   const reasons={
     absent:['MONITOR_ABSENT',T('No saved coefficient history','未保存升阻力监视器历史'),
       T('No stored force samples were found. A field snapshot cannot establish convergence.','未找到可读取的系数样本，不能仅凭场快照判定收敛。')],
     excluded:['MONITOR_EXCLUDED',T('Saved monitor evidence was excluded','监视器记录存在，未通过核验'),
       T('The stored records cannot be used for this steady window.','现有记录未通过启用状态、参考量、方向或来源核对。')],
     representation_unverified:['MONITOR_REPRESENTATION_UNVERIFIED',T('Report representation not verified','报告网格表征未核实'),
       T('An unresolved mesh link cannot establish which cells or walls produced the loads.','报告与当前有效体网格、壁面的关联尚未建立，不能据此合并载荷。')],
     unpaired:['MONITOR_UNPAIRED',T('Lift and drag could not be paired','升阻力历史未配对'),
       T('Report scopes or iteration indices differ. No rows were interpolated or joined by position.','两条历史的作用范围或迭代索引不一致，未插值或按行强行拼接。')]
   };
   const [code,symptom,impact]=reasons[m.state]||reasons.excluded;
   add(code,'missing',symptom,impact,
     [ev(T('Reason','具体原因'),m.reason),ev(longest,m.maxSamples??unknown),ev(pairCount,m.paired),
      ...excluded.slice(0,8).map(x=>ev('#'+x.id+' '+x.name,x.reason,x.samples?c.windowName(x.start,x.end):''))],
     [],[m.recovery],retry,{priority:14,target:'record'});
   return T('STAR monitor inventory · steady window withheld','STAR 监视器清单 · 暂不判定定常窗口');
 }
 function diagnose(record,lang='en',settings){
   const a=record,c=context(lang),{T,ev,add}=c;
   const s=a.values?review.summarize(a):null;
   let scope=T('Steady external-flow screen on supplied monitors','基于所给监视器的定常外流初筛');
   let comp=[],facts=[];
   if(a.foamLog){
     const reader=node?require('./foam-log.js'):root.CFDFoamLog;
     const v=reader.diagnose(a.foamLog,lang);
     c.findings.push(...v.issues);facts=v.facts;scope=v.scope;
   }else{
     if(a.monitorHistory)scope=historyScope(a.monitorHistory,c,facts);
     if(s){
       monitorIssues(a,s,c);
       comp=components(a,s,c)||[];
     }else if(a.monitorHistory&&!a.meshOnly){
       // Already classified above. A failed gate does not imply an empty array.
     }else if(a.foam){
       scope=T('OpenFOAM saved case · explicit controls and boundary records','OpenFOAM 存档 · 显式设置与边界记录');
     }else if(a.wallTable){
       scope=T('User-supplied wall table · isolated rows, no surface topology','用户壁面表 · 逐面记录，不含面连接拓扑');
     }else if(a.meshOnly){
       scope=T('Archived STAR setup · solution checks unavailable','STAR 存档设置 · 暂无可核查的解场');
       add('MESH_SETUP_ONLY','missing',T('Mesh settings are available for design review','已提取网格设置，可进行前处理复核'),
         T('These are stored controls. Achieved thickness, convergence and Wall Y⁺ remain unverified.','当前证据为存档参数，实际生成厚度、收敛情况和求解后 Wall Y⁺ 均待核。'),
         [ev(T('Mesh operations','网格操作数量'),a.mesh.operations),ev(T('Recorded quantities','已提取项目数'),Object.keys(a.mesh.values).length)],[],
         [T('Open Mesh design and review units, the growth law and any local overrides.','打开网格设计，核实单位、增长模式和局部覆盖。')],
         T('Read the resulting mesh and saved wall field for comparison.','待有结果后，使用实际网格和求解壁面场进行对照。'),{priority:25});
     }else if(a.replay){
       scope=T('Saved solver evidence · no synchronized force window','求解过程记录 · 无同步载荷窗口');
     }else{
       scope=T('Saved field and available audit evidence','已保存场与现有检查证据');
       add('NO_MONITOR_WINDOW','missing',T('No paired steady monitor history','缺少成对的定常监视器历史'),
         T('A saved field alone does not establish convergence.','单个场快照不能确认收敛。'),
         [ev(T('Available paired steps','可用配对步数'),0)],[],
         [T('Check whether the run is transient before looking for a steady history.','先确认是否为物理瞬态，再决定是否需要定常历史。')],
         T('Match monitors to the same saved state and time definition.','核对监视器与保存时刻、时间定义。'),{priority:36});
     }
     if(a.replay)scope=T('Recorded solver package · no residual normalization assumed','求解记录包 · 不假定方程归一化方式');
     if(a.foam&&s)scope=T('OpenFOAM steady force records · linear residuals are separate','OpenFOAM 定常力系数 · 线性残差另查');
     if(a.archiveFailed&&!(a.replay?.temperature?.stopped&&a.archivedFailures?.length===1&&a.archivedFailures[0].rule==='STAR.THERMAL')){
       const rows=(a.archivedFailures||[]).slice(0,12).map(x=>ev(T('Source rule','源检查项'),x.rule,a.step!=null?c.stepName(a.step):''));
       add('SOURCE_FAILED','fail',T('The source contains a failed check','源报告包含失败项'),
         T('A passing monitor window cannot override the failure.','监视器窗口通过也无法覆盖源报告的失败项。'),
         rows.length?rows:[ev(T('Source status','源状态'),'FAIL')],[],
         [T('Inspect the failed source rules and original data before relying on the derived quantities.','回查源记录内的失败项与原始数据，核实影响范围。')],
         T('Repeat the failed checks on a matching export.','按同条件重新导出并复查失败项目。'),{priority:9,target:'record'});
     }
     spatial(a,c);
     archiveIssues(a,s,c,facts);
     savedSolver(a,c,facts);
     if(a.noFrame){
       add('NO_SAVED_SECTION','missing',T('The spatial section is unavailable','当前截面不可用，已保留其他证据'),
         T('Only separately supported records can be reviewed. No geometry preview or inferred field is used as a solved section.',
           '仅复核有独立证据的项目。几何预览或推算数值均不能代替该时刻的求解截面。'),
         [ev(T('Verified saved cuts','已核实截面'),0),ev(T('Volume entry available','体场目录可用'),a.noFrame.canRetry?T('Yes','是'):T('No','否'))],[],
         [a.noFrame.canRetry?T('Select Read section on the unchanged archive when sufficient memory is available.','在原档未变化且资源允许时，点击“重新取面”。'):
             T('Check field files and units at the desired time. Reopen the saved case to retry field registration.','检查所选时刻的场文件、单位和当前资源，重读原案以重新配对体场。')],
         T('Confirm the region, saved time and original cell IDs on the new cut.','在新截面上核对区域、时间和原始单元号。'),{target:'record',priority:35});
     }
     // An archived failure may only be covered by a current finding of
     // equal severity on the same observable. Keep any unmatched claim.
     const covered=k=>c.findings.some(issue=>{
       if(issue.severity!=='fail')return false;
       if(k==='equations'||k==='residual')return issue.target==='eq';
       if(k==='mass')return issue.code==='MASS_IMBALANCE';
       if(k==='pressure')return issue.code==='PRESSURE_PEAK';
       if(k==='cl'||k==='cl_window'||k==='cd'||k==='cd_window')
         return issue.target==='loads'&&issue.series===k.slice(0,2).toUpperCase();
       return k==='no_failure'&&issue.code==='SOURCE_FAILED';
     });
     const unresolved=[...new Set([...(a.failedChecks||[]),...(a.failedGates||[])])].filter(k=>!covered(k));
     const pressure=unresolved.includes('pressure')&&a.pressure?.above_gate>0;
     if(pressure){
       const reviewed=c.findings.find(x=>x.code==='PRESSURE_PEAK');
       if(reviewed){
         reviewed.evidence.push(ev(T('Recorded threshold check','原档范围检查'),'FAIL','pressure'));
         // The reference screen failed. The cause remains an open question.
         reviewed.severity='fail';unresolved.splice(unresolved.indexOf('pressure'),1);
       }
     }
     if(unresolved.length)add('ARCHIVE_CHECK_FAILED','fail',T('Additional failed engineering checks','其他工程检查未通过'),
       T('These failures are outside the monitor window check.','载荷或方程窗口无法覆盖下列失败项。'),
       unresolved.map(k=>ev(T('Check','检查项'),k)),[],[T('Read the archived method and supporting data.','核实对应的原始判据和证据。')],
       T('Re-evaluate each affected check before reuse.','使用前重新复核对应项目。'),{priority:8,target:'record'});
     if(a.probeIncomplete)add('PROFILE_UNVERIFIED','missing',T('The near-wall profile could not be verified','近壁测线未能完整核实'),
       T('Optional near-wall quantities are excluded from this diagnosis. The selected surface was checked separately.',
        '这条测线的附加数据不参与本次判断，受力面按单独的摘要核对。'),
       [ev(T('Profile status','测线状态'),T('Incomplete binding','绑定不完整'))],[],
       [T('Re-export the complete original record with a matching saved step, source and profile digest.','按同一存档、步号和测线摘要重新导出完整记录。')],
       T('Confirm the first-layer cell and pressure against the original face.','核对首层单元和对应原面压力。'),{priority:47,target:'peak'});
     const gaps=(a.unverifiedChecks||[]).filter(k=>!['reference','yplus'].includes(k)&&!(a.partialWall&&['fields','pressure'].includes(k)));
     if(gaps.length||a.recordIncomplete&&!c.findings.length){
       add('ARCHIVE_INCOMPLETE','missing',T('Source checks still need evidence','归档检查仍缺证据'),
          T('Available data can be reviewed separately. The full case remains unverified.','可分项复核已有数据，不能据此确认完整工况。'),
          gaps.length?gaps.map(k=>ev(T('Archived check','归档检查'),k)):[ev(T('Record state','原档状态'),'INCOMPLETE')],[],
          [T('Check the missing files, saved state and evidence for each listed item.','逐项核对缺失文件、保存状态和可用依据。')],
          T('Reopen a complete export of the same state.','从同一保存步导出完整材料后复核。'),{target:'record',priority:39});
     }else if(a.recordWarning&&!c.findings.length){
       add('ARCHIVE_WARNING','warning',T('The source has an unresolved warning','源报告仍有警告'),
          T('The same check was not independently reproduced.','此警告尚未得到独立复核。'),
          [ev(T('Record state','原档状态'),'WARNING')],[],
          [T('Inspect the source check in the original report.','查看原始报告的警告证据。')],
          T('Repeat the flagged check with matched source data.','使用同一数据源复查警告项。'),{level:'L2',target:'record',priority:39});
     }
     if((a.matched===false||a.checks?.reference==='MISSING')&&!a.taps&&!a.tunnel){
       add('REFERENCE_MISSING','missing',T('No matched reference established','缺少同条件对照证据'),
         T('The checks cannot bound the error in a physical prediction.','无法据此给出物理预测误差界限。'),
         [ev(T('Matched reference','已配对参考'),T('Unverified','未核实'))],[],
         [T('Match geometry, Mach, Reynolds number, transition, force axes and reference area before comparing pressure taps or loads.',
           '在比较测孔或载荷前核对几何、马赫数、雷诺数、转捩、力轴和参考面积。')],
         T('Record the test point, uncertainty and correspondence for each observable.','逐项记录试验点、测量不确定度及变量对应。'),{priority:55,target:'ref'});
     }
   }
   const feedback=wallReview(a,c,lang,settings);
   return finish(c,scope,{facts,components:comp,window:s?{first:s.first,last:s.end,count:s.n}:null,
     ...(a.monitorHistory?{monitorHistory:a.monitorHistory}:{}),...(feedback?{wallFeedback:feedback}:{})});
 }
 const api=Object.freeze({diagnose,invalid,version,policy});
 if(node)module.exports=api;else root.CFDDiagnostics=api;
})(globalThis);
