/* Per-report, signed force decomposition and explicitly scoped comparisons. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const M=node?require('./post-math.js'):root.PostMath;
 const eng=node?require('./engineering.js'):root.CFDEngineering;
 const review=node?require('./review.js'):root.CFDReview;
 const {sub,plus,mul,dot,cross,mag,unit,dist}=M;
 const good=Number.isFinite,pos=v=>good(v)&&v>0,vec=v=>Array.isArray(v)&&v.length===3&&v.every(good);
 const close=(a,b,t=1e-8)=>good(a)&&good(b)&&Math.abs(a-b)<=t*(1+Math.max(Math.abs(a),Math.abs(b)));
 const same=(a,b)=>vec(a)&&vec(b)&&dist(a,b)<1e-7;
 const need=(v,why)=>{if(!v)throw Error(why)};
 function loads(doc,raw){
   const g=doc.post?.wall,reg=raw?.monitor_review,native=reg?.inventory,ref=doc.post?.references||{};
   if(!native||reg.state!=='paired'||!g?.extra?.forceVerified||!doc.monitorProof?.confirmed||g.source!==reg.source||g.step!==reg.step)
      return {status:'MISSING_EVIDENCE',reason:'需要同选面、轴与保存步的原始压力、剪切、面积及已复核报告。'};
   const m=Object.fromEntries(native.filter(t=>t.status==='paired').map(t=>[t.role,t]));
   const scale=ref.area*ref.q;
   const pivot=m.cm?.reference_values?.origin_m,chord=m.cm?.reference_values?.radius_m;
   const canMoment=vec(pivot)&&pos(chord)&&vec(m.cm?.axis)&&good(m.cm?.last);
   if(!vec(m.cl?.axis)||!vec(m.cd?.axis)||!pos(scale)||!good(ref.force_pressure))return {status:'MISSING_EVIDENCE'};
   const parts=[];
   for(const group of g.extra.groups){
     let P=[0,0,0],F=[0,0,0],moment=0;
     for(let i=group.start;i<group.start+group.count;i++){
        const s=g.extra.areas[i],n=g.extra.normals[i],r=g.extra.centers[i],p=g.f.pressure[i];
        const t=[g.f.tau_x[i],g.f.tau_y[i],g.f.tau_z[i]];
        need(pos(s)&&vec(n)&&vec(t)&&vec(r)&&good(p),'区域力定义不完整');
        const a=mul(n,(p-ref.force_pressure)*s),b=mul(t,s);
        P=plus(P,a);F=plus(F,b);
        if(canMoment)moment+=dot(cross(sub(r,pivot),plus(a,b)),m.cm.axis);
     }
     const a=plus(P,F);
     parts.push({name:group.name,boundary:group.boundary,faces:group.count,
       cl:dot(a,m.cl.axis)/scale,cd:dot(a,m.cd.axis)/scale,
       clp:dot(P,m.cl.axis)/scale,clf:dot(F,m.cl.axis)/scale,cdp:dot(P,m.cd.axis)/scale,cdf:dot(F,m.cd.axis)/scale,
       cm:canMoment?moment/(scale*chord):null,force_N:a,moment_Nm:canMoment?moment:null});
   }
   const keys=['cl','cd','cdp','cdf',...(canMoment?['cm']:[])];
   const sums=Object.fromEntries(keys.map(k=>[k,parts.reduce((t,p)=>t+p[k],0)]));
   const checks=keys.map(k=>({k,raw:m[k]?.last,integral:sums[k],delta:good(m[k]?.last)?sums[k]-m[k].last:null}));
   if(checks.some(q=>!good(q.delta)||Math.abs(q.delta)>1e-7))return {status:'INCONCLUSIVE',checks,reason:'分部件积分与原生报告不闭合，停止归一化输出。'};
   const partsChecks=[];
   for(const t of native.filter(x=>x.status==='component'&&x.kind==='ForceCoefficientReport'&&Array.isArray(x.selected))){
      const pick=parts.filter(q=>t.selected.includes(q.boundary));
      const axis=same(t.axis,m.cd.axis)?'cd':same(t.axis,m.cl.axis)?'cl':null;
      if(!axis||!pick.length||pick.length!==t.selected.length||!good(t.last)||t.end!==g.step||![0,1,2].includes(t.component))continue;
      if(!['density_kg_m3','velocity_m_s','area_m2','pressure_Pa'].every(k=>close(t.reference_values?.[k],m.cd.reference_values[k])))continue;
      const k=axis+['f','p',''][t.component],value=pick.reduce((s,q)=>s+q[k],0);
      partsChecks.push({report:t.report,name:t.report_name,key:k,scope:t.selected.join('+'),value,original:t.last,delta:value-t.last});
   }
   return {status:partsChecks.some(q=>Math.abs(q.delta)>1e-7)?'INCONCLUSIVE':'PASS',parts,sums,checks,partsChecks,pivot,chord,scale,axes:{lift:m.cl.axis,drag:m.cd.axis,pitch:m.cm?.axis||null}};
 }
 function collect(doc,raw){
    const r=doc.post?.references||{},v=raw?.volume?.sets?.find(x=>x.id===raw?.volume_frame?.receipt?.selection)||{};
    const m=doc.monitorHistory,history=doc.engineering?.history;
    const h=history?.iteration,cl=history?.cl?.at(-1),cd=history?.cd?.at(-1),cm=history?.cm?.at(-1);
    const wall=doc.post?.wall,names=wall?.groups.map(t=>t[0])||[];
    const models=doc.nativeEvidence?.modelGroups?.length===1?doc.nativeEvidence.modelGroups[0]:v.identity?.active_models||[];
    const turbulence=models.filter(t=>/Spalart|SaTurbulence|(?:K|k)(?:Omega|Epsilon)|Sst|DESModel|LargeEddy|Laminar/.test(t));
    const bounds=raw?.surface?.bounds;
    const side=Object.values(v.boundaries||{}).some(b=>/symmetry|对称/i.test(b.type+' '+b.name));
    const half=side&&bounds?.length===6&&(Math.abs(bounds[1])<1e-7||Math.abs(bounds[4])<1e-7);
    const full=bounds?.length===6&&bounds[1]< -1e-7&&bounds[4]>1e-7&&!side;
    const space=half?'half_candidate':full?'full_candidate':'unknown';
    const z=loads(doc,raw),source=doc.identity||doc.fileDigest;
    const series=raw?.monitor_review?.inventory||[];
    const roles=Object.fromEntries(series.filter(x=>x.status==='paired').map(x=>[x.role,x]));
    const vars=[...(doc.nativeEvidence?.parameters||[]),...(raw?.monitor_review?.parameters||[])];
    const parameter=vars.find(t=>/^(来流攻角|攻角|迎角|alpha|aoa|angle of attack)$/i.test(t.name)&&good(t.value));
    const cached=vars.find(t=>/^(攻角弧度|alpha_rad)$/i.test(t.name)&&good(t.value));
    const angle=r.flow_angle_xz??(vec(r.direction)?Math.atan2(r.direction[2],r.direction[0])*180/Math.PI:null);
    const mismatch=(parameter&&cached&&!close(cached.value*180/Math.PI,parameter.value,1e-6))||
      (parameter&&good(angle)&&!close(angle,parameter.value,1e-6));
    const orientation=vec(roles.cl?.axis)&&vec(roles.cd?.axis)&&vec(r.direction)?
      Math.abs(dot(roles.cl.axis,roles.cd.axis))<1e-7&&same(roles.cd.axis,r.direction)&&
       (!vec(roles.cm?.axis)||same(unit(cross(r.direction,roles.cm.axis)),roles.cl.axis)):null;
    const summary=doc.values?review.summarize(doc):null;
    const eligible=!!(h?.length&&good(cl)&&good(cd)&&!mismatch&&orientation!==false&&h.at(-1)===doc.step);
    const wing=names.some(t=>/机翼|主翼|\bwing\b/i.test(t)),body=names.some(t=>/机身|fuselage|\bbody\b/i.test(t));
    const pod=names.some(t=>/短舱|nacell/i.test(t)),pylon=names.some(t=>/挂架|pylon/i.test(t));
    const config=wing&&body&&pod&&pylon?'WBNP':wing&&body&&!pod&&!pylon?'WB':'other';
    return {schema:'CFDLens.PolarPoint/1',source,run:doc.run,name:doc.name,step:doc.step,cells:doc.cells,config,extent:space,
        mesh:doc.nativeEvidence?.mesh?.id??null,layout:doc.nativeEvidence?.mesh?.layout??null,solver:doc.originalKind,models,turbulence,names,
        type:'CFD',time:m?.time||doc.engineering?.model?.regime||null,
        angle:good(angle)?angle:null,angleParameter:parameter?.value??null,cachedAngle:cached?cached.value*180/Math.PI:null,
        angleConflict:!!mismatch,orientation,mach:r.Ma??null,re:r.Re??null,area:r.area??null,chord:r.L??null,
        absolute:r.P??null,pressure:r.force_pressure??null,reference:r.Pref??null,
        rho:r.rho??null,speed:r.speed??null,pivot:z.pivot??null,
        cl:cl??null,cd:cd??null,cm:cm??null,cdp:history?.cdp?.at(-1)??null,cdf:history?.cdf?.at(-1)??null,
        ld:good(cl)&&pos(cd)?cl/cd:null,cl2:good(cl)?cl*cl:null,
        samples:h?.length||0,loads:summary?.loads||'missing',residuals:summary?.res||'missing',
        window:summary?{cl:summary.cl,cd:summary.cd}:null,eligible,partition:z,
        pressureBasis:config==='WBNP'&&names.some(n=>/短舱内|nacell.*inner/i.test(n))?'internal_included':config==='WB'?'clean':'unverified',
        reason:eligible?null:raw?.monitor_review?.reason||'保存步、成对历史或方向信息不足。'};
 }
 const labels={mach:'Ma',re:'Re',angle:'α',area:'S',chord:'L',absolute:'P∞',pressure:'Pref,force',reference:'Pref',rho:'ρ',speed:'V',
   config:'configuration',extent:'scope',mesh:'mesh',pivot:'moment origin',turbulence:'turbulence',models:'active models',loads:'load window',residuals:'residuals',orientation:'direction'};
 function comparison(a,b,mode='alpha',tol=.0001){
   need(a&&b&&['alpha','lift','sweep'].includes(mode)&&good(tol)&&tol>=0,'请选择两份记录、对照方式及合理容差。');
   const rows=[],block=[],unknown=[],conditional=[];
   for(const [k,key]of Object.entries(labels)){
      const x=a[k],y=b[k];
      const miss=[x,y].some(t=>t==null||t==='unknown'||t==='missing'||Array.isArray(t)&&!t.length);
      const equal=!miss&&(Array.isArray(x)?k==='pivot'?same(x,y):JSON.stringify([...x].sort())===JSON.stringify([...y].sort()):
        good(x)?k==='angle'?Math.abs(x-y)<=tol:close(x,y):x===y);
      let state=miss?'MISSING':equal?'SAME':'DIFFERENT';
      if(miss)unknown.push(key);
      else if(!equal){
         if(['area','reference','pressure','speed','rho','mach','extent','chord','absolute','re'].includes(k)||k==='angle'&&mode==='alpha')block.push(key);
         else conditional.push(key);
      }
      if(['loads','residuals'].includes(k)&&[x,y].some(s=>s!=='pass')){conditional.push(key);state='REVIEW'}
      if(k==='orientation'&&(x===false||y===false))block.push(key);
      const display=v=>Array.isArray(v)?v.join(' / '):v;
      rows.push([key,display(x),display(y),state]);
   }
   if(!a.eligible||!b.eligible||a.angleConflict||b.angleConflict)block.push('invalid or excluded sample');
   if(a.type!==b.type)block.push('experiment vs solver');
   const liftGap=good(a.cl)&&good(b.cl)?b.cl-a.cl:null;
   if(mode==='lift'&&(liftGap==null||Math.abs(liftGap)>tol))block.push('ΔCL');
   const pair=a.config==='WB'&&b.config==='WBNP'||a.config==='WBNP'&&b.config==='WB';
   const count=good(a.cd)&&good(b.cd)?(b.cd-a.cd)*1e4:null;
   const delta=pair&&count!=null?(a.config==='WB'?count:-count):null;
   if(pair)conditional.push('nacelle internal drag and tunnel corrections');
   const status=block.length?'NOT_COMPARABLE':unknown.length?'INSUFFICIENT_EVIDENCE':conditional.length?'CONDITIONALLY_COMPARABLE':'COMPARABLE';
   return {mode,tol,rows,block,unknown,conditional,status,liftGap,count,rawInstallationCounts:delta,
     installationCounts:pair&&!block.length&&!unknown.length&&mode!=='sweep'?delta:null,
     labelsVerified:false,converged:[a,b].every(t=>t.loads==='pass'&&t.residuals==='pass')};
 }
 function secant(a,b,target){
   need([a.angle,b.angle,a.cl,b.cl,target].every(good)&&Math.abs(a.cl-b.cl)>1e-7&&Math.abs(a.angle-b.angle)>1e-8,'割线法需要两处不同攻角和可分辨的升力系数。');
   const test=comparison(a,b,'sweep');
   need(test.block.length===0&&a.config===b.config&&(a.mesh&&a.mesh===b.mesh||a.layout&&a.layout===b.layout)&&a.type==='CFD'&&
     a.orientation&&b.orientation&&a.turbulence?.length&&JSON.stringify(a.turbulence)===JSON.stringify(b.turbulence),'需要同构型、同网格、同模型、同参考量的两次有效 CFD 采样。');
   return {prediction:a.angle+(target-a.cl)*(b.angle-a.angle)/(b.cl-a.cl),
      target,bracket:target>=Math.min(a.cl,b.cl)&&target<=Math.max(a.cl,b.cl),
      slope:(b.cl-a.cl)/(b.angle-a.angle),windowAccepted:test.converged,advisory:true};
 }
 function forces(text,name){
   const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/),results=[];
   const official=/^TITLE\s*=/.test(lines[0])&&/F6 tests/i.test(lines[0])&&/Total forces/i.test(lines[0]);
   const add=(config,lot,x,mach,re,angle,cd,cl,cm)=>{
     need(['WB','WBNP'].includes(config)&&[lot,x,mach,re,angle,cd,cl,cm].every(good)&&pos(mach)&&pos(re),'风洞极曲线行无效。');
     results.push({name:name.slice(0,95),config,lot,point:x,mach,re:re*1e6,angle,cd,cl,cm,ld:cd>0?cl/cd:null,cl2:cl*cl,
       type:'tunnel',eligible:true,pressureBasis:'unverified',extent:'tunnel',axis:'aero',source:null});
   };
   if(official){
     const head=lines.slice(1,lines.findIndex(l=>/^ZONE/i.test(l))).join(' ');
     need(/CDc drag/.test(head)&&/CLc lift/.test(head)&&/CMAAc pitching moment/i.test(head),'需要实验阻力、升力及气动轴力矩。');
     const config=/long nacell/i.test(lines[0])?'WBNP':/clean/i.test(lines[0])?'WB':'';
     let expected=0;
     for(const line of lines.slice(1)){
       if(/^ZONE/i.test(line)){const n=/\bI\s*=\s*(\d+)/i.exec(line);need(n,'Zone size');expected+=Number(n[1]);continue}
       if(!/^\s*\d/.test(line))continue;
       const a=line.trim().split(/\s+/).map(Number);need(a.length===16&&a.every(good),'DPW 力表须有 16 个有效列。');
       add(config,a[0],a[2],a[3],a[8],a[9],a[13],a[14],a[15]);
     }
     need(expected===results.length,'力表条数与原分区不一致。');
   }else{
     const head=lines[0].toLowerCase().trim().split(',').map(x=>x.trim());
     const keys=['config','lot','point','mach','re_million','alpha_deg','cd','cl','cm_aero'].map(k=>head.indexOf(k));
     need(keys.every(i=>i>=0)&&head.length===new Set(head).size,'CSV 需要 config,lot,point,Mach,Re_million,Alpha_deg,CD,CL,CM_aero');
     for(const line of lines.slice(1)){
        const v=line.split(',').map(x=>x.trim());
        need(v.length===head.length&&keys.every(i=>v[i]!==''),'缺少力表数值');
        add(v[keys[0]].replace('WBPN','WBNP'),...keys.slice(1).map(i=>Number(v[i])));
     }
   }
   need(results.length>0&&results.length<=4000,'风洞力表为空或超限');return results;
 }
 const api={collect,loads,forces,comparison,secant};
 if(node)module.exports=api;else root.CFDPolar=api;
})(globalThis);
