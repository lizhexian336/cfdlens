/* Public engineering API. The evaluator does not receive labels or benchmark answers. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const D=node?require('./engineering-data.js'):root.CFDEngineeringData;
 const S=node?require('./engineering-signals.js'):root.CFDSignals;
 const K=node?require('./engineering-shock.js'):root.CFDShock;
 const B=node?require('./engineering-bench.js'):root.CFDBenchmarks;
 const R=node?require('./engineering-rules.js'):root.CFDEngineeringRules;
 const {object,near,finite,val}=D;
 const NA='NOT_APPLICABLE',WAIT='MISSING_EVIDENCE',MAYBE='INCONCLUSIVE';
 const states=['PASS','WARNING','FAIL',WAIT,NA,MAYBE];
 const positive=v=>finite(v)&&v>0;
 const keep=t=>t!==null&&t!==undefined&&t!==''&&(!Array.isArray(t)||t.length>0);
 const first=x=>Array.isArray(x)?x[0]:null;
 const calc=(k,x)=>D.quantity(k,x).si;
 function present(d,key){
   const x=D.at(d,key);
   if(key==='history.iteration'&&d.history?.index==='time')return S.valid(d.history.time);
   if(!keep(x))return false;
   if(object(x)&&Object.hasOwn(x,'unit'))return finite(x.si??x.value);
   if(object(x))return Object.keys(x).length>0;
   return !['unknown'].includes(x);
 }
 function compact(x,n=0){
    if(x==null)return null;
    if(typeof x==='number')return finite(x)?x:null;
    if(typeof x==='string')return x.slice(0,460);
    if(typeof x==='boolean')return x;
    if(n>5)return null;
    if(Array.isArray(x))return x.slice(0,15).map(v=>compact(v,n+1));
    if(object(x))return Object.fromEntries(Object.entries(x).slice(0,36).map(([k,v])=>[k,compact(v,n+1)]));
    return null;
 }
 function evaluate(record,options={}){
   const d=D.normalize(record),h=d.history||{},q=d.quantities,r=d.review||{},profile=d.model?.regime;
   const data=D.at,decisions=new Map();
   const store=(id,state,observation={},reason=null)=>{
     const rule=R.byId[id];if(!rule||decisions.has(id))throw Error('Unregistered or duplicate rule '+id);
     const status=state===true?rule.severity:state===false?'PASS':state??WAIT;
     if(!states.includes(status))throw Error('Unknown outcome '+id);
     const missing=rule.required.filter(k=>!present(d,k));
     decisions.set(id,{id,version:R.version,status,kind:'FINDING',severity:status==='FAIL'?'FAIL':status==='WARNING'?'WARNING':'INFO',
        alert:status==='FAIL'||status==='WARNING',observation:{kind:'OBSERVATION',values:compact(observation)},
        missing,available:rule.required.length-missing.length,required:rule.required.length,reason:reason??(status===WAIT?'Required evidence missing or not comparable':null)});
   };
   const index=S.bounds(h);
   const drag=S.drag(d,options.window||{}),refs=drag.refs,conv=S.convergence(d),bench=B.benchmark(d);
   const unscaled=conv.equations.filter(t=>!t.normalized).map(t=>t.name);
   const residual=conv.equations.filter(t=>t.normalized),high=residual.filter(t=>t.high===true);
   const physicsTime=profile==='unsteady',regimeKnown=['steady','pseudo','unsteady'].includes(profile);
   const requested=Array.isArray(r.requiredEquations)?r.requiredEquations:null;
   const missingEq=requested?.filter(name=>!(h.equations||[]).some(t=>t.name===name));
   const normalized=residual.length>0&&conv.limit!=null&&residual.every(t=>t.high!==null);
   const steadyOnly=physicsTime?NA:profile!=='steady'?WAIT:null;
   const fullyObserved=!conv.dropped.length&&!missingEq?.length&&!unscaled.length;
   const has=conv.equations.length>0;
   const topResidual=high.sort((a,b)=>b.peak-a.peak)[0]||null;
   store('CONV.LOADS_FLAT_RESIDUAL_HIGH',steadyOnly??(conv.stable==null||!normalized?WAIT:
       conv.stable&&high.length>0?true:fullyObserved||!conv.stable?false:WAIT),
     {cl:conv.cl,cd:conv.cd,normalized:residual.length,limit:conv.limit,above:high.length,peak:topResidual?.peak,step:topResidual?.peakAt,
      equation:topResidual?.name,unscaled});
   store('CONV.DRIFT',steadyOnly??(conv.drifting==null||!has?WAIT:conv.drifting&&conv.equations.some(t=>t.decay)),
     {clDrift:conv.cl?.drift,cdDrift:conv.cd?.drift,decaying:conv.equations.filter(t=>t.decay).map(t=>t.name)});
   const irregular=index?.index==='time'&&index.s.slice(2).some((t,i)=>!near(t-index.s[i+1],index.s[1]-index.s[0]));
   const periodic=conv.equations.filter(t=>t.oscillation?.repeated);
   store('CONV.PERIODIC',physicsTime?NA:!has||!conv.equations.some(t=>t.oscillation)||irregular?WAIT:!!periodic.length,
      {equations:periodic.map(t=>({name:t.name,...t.oscillation})),axis:index?.index,physicalPeriodInferred:false});
   const growing=conv.equations.filter(t=>t.growing);
   store('CONV.DIVERGING',physicsTime?NA:!has?WAIT:growing.length>0,{growing:growing.map(t=>({name:t.name,first:t.first,last:t.last,step:t.peakAt}))});
   store('CONV.STALLED',physicsTime?NA:!normalized?WAIT:residual.some(t=>t.stalled)?true:fullyObserved?false:WAIT,
      {limit:conv.limit,stalled:residual.filter(t=>t.stalled).map(t=>t.name),unscaled});
   store('CONV.SHORT',steadyOnly??(!index?.eligible||!h.cl||!h.cd?WAIT:index.count<150),{steps:index?.count,min:150});
   store('CONV.RESTART',!index||index.error||!Array.isArray(h.segments)?WAIT:index.breaks>0,{segments:index?.segments,breaks:index?.breaks,positions:index?.breakpoints});
   store('CONV.EQUATIONS',requested===null||!Array.isArray(h.equations)?WAIT:missingEq.length>0,{required:requested,missing:missingEq});
   const scales=[...new Set(conv.scales)];
   store('CONV.SCALE',r.compareResiduals===false?NA:r.compareResiduals!==true||!scales.length||scales.includes('unknown')?WAIT:
     scales.length>1,{kinds:scales,unscaled});
   const timeClaim=profile==='unsteady'?'time':'steady';
   store('CONV.REGIME',!regimeKnown||!['time','steady'].includes(r.windowKind)?WAIT:timeClaim!==r.windowKind||
     (r.windowKind==='time'&&h.index!=='time'),{actual:profile,requested:r.windowKind,labels:h.index});
   const variation={classification:drag.classification,window:drag.window,missing:drag.missing,statistics:drag.statistics,
      synchrony:drag.sync,cancelFraction:drag.cancelFraction,limits:drag.tolerance};
   for(const [k,key]of [['PRESSURE','PRESSURE_DOMINANT'],['FRICTION','FRICTION_DOMINANT'],['CANCEL','CANCELLATION']]){
      store('FORCE.'+k,drag.classification==='INSUFFICIENT_EVIDENCE'?WAIT:drag.classification==='INCONSISTENT_DEFINITION'?MAYBE:
          drag.classification===key,variation);
   }
   store('FORCE.CLOSURE',drag.closed==null?WAIT:!drag.closed,
      {worst:drag.worst,violations:drag.violations,samples:drag.window?.count,missing:drag.missing});
   store('FORCE.DIRECTION',refs.alignment==null||refs.orthogonal==null?WAIT:refs.direction,
       {dragDotFlow:refs.alignment,liftDotFlow:refs.orthogonal,handedness:refs.orientation});
   const validKey=k=>refs.components[k].length>0&&refs.components[k].every(t=>t.valid);
   store('FORCE.AREA',!validKey('area')?WAIT:refs.seen.area,{area_m2:refs.components.area});
   store('FORCE.EXTENT',refs.ratio==null?WAIT:refs.scopeMismatch,{extent:refs.extent,basis:refs.basis,loadMultiplier:refs.scale,expected:refs.ratio});
   store('FORCE.NORMALIZER',refs.seen.rho||refs.seen.speed?true:validKey('rho')&&validKey('speed')?false:WAIT,
       {density:refs.components.rho,speed:refs.components.speed});
   const ld= S.valid(h.ld)&&S.valid(h.cl)&&S.valid(h.cd)&&h.cl.length===h.ld.length&&h.cd.length===h.ld.length&&index?.eligible&&h.ld.length===index.s.length;
   const small=ld&&h.cd.some(x=>Math.abs(x)<1e-12);
   const bad=ld&&!small?h.ld.findIndex((x,i)=>!near(x,h.cl[i]/h.cd[i],1e-5,1e-7)):-1;
   store('FORCE.RATIO',!ld?WAIT:small?MAYBE:bad>=0,{reported:bad<0?null:h.ld[bad],index:bad<0?null:index.s[bad],smallDenominator:small,
      actual:bad<0?null:h.cl[bad]/h.cd[bad]});
   store('FORCE.ANGLE',refs.angleError==null?WAIT:refs.angleError>1e-4,{reported_rad:refs.angle,axis_rad:refs.axisAngle,absolute_rad:refs.angleError,convention:d.axes.convention});
   const m=d.mesh,walls=Array.isArray(m?.walls)?m.walls.filter(object):[],summaries=[];
   for(const w of walls){
     if(!['solved','owner_cells','export'].includes(w.mode)||!S.valid(w.values)||!finite(w.min)||!finite(w.max)||w.min>w.max||w.min<0)continue;
     let peak=0,low=0,above=0,below=0;
     for(let i=0;i<w.values.length;i++){
       const x=w.values[i];if(x>w.max)above++;if(x<w.min)below++;
       if(x>w.values[peak])peak=i;if(x<w.values[low])low=i;
     }
     summaries.push({name:w.name,mode:w.mode,allowed:[w.min,w.max],count:w.values.length,min:w.values[low],max:w.values[peak],above,below,
        highFaceOffset:peak,lowFaceOffset:low});
   }
   store('MESH.YPLUS',!summaries.length?WAIT:summaries.some(t=>t.above+t.below>0)?true:summaries.length===walls.length?false:WAIT,
     {zones:summaries,totalFlagged:summaries.reduce((s,t)=>s+t.above+t.below,0)});
   const firstLayer=m.firstLayer||{},center=calc('center',firstLayer.center),full=calc('height',firstLayer.full),f=firstLayer.ratio;
   store('MESH.HEIGHT',!(positive(center)&&positive(full)&&positive(f)&&f<=1&&firstLayer.definition==='full')?WAIT:!near(center/full,f,.01),
      {center_m:center,full_m:full,centerRatio:f,expected_m:positive(center)&&positive(f)?center/f:null});
   const prism=m.prism||{},H=calc('height',prism.height),delta=calc('height',prism.delta);
   store('MESH.COVERAGE',prism.applicable===false?NA:prism.applicable!==true||!positive(H)||!positive(delta)||!positive(prism.minCoverage)?WAIT:
      H/delta<prism.minCoverage-1e-12,{H_m:H,delta_m:delta,coverage:positive(H)&&positive(delta)?H/delta:null,limit:prism.minCoverage});
   store('MESH.GROWTH',prism.mode==='tanh'?NA:prism.mode!=='geometric'||!positive(prism.rate)||!positive(prism.maxRate)?WAIT:
      prism.rate>prism.maxRate,{mode:prism.mode,ratio:prism.rate,limit:prism.maxRate});
   const good=walls.length>=2&&walls.every(t=>finite(t.min)&&finite(t.max)&&t.min<=t.max)&&typeof m.commonControl==='boolean';
   const shared=good?[Math.max(...walls.map(t=>t.min)),Math.min(...walls.map(t=>t.max))]:null;
   store('MESH.ZONES',!good?WAIT:m.commonControl&&shared[1]<shared[0],{perZone:walls.length,commonControl:m.commonControl,intersection:shared});
   const v=m.quality,counts=['failedChecks','warningCount'];
   store('MESH.QUALITY',v?.tested!==true||!counts.every(k=>Number.isSafeInteger(v[k])&&v[k]>=0)?WAIT:counts.some(k=>v[k]>0),{...v});
   store('MESH.TREND',!bench.grid.available||!bench.grid.iterationAccepted?WAIT:bench.grid.trend==='flat_or_roundoff'?MAYBE:
     bench.grid.trend!=='monotone',bench.grid);
   // Completeness and extrapolation are separate assertions. A fully specified
   // study can still be unsuitable for a GCI. BENCH.GRID keeps the latter gate.
   store('MESH.INDEPENDENCE',d.gridStudy?.required===false?NA:d.gridStudy?.required!==true||!Array.isArray(d.gridStudy.levels)?WAIT:
     !bench.grid.available||!bench.grid.iterationAccepted,bench.grid);
   const signals=K.sections(d.signals||[],r.shock),tracking=K.track(d.snapshots,profile,r.shock);
   const usable=signals.rows.filter(z=>z.valid),candidates=usable.flatMap(z=>z.candidates);
   const event={credible:candidates.length,weak:usable.reduce((s,t)=>s+t.weak.length,0),stations:usable.length,
     invalid:signals.rows.length-usable.length,candidates,ignoredWallMach:usable.some(t=>t.ignoredWallMach),
     pressureOnly:usable.flatMap(t=>t.weak),confirmed:false};
   const classification=(match,ok=usable.length>0)=>!ok?WAIT:match?true:usable.length===signals.rows.length?false:MAYBE;
   const support=usable.length>0&&usable.every(t=>t.outerMach||t.candidates.length||!t.weak.length&&t.cpSpan<t.policy.rise||
      !t.weak.length&&!!(t.leading.length||t.noise.length));
   store('SHOCK.SINGLE',classification(usable.some(t=>t.candidates.length===1),support),event);
   store('SHOCK.MULTIPLE',classification(usable.some(t=>t.candidates.length>1),support),event);
   store('SHOCK.RECOVERY',classification(usable.some(t=>t.recovery),usable.some(t=>t.outerMach)),event);
   store('SHOCK.OBLIQUE',classification(candidates.some(t=>t.obliqueCompatible),usable.some(t=>t.outerMach)),event);
   store('SHOCK.NOISE',classification(usable.some(t=>t.noise.length)),{impulses:usable.flatMap(t=>t.noise)});
   store('SHOCK.MOTION',!tracking.eligible?WAIT:tracking.events.length&&!tracking.hasMatchedPair?MAYBE:tracking.moving,tracking);
   store('SHOCK.COLOCATION',classification(candidates.some(t=>t.reverseShear),usable.some(t=>t.shearKnown)&&support),event);
   store('SHOCK.STAGNATION',classification(usable.some(t=>t.leading.length)),{front:usable.flatMap(t=>t.leading)});
   const p=val(d,'pressure'),rho=val(d,'rho'),temp=val(d,'temperature'),tt=val(d,'totalTemperature'),ma=val(d,'mach'),gamma=val(d,'gamma');
   const thermal=d.thermal||{},maximum=calc('temperature',thermal.maximum),cap=calc('temperature',thermal.limit);
   const thermalValid=thermal.basis==='declared'||thermal.basis==='verified_adiabatic';
   store('THERMAL.T',temp==null?WAIT:temp<=0,{temperature_K:temp});
   store('THERMAL.STATE',(p!=null&&p<=0||rho!=null&&rho<=0)?true:p==null||rho==null?WAIT:false,{pressure_Pa:p,rho_kg_m3:rho});
   store('THERMAL.HOT',thermal.basis==='unreviewed'?WAIT:!thermalValid||!finite(maximum)||!positive(cap)?WAIT:maximum>cap,
      {maximum_K:maximum,threshold_K:cap,basis:thermal.basis,location:d.locations?.find(o=>o.kind==='temperature'),limiter:thermal.clipped});
   for(const k of ['mass','energy'])store('THERMAL.'+k.toUpperCase(),bench[k].eligible?bench[k].exceeded:WAIT,bench[k],bench[k].reason);
   const ideal=positive(temp)&&gamma>1&&finite(ma)&&ma>=0?temp*(1+(gamma-1)*ma*ma*.5):null;
   store('THERMAL.KIND',thermal.sameStation===false||d.model.caloricallyPerfect===false?NA:
     !positive(ideal)||tt==null||thermal.sameStation!==true||d.model.caloricallyPerfect!==true?WAIT:!near(tt,ideal,.0001),
     {total_K:tt,fromStatic_K:ideal,static_K:temp,mach:ma,gamma});
   const gauge=val(d,'gauge'),datum=val(d,'datum');
   store('THERMAL.DATUM',d.reference.pressureDatum==='total'?NA:d.reference.pressureDatum!=='static'||[p,gauge,datum].some(v=>v==null)?WAIT:!near(p,gauge+datum,1e-6,1e-4),
     {staticAbsolute_Pa:p,staticGauge_Pa:gauge,reference_Pa:datum});
   const absent=Array.isArray(r.requiredFields)?r.requiredFields.filter(k=>typeof k!=='string'||!present(d,k)):null;
   store('DATA.MISSING',absent==null?WAIT:absent.length>0,{absent});
   const incorrect=Object.entries(q).filter(([k,t])=>['unit','contradiction','overflow'].includes(t.problem)).map(([key,v])=>({key,...v}));
   store('DATA.UNITS',!Object.keys(q).length?WAIT:incorrect.length>0,{incorrect});
   const tlabels={type:index?.index,backward:index?.backward,duplicate:index?.duplicate,segments:index?.segments};
   store('DATA.ORDER',!index||index.error?WAIT:index.backward!=null,tlabels);
   store('DATA.DUPLICATE',!index||index.error?WAIT:index.duplicate!=null,tlabels);
   const badValues=[];let readNumbers=0;
   function inspect(k,array){
      if(!Array.isArray(array))return;
      for(let i=0;i<array.length;i++){
         const v=array[i];if(v==null)continue;
         if(finite(v))readNumbers++;
         else if(badValues.length<10)badValues.push({key:k,index:i,token:String(v).slice(0,40)});
      }
   }
   for(const k of ['cl','cd','cdp','cdf','cm','iteration','time','ld'])inspect(k,h[k]);
   for(const eq of h.equations||[])inspect(eq.name,eq.values);
   for(const [key,x]of Object.entries(q))inspect(key,[x.value]);
   store('DATA.NONFINITE',badValues.length?true:readNumbers?false:WAIT,{badValues,readNumbers});
   const cmp=d.comparison,other=cmp?.other;
   const bind=cmp?.purpose==='same_snapshot';
   const left=bind?d.source.sha256:d.geometry.id,right=bind?other?.source?.sha256:other?.geometry?.id;
   store('DATA.IDENTITY',!left||!right?WAIT:left!==right,{purpose:cmp?.purpose,left,right});
   store('DATA.MESH',cmp?.purpose&&cmp.purpose!=='cell'?NA:!d.mesh.id||!other?.mesh?.id?WAIT:d.mesh.id!==other.mesh.id,
     {purpose:cmp?.purpose,left:d.mesh.id,right:other?.mesh?.id});
   const proof=d.integrity;
   store('DATA.STEP',!finite(proof.fieldStep)||!finite(proof.monitorStep)?WAIT:proof.fieldStep!==proof.monitorStep,
     {fieldStep:proof.fieldStep,monitorStep:proof.monitorStep});
   const both=D.sha(proof.expectedDigest)&&D.sha(proof.computedDigest);
   store('DATA.DAMAGED',proof.complete===false?true:!both?WAIT:proof.expectedDigest!==proof.computedDigest,
      {complete:proof.complete,expected:proof.expectedDigest,actual:proof.computedDigest});
   const expressions=Array.isArray(proof.expressions)?proof.expressions.filter(object):[];
   const invalid=expressions.filter(z=>typeof z.definition==='string'&&z.definition.trim()&&z.active!==false&&typeof z.assembly==='string'&&/syntax error/i.test(z.assembly));
   store('DATA.EXPRESSION',!expressions.length?WAIT:invalid.length>0,{invalid,inspected:expressions.length});
   store('DATA.CHECKPOINT',!finite(proof.logStep)||!finite(proof.fieldStep)?WAIT:proof.logStep>proof.fieldStep,{field:proof.fieldStep,log:proof.logStep});
   store('BENCH.PAIRED',bench.taps?bench.taps.missing>0:WAIT,{valid:bench.taps?.valid,requested:bench.taps?.total,worst:bench.taps?.worst,rmse:bench.taps?.rmse},bench.tapError);
   store('BENCH.GRID',!d.gridStudy?WAIT:!bench.grid.eligible,bench.grid);
   store('MESH.PEAK',!finite(d.pressureAudit?.max)||!finite(d.pressureAudit?.limit)?WAIT:d.pressureAudit.max>d.pressureAudit.limit,d.pressureAudit);
   const checks=[...decisions.values()];
   const issues=checks.filter(x=>x.alert).sort((a,b)=>+(b.status==='FAIL')-+(a.status==='FAIL')).map(x=>detail(x,options.lang));
   const missing=checks.filter(x=>[WAIT,MAYBE].includes(x.status));
   const supported=checks.filter(x=>x.status==='PASS'||x.alert).length;
   const report={schema:'CFDLens.EngineeringReview/1',software:'0.4.0',ruleVersion:R.version,source:d.source,
     designApproval:false,physicalValidation:false,solverStarted:false,changesApplied:false,
     summary:{evaluated:supported,missing:missing.length,notApplicable:checks.length-supported-missing.length,
         fail:issues.filter(x=>x.status==='FAIL').length,warn:issues.filter(x=>x.status==='WARNING').length},
     checks,issues,drag,convergence:conv,signals,tracking,bench,locations:d.locations||[],forceRegions:d.forceRegions||[],
     regime:profile,columns:{saved:d.integrity.fieldStep??null,monitor:d.integrity.monitorStep??null},quantities:q,trace:d.trace};
   return report;
 }
 function detail(decision,language='zh'){
   const rule=R.byId[decision.id];
   return {...decision,title:language==='en'?rule.en:rule.zh,criterion:rule.criterion,impact:rule.impact,basis:rule.basis,
      hypotheses:decision.alert?[...rule.causes,...rule.alternatives].map(text=>({kind:'HYPOTHESIS',text})):[],
      confirmedCause:null,recommendation:{kind:'RECOMMENDATION',text:rule.recommendation},
      limitation:rule.scope+' · 仅在现有证据范围内。不能据该项签发设计结论。'};
 }
 const api={version:R.version,evaluate,detail,states,normalize:D.normalize,compare:D.compare};
 if(node)module.exports=api;else root.CFDEngineering=api;
})(globalThis);
