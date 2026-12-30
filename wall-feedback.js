/* Local wall resolution feedback. Only scalar evidence attached to one saved
 * face can set its length scale. Never divide a global prism setting by Y+.
 * SI inputs. See WALL-FEEDBACK.md for definitions and supported sources. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const M=node?require('./mesh.js'):root.CFDMesh;
 const O=node?require('./observations.js'):root.CFDObservations;
 const pos=x=>Number.isFinite(x)&&x>0&&x<1e60;
 const idx=x=>Number.isSafeInteger(x)&&x>=0;
 const nonneg=x=>x===0||pos(x);
 const close=(a,b,rtol=1e-6,atol=1e-13)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=atol+rtol*Math.max(Math.abs(a),Math.abs(b));
 const defaults=Object.freeze({target:1,lower:0,upper:1.2,fraction:.5,rMax:1.2,spread:2,H:null,geometric:false});
 const version='CFDLens.WallFeedback/1',revision='0.4.0';
 const label=n=>Number.isFinite(n)?Number(n.toPrecision(8)).toString():'—';
 const positiveKeys=['distance','localH1','localFraction','rho','mu','tau','ownerRho','ustar','ownerMu','H','nominal'];
 const tr=lang=>lang==='en'?(en,zh)=>en:(en,zh)=>zh;
 function options(input={}){
   const config={...defaults};
   for(const k of Object.keys(defaults))if(input[k]!==undefined)config[k]=input[k];
   if(input.target!==undefined&&input.upper===undefined)config.upper=config.target*1.2;
   return config;
 }
 function invalid(c){
   if(!pos(c.target))return 'TARGET';
   if(!pos(c.fraction)||c.fraction>=1)return 'FRACTION';
   if(!pos(c.rMax)||c.rMax<1)return 'RATE';
   if(!nonneg(c.lower)||!pos(c.upper)||c.upper<c.target||c.lower>c.target||c.lower>=c.upper)return 'BAND';
   if(!pos(c.spread)||c.spread<=1)return 'SPREAD';
   if(c.H!=null&&!pos(c.H))return 'TOTAL';
   if(typeof c.geometric!=='boolean')return 'MODE';
   return null;
 }
 function classify(y,c){
   if(!nonneg(y))return 'missing';
   if(y>c.upper)return 'high';
   if(y<c.lower)return 'low';
   return 'within';
 }
 function design(h1,H,mode,c){
   if(!pos(h1))return {status:'missing',why:'SCALE'};
   if(mode!=='geometric'&&!c.geometric)return {status:'partial',why:mode==='tanh'?'TANH':'LAW',h1};
   if(!pos(H))return {status:'partial',why:'TOTAL',h1};
   const plan=M.prism({solve:'limit',model:'geometric',fraction:c.fraction,rMax:c.rMax,H,h1},'en',false);
   const v=plan.values;
   if(!plan.ok||!plan.complete||!pos(v.hn)||!idx(v.N))return {status:'infeasible',why:plan.issues[0]?.code||'NO_LAYERS',h1,H};
   if(v.N>1&&(!pos(v.r)||v.r>c.rMax+1e-12||!close(M.growth(h1,v.N,v.r),H,1e-8,0)))
     return {status:'infeasible',why:'CLOSURE',h1,H};
   return {status:'calculated',h1,H,N:v.N,r:v.r??null,hn:v.hn,previousH:v.previousH??0,ceilingH:v.ceilingH,
     recovered:v.sum,assumed:mode!=='geometric'};
 }
 function measure(input,c){
   const y=input.yplus;
   if(!pos(y))return {why:'YPLUS'};
   if(positiveKeys.some(k=>input[k]!=null&&!pos(input[k]))||input.localFraction>=1)return {why:'RANGE'};
   if(input.mixed)return {why:'MIXED'};
   if(input.badGeometry)return {why:'BINDING'};
   const {rho,mu,tau,distance,ownerRho,ustar,ownerMu,localH1,localFraction}=input;
   if(pos(distance)&&pos(localH1)&&pos(localFraction)&&!close(distance,localH1*localFraction,1e-5))
     return {why:'DISTANCE_CONFLICT'};
   const shearScale=pos(mu)&&pos(rho)&&pos(tau)?Math.sqrt(rho*tau)/mu:null;
   const archivedScale=pos(ownerRho)&&pos(ustar)&&pos(ownerMu)?ownerRho*ustar/ownerMu:null;
   let scale=null,basis=null;
   if(input.method==='owner_cells'&&pos(archivedScale)&&pos(distance)){
     if(!close(distance*archivedScale,y,1e-6,1e-10))return {why:'RECONSTRUCTION'};
     scale=archivedScale;basis='owner';
   }else if(pos(distance)){
     scale=y/distance;basis='distance';
   }else if(pos(localH1)&&pos(localFraction)&&localFraction<1){
     scale=y/(localH1*localFraction);basis='local_height';
   }else if(pos(shearScale)){
     scale=shearScale;basis='shear';
   }else return {why:'SCALE'};
   const centre=c.target/scale,h1=centre/c.fraction;
   if(!pos(scale)||!pos(centre)||!pos(h1))return {why:'RANGE'};
   const nominalCenter=pos(input.nominal)?input.nominal*c.fraction:null;
   const effective=y/scale,ratio=nominalCenter?effective/nominalCenter:null;
   const factors=pos(shearScale)?shearScale/scale:null;
   const cross=pos(factors)?Math.max(factors,1/factors):null;
   const geometry=input.geometry;
   const suspect=pos(ratio)&&(ratio>c.spread||ratio<1/c.spread);
   const disconnected=geometry?.shape==='transition'||geometry?.wall_contacts>1;
   const scaleConflict=cross>c.spread;
   return {basis,scale,centre,h1,effective,ratio,nominalCenter,scaleConflict,suspect:suspect||disconnected||scaleConflict,
     disconnected,shearHeight:pos(shearScale)?c.target/(shearScale*c.fraction):null,scaleRatio:cross,
     observedDistance:pos(distance)?distance:null,nominalPrediction:nominalCenter?nominalCenter*scale:null};
 }
 function solvePoint(x={},settings={}){
   const c=options(settings),bad=invalid(c);
   const reason=bad||positiveKeys.find(k=>x[k]!=null&&!pos(x[k]))||
     (x.localFraction>=1?'localFraction':x.yplus!=null&&!nonneg(x.yplus)?'YPLUS':null);
   if(reason)return {status:'invalid',why:reason,anomaly:'invalid',ok:false};
   const anomaly=classify(x.yplus,c);
   if(anomaly==='within')return {status:'clear',anomaly,ok:true};
   const local=measure(x,c);
   if(local.why)return {status:'missing',why:local.why,anomaly,ok:false};
   const H=c.H??x.H,plan=design(local.h1,H,x.mode,c);
   return {...plan,anomaly,local,ok:plan.status==='calculated',target:c.target,fraction:c.fraction,rMax:c.rMax};
 }
 // Build a single case source from verified array data. No file path, case
 // name or vehicle-specific surface rule participates in detection.
 const sources=new WeakMap(),cache=new WeakMap(),receipts=new WeakMap();
 function bind(record,grid,meta={}){
   if(!record||!grid?.f?.yplus||!Array.isArray(grid.groups)||!grid.groups.length)return null;
   const n=grid.ids?.length;
   if(!idx(n)||!n||grid.f.yplus.length!==n||!grid.f.yplus.every(nonneg))return null;
   let cursor=0;
   for(const [,start,count]of grid.groups){
     if(start!==cursor||!idx(count)||!count)return null;
     cursor+=count;
   }
   if(cursor!==n||grid.groups.length>160||grid.area&&(!grid.area.every(pos)||grid.area.length!==n))return null;
   const m=record.mesh,v=m?.values||{},val=k=>v[k]?.value;
   const source={token:Object.freeze({}),grid,n,meta,source:record.identity||record.fileDigest||record.maps?.wall?.hash||m?.source||null,
     step:record.step??null,digest:record.fieldDigest||record.maps?.wall?.hash||null,
     m,v,nominal:val('h1'),H:val('H'),N:val('N'),mode:val('mode')||'unknown',control:val('control'),
     model:meta.method||'stored',samples:new Map((meta.samples||[]).map(t=>[t.index,t]))};
   if(source.mode==='geometric'&&pos(source.H)&&idx(source.N)&&source.N>1){
     let ratio=val('r');
     if(source.control==='ratio'&&pos(val('ratio')))ratio=val('ratio')**(1/(source.N-1));
     if(!source.nominal&&pos(ratio)){
       const p=M.prism({solve:'h1',H:source.H,N:source.N,r:ratio},'en',false);
       if(p.ok)source.nominal=p.values.h1;
     }
     if(pos(source.nominal))source.r=M.findRatio(source.nominal,source.H,source.N);
   }
   sources.set(record,source);cache.delete(record);return source;
 }
 const sourceFor=record=>sources.get(record);
 function point(s,i,groupIndex){
   const g=s.grid,f=g.f,profile=s.meta.profile||{},sample=s.samples.get(i);
   const getter=k=>s.v[k]?.value;
   const fixed=s.m?.fixed;
   const desc=g.groups[groupIndex];
   const mult={source:s.source,step:s.step,index:i,face:g.ids[i],offset:i-desc[1],groupIndex,name:desc[0],yplus:f.yplus[i],
     nominal:s.nominal??null,H:f.H?.[i]??s.H??null,N:s.N??null,mode:f.mode?.[i]||s.mode,control:s.control??null,
     mu:f.mu?.[i]??getter('mu')??null,rho:f.density?.[i]??(fixed?getter('rho'):null),
     tau:f.shear?.[i]??null,temperature:f.temperature?.[i]??null,method:s.model,
     distance:profile.wall_distance_m?.[i]??sample?.wall_distance_m??f.wall_distance?.[i]??null,
     ustar:profile.ustar_m_s?.[i]??sample?.ustar_m_s??null,
     ownerRho:profile.owner_density_kg_m3?.[i]??sample?.owner_density_kg_m3??null,
     ownerMu:profile.mu_Pas?.[i]??sample?.mu_Pas??null,
     owner:profile.owner?.[i]??sample?.owner??null,
     localH1:f.local_height?.[i]??null,localFraction:f.local_fraction?.[i]??null,
     geometry:sample||null,area:g.area?.[i]??null};
   if(!pos(mult.mu)&&pos(mult.temperature)&&['muRef','TRef','S'].every(k=>pos(getter(k)))){
     mult.mu=M.sutherland(mult.temperature,{mu0:getter('muRef'),T0:getter('TRef'),S:getter('S')});mult.muModel='sutherland';
   }
   if(s.m?.notes?.some(k=>['conflicting_mu','conflicting_rho','conflicting_T','conflicting_muRef','conflicting_TRef','conflicting_S'].includes(k)))mult.mixed=true;
   if(s.meta.rejected)mult.badGeometry=true;
   return mult;
 }
 function location(s,x){
   if(s.grid.v&&s.grid.p&&O?.center)return O.center(s.grid.v,s.grid.p[x.index]);
   return null;
 }
 // Union faces only on a full common edge inside the same surface group.
 // Keep high and low regions separate. With no topology, only point values apply.
 function partitions(s,start,end,c,mask){
   const g=s.grid;
   if(!g.p||!g.v)return null;
   let count=0;
   for(let i=start;i<end;i++)if(mask[i])count+=g.p[i].length;
   if(count>350000)return null;
   const roots=new Int32Array(end-start);roots.fill(-1);
   const find=j=>{let k=j;while(roots[k]>=0)k=roots[k];while(k!==j){const m=roots[j];roots[j]=k;j=m}return k};
   const edgeMaps=[null,new Map(),new Map()];
   for(let i=start;i<end;i++){
     if(!mask[i])continue;
     const vertices=g.p[i],edges=edgeMaps[mask[i]];
     for(let k=0;k<vertices.length;k++){
       const a=vertices[k],b=vertices[(k+1)%vertices.length];
       const id=Math.min(a,b)*g.v.length+Math.max(a,b);
       const previous=edges.get(id);
       if(previous==null){edges.set(id,i-start);continue}
       let l=find(i-start),r=find(previous);if(l===r)continue;
       if(roots[r]<roots[l])[l,r]=[r,l];roots[l]+=roots[r];roots[r]=l;
     }
   }
   const labels=new Int32Array(roots.length);
   for(let i=0;i<roots.length;i++)if(mask[start+i])labels[i]=find(i);
   return labels;
 }
 function band(key,count=0){
   return {key,count,high:0,low:0,flagged:0,valid:0,area:0,flaggedArea:0,min:null,max:null,
     highIndex:null,lowIndex:null,strictHigh:null,strictLow:null};
 }
 function accumulate(b,i,y,mask,area,scale){
   if(b.min==null||y<b.min)b.min=y;
   if(b.max==null||y>b.max)b.max=y;
   if(pos(area))b.area+=area;
   if(mask===0)return;
   const high=mask===1,key=high?'high':'low';
   b.flagged++;b[key]++;if(pos(area))b.flaggedArea+=area;
   const peak=key+'Index',test=high?'maxHigh':'minLow';
   if(b[peak]==null||(high?y>b[test]:y<b[test])){b[peak]=i;b[test]=y}
   if(scale&&!scale.why){
     if(!b.minScale||b.minScale>scale.scale)b.minScale=scale.scale;
     if(!b.maxScale||b.maxScale<scale.scale)b.maxScale=scale.scale;
     if(scale.scaleConflict)b.disagreements=(b.disagreements||0)+1;
     b.valid++;b[key+'Valid']=(b[key+'Valid']||0)+1;
     const k=high?'strictHigh':'strictLow';
     if(!b[k]||(high?scale.h1<b[k].h1:scale.h1>b[k].h1))b[k]={index:i,h1:scale.h1};
   }
 }
 function scan(s,c){
   const {n,grid:g}=s,mask=new Uint8Array(n),which=new Uint16Array(n);
   const total=band('all',n),groups=[];
   const partitionsByFace=new Int32Array(n);partitionsByFace.fill(-1);
   for(const [j,[name,start,count]]of g.groups.entries()){
     const end=start+count,b=band(name,count);
     for(let i=start;i<end;i++){
       which[i]=j;
       const y=g.f.yplus[i];mask[i]=y>c.upper?1:y<c.lower?2:0;
     }
     const patches=[],has=mask.subarray(start,end).some(x=>x);
     const labels=has?partitions(s,start,end,c,mask):null,indices=new Map();
     for(let i=start;i<end;i++){
       const y=g.f.yplus[i],kind=mask[i],area=g.area?.[i];
       const scale=kind?measure(point(s,i,j),c):null;
       accumulate(total,i,y,kind,area,scale);accumulate(b,i,y,kind,area,scale);
       if(!kind||!labels)continue;
       const k=labels[i-start];
       let p=indices.get(k);
       if(p==null){p=patches.length;indices.set(k,p);patches.push(band(p))}
       partitionsByFace[i]=p;
       const v=patches[p];v.count++;accumulate(v,i,y,kind,area,scale);
     }
     groups.push({...b,groupIndex:j,start,end,patchCount:labels?patches.length:has?null:0,patches});
   }
   const pick=total.highIndex??total.lowIndex;
   return {s,c,groups,total,mask,which,partitionsByFace,pick};
 }
 function select(screen,i=screen?.pick){
   if(!screen?.s||!idx(i)||i>=screen.s.n)return null;
   const {s,c}=screen,j=screen.which[i],b=screen.groups[j],raw=point(s,i,j);
   const solved=solvePoint(raw,c),hot=solved.anomaly==='high',key=hot?'strictHigh':'strictLow';
   const slice=b.patches[screen.partitionsByFace[i]];
   const most=b[key];
   const median=s.meta.samples?.find(t=>t.group===j&&t.role==='median')||null;
   const x={...raw,coords:location(s,raw),median,solved,groupFaces:b.count,groupFlagged:b.flagged,
     patches:b.patchCount,patchId:slice?slice.key+1:null,patchCount:slice?.count??null,patchCovered:slice?.valid??null,
     patchArea:slice?.area||null,patchFraction:b.area&&slice?slice.area/b.area:null,
     groupArea:b.area||null,groupFraction:b.area?b.flaggedArea/b.area:null,sourceLaw:s.mode,scope:'point'};
   if(!solved.local)return x;
   const local=solved.local;
   const H=c.H??raw.H;
   // Hold ALL detected high faces in this connected patch at or below
   // the target in the frozen-scale estimate. A group extreme is a separate
   // observation, never a prescription for every face of that group.
   const limiting=slice?.[key];
   if(most)x.groupLimit={...most,face:s.grid.ids[most.index]};
   if(limiting){
     const bound=point(s,limiting.index,j),proof=measure(bound,c);
     x.patchLimit={...limiting,face:bound.face,yplus:bound.yplus,offset:bound.offset,owner:bound.owner,
       scale:proof.scale,shearHeight:proof.shearHeight,scaleConflict:proof.scaleConflict,scaleRatio:proof.scaleRatio,
       ustar:bound.ustar,ownerRho:bound.ownerRho,ownerMu:bound.ownerMu,distance:bound.distance,
       tau:bound.tau,rho:bound.rho,mu:bound.mu,coords:location(s,bound)};
   }
   let height=local.h1,which='single';
   if(limiting&&slice.valid===slice.count){
     height=limiting.h1;which='patch';x.scope='patch';
   }
   const minScale=slice?.minScale||local.scale,maxScale=slice?.maxScale||local.scale;
   const lo=c.lower/(c.fraction*minScale),hi=c.upper/(c.fraction*maxScale);
   x.bounds={minScale,maxScale,minH:lo,maxH:hi,conflicts:slice?.disagreements||0,
     feasible:lo<=hi*(1+1e-12)&&(!slice||slice.valid===slice.count)};
   if(x.bounds.feasible)height=Math.max(lo,Math.min(hi,height));
   const suspect=local.suspect||x.patchLimit?.scaleConflict||x.bounds.conflicts>0||s.m?.dirty===true||s.m?.custom===true||s.m?.notes?.includes('size_conflict')||
     s.m?.notes?.includes('custom_unknown')||(hot&&pos(raw.nominal)&&height>=raw.nominal&&raw.yplus>c.upper);
   // Never recommend making the first layer thicker to fix a high Y+.
   // In the opposite case do not shrink a layer to cure low values.
   if(pos(raw.nominal)&&(hot?height>=raw.nominal:height<=raw.nominal)&&raw.nominal>=lo*(1-1e-10)&&raw.nominal<=hi*(1+1e-10)){
     height=raw.nominal;which='hold';
   }
   x.directionConflict=!!(pos(raw.nominal)&&(hot?height>raw.nominal*(1+1e-10):height<raw.nominal*(1-1e-10)));
   const trial=x.bounds.feasible?design(height,H,raw.mode,c):
     {status:'split',why:slice&&slice.valid!==slice.count?'PATCH_GAP':'NO_COMMON_BAND'};
   const trialY=height*c.fraction*local.scale;
   x.trial={...trial,rule:which,estimatedY:x.bounds.feasible?trialY:null,pointMatch:x.bounds.feasible&&close(trialY,c.target),
     predictedMin:x.bounds.feasible?height*c.fraction*minScale:null,predictedMax:x.bounds.feasible?height*c.fraction*maxScale:null,
     withinBand:x.bounds.feasible&&height>=lo*(1-1e-10)&&height<=hi*(1+1e-10)};
   if(pos(raw.nominal)){
     const control=design(raw.nominal,H,raw.mode,c);
     x.baseline={...control,estimatedY:raw.nominal*c.fraction*local.scale};
     if(limiting)x.baseline.limitY=raw.nominal*c.fraction*x.patchLimit.scale;
   }
   if(limiting&&x.bounds.feasible)x.trial.limitY=height*c.fraction*x.patchLimit.scale;
   x.requireCheck=!!(x.directionConflict||suspect||local.basis==='shear'||(slice&&slice.valid!==slice.count)||!x.trial.withinBand);
   x.checkGeometry=!!(suspect||x.directionConflict||which==='hold');
   x.status=x.trial.status;x.controlFace=which==='patch'?s.grid.ids[limiting.index]:raw.face;
   if(!x.trial.assumed&&s.mode==='geometric'&&pos(s.r))x.archivedRatio=s.r;
   return x;
 }
 function evaluate(record,settings={}){
   const s=sourceFor(record);if(!s)return null;
   const c=options(settings),why=invalid(c);
   if(why)return {invalid:why,c};
   const signature=JSON.stringify([c.target,c.lower,c.upper,c.fraction,c.rMax,c.H,c.geometric,c.spread]);
   if(cache.get(record)?.signature===signature)return cache.get(record).value;
   const value=scan(s,c);
   cache.set(record,{signature,value});
   return value;
 }
 function members(screen,index){
   if(!screen?.s||!idx(index)||!screen.mask[index])return [];
   const g=screen.groups[screen.which[index]],p=screen.partitionsByFace[index];
   if(!g||p<0)return [];
   const result=[];
   for(let i=g.start;i<g.end;i++)if(screen.partitionsByFace[i]===p)result.push(i);
   return result;
 }
 function describe(x,c,language='zh'){
   const t=tr(language),l=label;
   if(!x)return {action:t('No face exceeded the selected screening range.','按当前筛查范围，无异常面。'),tasks:[]};
   const p=x.solved,r=x.trial,units=v=>l(v*1e6)+' μm';
   const recheck=t('In a copy, regenerate the local mesh. Check layer continuity, wall distance, adjacent faces and the size jump to the core. Re-solve at matched conditions and compare the same physical patch, P95, area outside the band and loads.',
     '在副本重新划分局部网格，先核查铺层连续性、实际壁距、相邻面与核心区过渡。按同一工况复算，对照同一物理区域的 P95、超限面积与载荷。');
   const reason={YPLUS:t('Zero or missing Y⁺ cannot fix the wall scale.','Y⁺ 为零或缺失，无法确定近壁尺度。'),
     BINDING:t('The optional geometry did not pass its identity check. Reopen the original source.','附加近壁数据未通过来源核对，请重新读取原件。'),
     RECONSTRUCTION:t('The reconstructed Y⁺ conflicts with the saved array.','逐点复算值与已存 Y⁺ 冲突，暂停换算。'),
     MIXED:t('The case properties disagree with the stored input.','物性来源存在冲突，请核对同一个存档。'),
     NO_COMMON_BAND:t('No uniform first height satisfies this patch. Split the affected area or revisit the target band.','该片不存在能同时满足上下界的统一首层。请细分局部控制或复核目标区间。'),
     PATCH_GAP:t('Some faces lack a trusted local scale. Batch sizing is disabled.','部分面未取得可信尺度，不能给出整片统一参数。'),
     DISTANCE_CONFLICT:t('The supplied height and fraction do not reproduce the reported centre distance. Check units and pairing.','提供的局部高度和中心占比无法还原同面壁距，请核对单位与配对。'),
     SCALE:t('Supply a matched centre distance, or local shear, density and dynamic viscosity. Nominal defaults cannot replace these inputs.',
       '请补同面中心壁距，或同面的剪应力、密度和动力黏度。全局首层默认值不能代替局部证据。'),
     TANH:t('Hyperbolic tangent is active. No geometric inversion applies to that prescription.','当前为双曲正切分布，原设置不做几何级数反算。'),
     LAW:t('Verify the stretching law. An independent geometric trial must be chosen explicitly.','原增长模式未核实。要另做几何级数试算，请明确选择新方案。'),
     TOTAL:t('Supply the intended total prism thickness H.','缺少棱柱层总厚度 H，请指定设计厚度。')};
   if(p.status==='clear')return {action:t('This face is within the selected band.','该面在筛查范围内。'),tasks:[]};
   if(!p.local)return {action:reason[p.why]||t('Invalid or incomplete local inputs.','局部输入无效或不完整。'),tasks:[recheck]};
   let action=x.checkGeometry?t('Inspect local layer coverage first. Keep the baseline separate from the pointwise inversion.',
     '先查局部铺层是否连续，核对首个相邻单元。不要仅按 Y⁺ 倍数缩放全局首层。'):
     p.local.basis==='shear'?t('This is a wall-shear estimate. Verify the distance and wall treatment before changing settings.',
     '本项为同面剪应力估算，调整前先核对真实壁距及近壁处理。'):
     t('Trial a local control on the flagged patch only.','只对标记区域试设局部控制，其他面组保持不变。');
   const tasks=[];
   if(x.groupFlagged>.8*x.groupFaces)tasks.push(t('Most of this group is outside the trial band. Verify the intended wall treatment before refining.','该组大部分面超出试算范围，请先确认近壁处理和目标区间是否合适，避免整组过度加密。'));
   if(x.patchCount===null)tasks.push(t('There is no verified patch for this row. Treat the result as point-specific.','该行没有可核验的连通片，参数只代表所选位置。'));
   if(x.checkGeometry)tasks.push(t('Check corners, sliver gaps, extrusion collisions, local overrides, layer reduction and stopping criteria on the original mesh.',
     '在原网格核对尖角、窄缝、挤出碰撞、局部覆盖和棱柱层削减或终止条件。'));
   if(x.solved.local.scaleConflict||x.patchLimit?.scaleConflict)tasks.push(t('The shear and distance estimates differ beyond the selected factor. Check the wall law, properties and owner pairing at the limiting face.','剪应力与壁距途径的差异超过设定倍数，请核实限制面上的近壁模型、物性和相邻单元配对。'));
   if(x.directionConflict)tasks.push(t('The required change conflicts with the nominal height. The existing setting cannot reproduce the target band. Keep the proposed stack as a calculation only until you verify local coverage.',
     '局部目标与名义首层调整方向相反，现有设置无法满足目标区间。候选层组仅作计算对照，需先确认局部铺层。'));
   if(x.checkGeometry&&!x.directionConflict&&x.bounds.feasible&&x.baseline?.N>1)tasks.push(t(
     'Start with a coverage check at the existing first height. Under this cap, compare '+units(x.baseline.h1)+', '+x.baseline.N+' layers and r = '+l(x.baseline.r)+'. Keep H fixed only if clearance allows it.',
     '先保留首层 '+units(x.baseline.h1)+' 检查能否连续铺出。若间隙允许保持总厚度，可对照 '+x.baseline.N+' 层、r = '+l(x.baseline.r)+' 的方案。'));
   if(r?.status==='calculated'&&!x.directionConflict){
     tasks.push(t('For a local trial, '+(r.rule==='hold'?'retain ':'use ')+'h₁ = '+units(r.h1)+', H = '+l(r.H*1000)+' mm, N = '+r.N+(r.r?', r = '+l(r.r):'')+'. Verify clearance before using the nominal stack.',
       (x.checkGeometry?'完成局部核查后，可在副本对照':'局部试划时取')+'完整首层 '+units(r.h1)+'，H = '+l(r.H*1000)+' mm，N = '+r.N+(r.r?'，r = '+l(r.r):'')+'。先核对局部间隙能否容纳总厚度。'));
   }else if(r?.status!=='calculated')tasks.push(reason[r?.why]||t('No feasible integer stack. Check H, the first layer and the rate cap.','当前整数层约束不可行，请核对总厚度、首层与增长率上限。'));
   if(x.patchCount&&x.patchCovered!==x.patchCount)tasks.push(t('Only a point estimate is available. Missing faces prevent a shared patch recommendation.','连通片内有面缺少尺度，当前只能按单点试算。'));
   tasks.push(recheck);
   return {action,tasks};
 }
 function summary(screen,i=screen?.pick){
   if(!screen||screen.invalid)return null;
   const x=select(screen,i),t=screen.total,s=screen.s;
   const packet={schema:version,revision,config:{...screen.c},source:s.source,step:s.step,field:s.digest,method:s.model,
     geometryDigest:s.meta.digest||null,geometryStatus:s.meta.enhancement||null,geometryReason:s.meta.reason||null,paired:s.meta.matched??null,
     count:t.count,high:t.high,low:t.low,flagged:t.flagged,valid:t.valid,areaFraction:t.area?t.flaggedArea/t.area:null,
     groups:screen.groups.map(b=>({name:b.key,count:b.count,high:b.high,low:b.low,patches:b.patchCount,
       peak:b.max,peakIndex:b.highIndex,min:b.min,lowIndex:b.lowIndex,valid:b.valid,areaFraction:b.area?b.flaggedArea/b.area:null})),
     selected:x,solverStarted:false,changesApplied:false,verifiedAfterRemesh:false};
   // A retained worksheet must not retain the decoded geometry or solution.
   receipts.set(packet,s.token);
   return packet;
 }
 function checked(record,shot){
   const s=sources.get(record);
   if(!s||receipts.get(shot)!==s.token||shot.field!==s.digest||shot.step!==s.step||shot.source!==s.source||
     shot.geometryDigest!==(s.meta.digest||null))return null;
   if(!shot.selected){
     const result=summary(evaluate(record,shot.config));
     return result&&!result.selected?result:null;
   }
   const fresh=summary(evaluate(record,shot.config),shot.selected.index);
   if(!fresh?.selected||fresh.selected.face!==shot.selected.face||fresh.selected.groupIndex!==shot.selected.groupIndex)return null;
   return fresh;
 }
 const csvFields=['group','face','yplus','wall_distance_m','tau_w_pa','rho_kg_m3','mu_pa_s','local_h1_m','current_fraction','total_m','mode','area_m2','step'];
 function isWallCSV(text){
   const keys=text.replace(/^\uFEFF/,'').split(/\r?\n/,1)[0].toLowerCase().split(',').map(s=>s.trim().replace(/^"|"$/g,''));
   return keys.includes('yplus')||keys.includes('wall_yplus');
 }
 function readCSV(text,name='wall.csv',digest=null){
   const fail=(message,line,key)=>{const e=Error(message);e.line=line;e.field=key;throw e};
   if(typeof text!=='string'||text.length>12582912)fail('size');
   const rows=text.replace(/^\uFEFF/,'').trimEnd().split(/\r\n?|\n/);
   if(rows.length<2||rows.length>100001)fail('length');
   const parts=(s,line)=>{
     if(s.length>2600)fail('length',line);
     return s.split(',').map(t=>{t=t.trim();if(t.startsWith('"')&&t.endsWith('"'))t=t.slice(1,-1).trim();
       if(t.includes('"')||/[\u0000-\u001f]/.test(t)||t.length>100)fail('format',line);return t});
   };
   const keys=parts(rows[0],1).map(s=>s.toLowerCase().replace(/^wall_yplus$/,'yplus'));
   if(new Set(keys).size!==keys.length||!['group','face','yplus'].every(k=>keys.includes(k))||keys.some(k=>!csvFields.includes(k)))fail('header',1);
   const buckets=new Map(),common={};
   for(let j=1;j<rows.length;j++){
     const r=parts(rows[j],j+1);if(r.length!==keys.length)fail('format',j+1);
     const x={};
     for(let l=0;l<keys.length;l++){
       const k=keys[l],raw=r[l];
       if(!raw)fail('format',j+1,k);
       if(k==='group')x[k]=raw;
       else if(k==='mode'){
         if(!['geometric','tanh','unknown'].includes(raw.toLowerCase()))fail('wallMode',j+1,k);
         x[k]=raw.toLowerCase();
       }else{
         const v=M.scalar(raw);
         if(!(['face','step'].includes(k)?idx(v):k==='yplus'||k==='tau_w_pa'?nonneg(v):pos(v))||k==='current_fraction'&&v>=1)fail('number',j+1,k);
         x[k]=v;
       }
       if(['step','mode','total_m'].includes(k)){
         if(common[k]!=null&&common[k]!==x[k])fail('source',j+1,k);
         common[k]=x[k];
       }
     }
     if(!buckets.has(x.group))buckets.set(x.group,new Map());
     if(buckets.size>160)fail('size',j+1);
     const map=buckets.get(x.group);if(map.has(x.face))fail('source',j+1,'face');
     map.set(x.face,x);
   }
   if(keys.includes('current_fraction')!==keys.includes('local_h1_m'))fail('header',1);
   const data=[],groups=[];
   for(const [name,map]of buckets){groups.push([name,data.length,map.size]);for(const v of map.values())data.push(v)}
   const f={yplus:data.map(x=>x.yplus)};
   for(const [k,a]of Object.entries({wall_distance_m:'wall_distance',tau_w_pa:'shear',rho_kg_m3:'density',mu_pa_s:'mu',local_h1_m:'local_height',current_fraction:'local_fraction'})){
     if(keys.includes(k))f[a]=data.map(x=>x[k]);
   }
   const g={f,ids:data.map(x=>x.face),groups,area:keys.includes('area_m2')?data.map(x=>x.area_m2):null};
   const values={};
   if(common.total_m)values.H={unit:'m',value:common.total_m,origin:'imported',field:'total_m'};
   if(common.mode)values.mode={unit:'',value:common.mode,origin:'imported',field:'mode'};
   const mesh={state:'table',source:digest,values,rowCount:data.length,notes:[],groups:groups.map(([name,start,count],index)=>({name,start,count,index}))};
   const doc={family:'Wall CSV',wallTable:true,name:String(name).slice(0,120),fileDigest:digest,step:common.step??null,mesh,cache:{}};
   bind(doc,g,{method:'table',enhancement:'table'});return doc;
 }
 function csvTemplate(){
   return 'group,face,yplus,wall_distance_m,total_m,mode,step\nPlate-A,1,2,0.00004,0.003,geometric,100\nPlate-A,2,0.8,0.00002,0.003,geometric,100\nPlate-B,3,3,0.00006,0.003,geometric,100\n';
 }
 const api=Object.freeze({bind,sourceFor,measure,evaluate,design,select,summary,checked,members,solvePoint,describe,options,defaults,invalid,classify,revision,version,isWallCSV,readCSV,csvTemplate});
 if(node)module.exports=api;else root.CFDWallFeedback=api;
})(globalThis);
