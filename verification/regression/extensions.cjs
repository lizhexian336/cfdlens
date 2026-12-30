/* Optional, operator-controlled evidence extensions. Authoring and discovery
 * never import the production classifier. The baseline and holdout stay fixed. */
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {validate,caseRecord,engineering,digest,need}=require('../../knowledge/schemas/validate.cjs');
const {author,expectations}=require('../fixtures/library.cjs');
const {clean,fileHash,home}=require('./store.cjs');
const bytes=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const safeId=/^CFDLENS-[A-Z]+-\d{3}-[BF]-[A-Z0-9][A-Z0-9-]{1,30}$/;
function local(file,max,expected) {
   const abs=path.resolve(file);
   need(!/^[/\\]{2}/.test(abs)&&fs.realpathSync.native(abs).toLowerCase()===abs.toLowerCase(),'Direct local file required');
   const st=fs.lstatSync(abs);
   need(st.isFile()&&st.size<=max&&st.size>0&&expected.test(path.basename(abs)),'Not a supported, bounded local input');
   return abs;
}
function small(folder,relative,size){
   const p=clean(folder,relative);
   need(fs.lstatSync(p).size<=size,'Metadata size');
   return fs.readFileSync(p);
}
function rootFolder(lib){
   need(lib.external,'Set --evidence-root to the operator evidence directory');
   const base=path.resolve(lib.external),rel=path.relative(home,base);
   need((rel.startsWith('..'+path.sep)||path.isAbsolute(rel))&&fs.realpathSync.native(base).toLowerCase()===base.toLowerCase()&&
       fs.statSync(base).isDirectory(),'Private evidence must be outside the software tree');
   return clean(base,'extensions');
}
const rawPattern=/^(?:log(?:[.][\w-]+)*|.+[.](?:sim|log|txt|csv|checkMesh|simpleFoam|pimpleFoam|icoFoam))$/i;
function include(lib){
   const root=rootFolder(lib);
   if(!fs.existsSync(root))return;
   const ids=fs.readdirSync(root,{withFileTypes:true}).filter(t=>!t.name.startsWith('.')).sort((a,b)=>a.name.localeCompare(b.name,'en'));
   need(ids.length<=2000,'Extension capacity exceeded');
   if(!ids.length)return;
   const projects=new Map(),sources=new Map(),inputs=new Map(),targets=new Set(),tests=new Set(),truth=[];
   function identity(c){
      need(c.partition==='development','Extensions cannot alter the holdout');
      need(!tests.has(c.regression_test_id),'Repeated regression ID');tests.add(c.regression_test_id);
      if(c.native_project){
        const key=c.native_project.trim().toLowerCase();
        need(!projects.has(key)||projects.get(key)===c.group,'Project split across groups');
        projects.set(key,c.group);
        for(const v of c.raw_evidence.filter(z=>['native_log','native_archive'].includes(z.kind))){
           need(!sources.has(v.sha256)||sources.get(v.sha256)===c.group,'Identical native source in multiple projects');
           sources.set(v.sha256,c.group);
        }
      }
   }
   for(const item of lib.sequence.items){
      const c=lib.record(item);
      if(item.partition==='development')identity(c);
      inputs.set(item.input,c.group);targets.add(item.input+'|'+c.target);
   }
   for(const item of ids){
      const id=item.name;
      need(safeId.test(id)&&item.isDirectory()&&!item.isSymbolicLink()&&!lib.catalog.has(id),'Invalid or duplicate extension folder');
      const directory=clean(root,id);
      const md=JSON.parse(small(directory,'manifest.private.json',32768));
      const card=small(directory,'case.json',262144);
      const c=caseRecord(JSON.parse(card));
      need(md.schema==='CFDLens.LocalCase/1'&&md.id===id&&c.case_id===id&&md.record===digest(card)&&md.input===c.checksum,'Extension seal changed');
      need(['F','B'].includes(c.source_type)&&c.group===c.family&&c.native_project&&c.group==='physical-'+c.native_project&&
         expectations.some(k=>k.id===c.target&&k.category===c.category),'Unrecognised extension or family');
      need(!lib.sequence.items.some(x=>x.partition==='holdout'&&[x.input,x.group,x.family].includes(c.group)),'Holdout group');
      need(!inputs.has(c.checksum)||inputs.get(c.checksum)===c.group,'Repeated inputs across groups');
      need(!targets.has(c.checksum+'|'+c.target),'Duplicate input and target');
      inputs.set(c.checksum,c.group);targets.add(c.checksum+'|'+c.target);
      identity(c);
      const [a,b,h]=c.raw_evidence;
      need(a.uri==='local://extension/'+id+'/input'&&b.uri==='local://extension/'+id+'/native'&&
       (b.kind==='native_log'||b.kind==='native_archive')&&md.native===b.sha256&&c.raw_evidence.length===(c.source_type==='B'?3:2),'Binding mismatch');
      const f=clean(directory,'input.json');
      if(fs.existsSync(f)){
        const raw=JSON.parse(small(directory,'input.json',24*1024**2));validate(engineering,raw);
        need(raw.source.sha256===b.sha256&&raw.source.solver===c.solver,'Source binding changed');
      }
      need(typeof md.path==='string'&&path.isAbsolute(md.path)&&!/^[/\\]{2}/.test(md.path)&&rawPattern.test(path.basename(md.path)),'Unsafe binding');
      if(fs.existsSync(md.path))local(md.path,32*1024**3,rawPattern);
      lib.attachments.set(a.uri,f);lib.attachments.set(b.uri,md.path);
      if(c.source_type==='B'){
        need(h.uri==='local://extension/'+id+'/adjudication'&&h.kind==='independent_assessment'&&md.assessment===h.sha256&&c.label!=='unlabelled','Independent basis required');
        lib.attachments.set(h.uri,clean(directory,'adjudication.json'));
      }
      const entry={case_id:id,version:c.version,category:c.category,solver:c.solver,source_type:c.source_type,role:c.role,
        target:c.target,group:c.group,family:c.family,partition:c.partition,file:'local://extension/'+id+'/record',sha256:md.record,input:c.checksum};
      lib.catalog.set(id,entry);lib.extras.set(id,clean(directory,'case.json'));
      lib.sequence.items.push(entry);
      truth.push([id,c.target,c.label,c.measurement,c.expected_findings,c.forbidden_findings]);
   }
   lib.sequence.version+='+local.'+ids.length;
   lib.sequence.sha256=digest(Buffer.from(JSON.stringify(lib.sequence.items)));
   lib.sequence.label_hash=digest(Buffer.from(JSON.stringify([lib.sequence.label_hash,truth])));
}
function admit(lib,options){
   const folder=rootFolder(lib);
   const input=local(options.input,24*1024**2,/\.json$/i),native=local(options.native,32*1024**3,rawPattern);
   const descriptor=local(options.review,262144,/\.json$/i);
   const rec=JSON.parse(fs.readFileSync(descriptor));
   need(rec.schema==='CFDLens.Adjudication/1','Need a predeclared case description');
   const choice=expectations.find(e=>e.id===rec.target);
   need(choice&&['B','F'].includes(rec.type)&&/^[A-Z0-9][A-Z0-9-]{1,30}$/.test(rec.key),'Unknown target, source class or key');
   for(const k of ['title','observation','project','domain','locator','basis','scope','limit'])
     need(typeof rec[k]==='string'&&rec[k].trim().length>=2&&rec[k].length<=1024,'Required: '+k);
   need(/^[A-Za-z0-9_-]{2,50}$/.test(rec.project),'Use a stable project key');
   const adjudicated=rec.type==='B';
   if(adjudicated)need(['positive','negative','abstain','inapplicable'].includes(rec.label)&&rec.basis.length>=12&&
     ['observed','expected','method'].every(k=>typeof rec.independent?.[k]==='string'&&rec.independent[k].trim().length>=3),
       'B requires a predeclared assessment and independently checked values');
   else need(rec.label==='unlabelled','F is always unlabelled');
   const id='CFDLENS-'+choice.category+'-'+String(choice.n).padStart(3,'0')+'-'+rec.type+'-'+rec.key;
   need(safeId.test(id)&&!lib.catalog.has(id),'Duplicate ID or invalid identifier');
   const raw=JSON.parse(fs.readFileSync(input)),data=raw.schema==='CFDLens.EngineeringEvidence/1'?raw.engineering:raw;
   validate(engineering,data);
   need(['STAR-CCM+','OpenFOAM'].includes(data.source.solver)&&['sim','openfoam','foamlab'].includes(data.source.kind),'Use a solver-bound normalized input');
   const sha=fileHash(native);
   need(data.source.sha256===sha&&rec.nativeSHA256===sha,'Native hash must match both the independent record and the dataset');
   const payload=bytes(data),inputDigest=digest(payload);
   need(payload.length<=24*1024**2,'Normalized packet too large');
   const project='physical-'+rec.project;
   for(const x of lib.sequence.items){
     need(x.input!==inputDigest||x.group===project&&x.target!==rec.target,'Duplicate normalized input or split family');
     if(x.partition==='holdout')continue;
     const prior=lib.record(x);
     if(prior.native_project?.toLowerCase()===rec.project.toLowerCase()||
       prior.raw_evidence.some(y=>['native_archive','native_log'].includes(y.kind)&&y.sha256===sha)){
        need(project===prior.group,'Do not split a family or native archive between projects');
     }
   }
   const uri='local://extension/'+id+'/';
   const anchors=[{uri:uri+'native',sha256:sha,kind:/\.sim$/i.test(native)?'native_archive':'native_log',locator:rec.locator}];
   const assessment=bytes(rec);
   if(adjudicated)anchors.push({uri:uri+'adjudication',sha256:digest(assessment),kind:'independent_assessment',locator:'$.independent'});
   const card=author(choice.n,rec.type+'-'+rec.key,data,{
      cardOnly:true,inputDigest,inputURI:uri+'input',kind:'local_observations',type:rec.type,role:adjudicated?(rec.label==='negative'?'control':'observation'):'unlabelled',
      label:rec.label,native:rec.project,family:project,source:rec.project+' · '+rec.locator,
      status:adjudicated?'VERIFIED_SOURCE':'UNRESOLVED',note:rec.observation,domain:rec.domain,
      expect:rec.independent?.expected,confidence:rec.basis,grade:adjudicated?'Independent operator review':'Unresolved',
      title:rec.title,scope:rec.scope,limits:[rec.limit],anchors,origin:'solver_archive'
   });
   need(card.case_id===id&&bytes(card).length<=262144,'Unbounded metadata');
   const manifest={schema:'CFDLens.LocalCase/1',id,path:native,record:digest(bytes(card)),input:inputDigest,native:sha,
         assessment:digest(assessment),time:new Date().toISOString()};
   fs.mkdirSync(folder,{recursive:true});
   const temp=fs.mkdtempSync(path.join(folder,'.pending-')),dest=clean(folder,id);
   need(!fs.existsSync(dest),'Use a new revision identifier');
   const write=(k,v)=>fs.writeFileSync(path.join(temp,k),v,{flag:'wx'});
   write('case.json',bytes(card));write('input.json',payload);write('adjudication.json',assessment);
   write('manifest.private.json',bytes(manifest));
   need(fileHash(native)===sha,'Native file changed while admitting case');
   fs.renameSync(temp,dest);
   return {case_id:id,type:rec.type,group:project,recordSHA256:manifest.record,inputSHA256:inputDigest};
}
module.exports={admit,include};
