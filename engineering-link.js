/* Bind the structural, numerical and spatial checks to one accepted local record. */
'use strict';
(function(root){
 const node=typeof module!=='undefined'&&module.exports;
 const D=node?require('./engineering-data.js'):root.CFDEngineeringData;
 const Spatial=node?require('./engineering-space.js'):root.CFDSpaceAudit;
 const Aero=node?require('./aero-core.js'):root.CFDAeroCore;
 function attach(doc,original){
   const d=D.fromRecord(doc,original);
   if(doc.nativeEvidence){
     const e=doc.nativeEvidence;
     if(e.mesh)d.mesh={...d.mesh,...e.mesh};
     d.integrity.expressions=e.expressions;
     d.source.version=e.version;
     if(e.regime==='steady')d.model.regime='steady';
     if(Array.isArray(e.modelGroups)&&e.modelGroups.length===1){
        const names=e.modelGroups[0];
        d.model.id=names.join('+');
        if(names.includes('IdealGasModel'))d.model.compressible=true;
        if(names.includes('ConstantDensityModel'))d.model.compressible=false;
     }
     d.trace.push({operation:'read-only native entity verification',identity:e.mesh?.algorithm||null,sha256:e.source});
   }
   if(doc.nativeEvidenceRejected){d.integrity.complete=false;d.trace.push({operation:'native digest or registration rejected'})}
   const p=doc.post,refs=p?.references||{};
   if(doc.inputVerdict&&original?.schema==='FoamLab.Result/1'){
     d.integrity={...d.integrity,reportSHA:doc.fileDigest??null};
   }
   if(doc.replay){
     const t=doc.replay;
     if(Number.isInteger(t.saved))d.integrity.fieldStep=t.saved;
     if(Number.isInteger(t.last))d.integrity.logStep=t.last;
     if(t.temperature?.stopped)d.trace.push({operation:'stored-thermal-stop',evidence:t.temperature.stopped});
   }
   if(d.reference&&D.val(d,'gauge')!=null&&D.val(d,'datum')!=null)d.reference.pressureDatum='static';
   if(D.finite(refs.flow_angle_xz)&&!d.quantities.alpha){
     d.quantities.alpha=D.quantity('alpha',{value:refs.flow_angle_xz,unit:'deg',from:'derived from XZ velocity, not an independent angle witness'});
     // Never compare a direction to an angle derived from that same vector.
     d.axes.convention=null;
   }
   if(p?.wall||p?.planes?.length)Spatial.rowsFromArchive(d,doc,original);
   if(p?.wall&&Array.isArray(p.tables)&&p.tables.length&&p.wall.f?.cp){
     const signals=[],warnings=[];
     for(const t of p.tables.slice(0,24)){
       const part=p.wall.boundaries.indexOf(t.boundary);if(part<0)continue;
       try{
          const profile=Aero.profile(p.wall,part,t.y,p.tables,'native');
          for(const side of ['upper','lower']){
             const v=profile[side].segments;const field=v.map(q=>p.wall.f.cf?.[q.index]??null);
             const s={station:String(t.table),y:t.y,side,x:v.map(u=>u.xc),cp:v.map(u=>u.cp),
               le:profile.le,te:profile.te,origin:'saved-plane-face-segments',faceIds:v.map(u=>u.face),
               faceOffsets:v.map(u=>u.index),boundary:t.boundary,source:doc.identity,step:doc.step,table:t.table,
               machSource:'unknown'};
             if(field.every(D.finite))s.cf=field;
             signals.push(s);
          }
       }catch(e){warnings.push(String(e.message).slice(0,130))}
     }
     if(signals.length){
       d.signals=signals;d.trace.push({operation:'physical Cp on original face segments',surfaces:signals.length,
         tableIdentity:'Saved station tables; extraction iteration is not separately stamped',warnings});
     }
   }
   if(doc.mesh?.values){
     const v=doc.mesh.values,law=v.mode?.value;
     const prism={mode:law??null,rate:v.r?.value??null};
     if(v.H)prism.height={value:v.H.value,unit:v.H.unit,from:v.H.field||'mesh control'};
     d.mesh.prism=prism;
   }
   return D.normalize(d);
 }
 function sample(doc){
   if(doc.engineering)return D.normalize(doc.engineering);
   const d=D.fromRecord(doc);
   if(Array.isArray(doc.values)&&doc.maps){
     d.source.solver=doc.family==='V1'||doc.family==='T17'?'STAR-CCM+':d.source.solver;
     d.source.kind='foamlab';
     if(['V1','T17'].includes(doc.family)){
       d.source.version='2510';d.model.regime='steady';d.geometry.extent=doc.family==='T17'?'half':'full';
       d.geometry.id=doc.family;d.review.windowKind='steady';d.review.residualLimit=.001;
       d.trace.push({operation:'packaged example',basis:'DATA.md, stored normalized histories'});
       for(const v of d.history.equations)v.kind='normalized';
     }
   }
   return D.normalize(d);
 }
 const api={attach,sample};
 if(node)module.exports=api;else root.CFDEngineeringLink=api;
})(globalThis);
