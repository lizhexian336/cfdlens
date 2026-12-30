/* Offline case authoring. No imports from any evaluator. */
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {digest,need,caseRecord}=require('../../knowledge/schemas/validate.cjs');
const expectations=require('./expectations.cjs');
const root=path.resolve(__dirname,'../../knowledge');
function writeOnce(rel,value){
 const filename=path.join(root,rel);
 need(filename.startsWith(root+path.sep),'library path');
 const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n');
 fs.mkdirSync(path.dirname(filename),{recursive:true});
 if(fs.existsSync(filename))need(fs.readFileSync(filename).equals(bytes),'Refusing to replace frozen evidence '+rel);
 else fs.writeFileSync(filename,bytes,{flag:'wx'});
 return digest(bytes);
}
const families={
 CONV:['外流载荷与方程','迭代窗口尚有未衰减分量','采样间隔、起始段或残差尺度不同','逐段核对监视器，分开比较载荷和方程。'],
 FORCE:['气动力与报告定义','选面、物理分项或参考量不一致','附加力项、单位或采样时间不同','检查报告对象与受力方向，同一时间重算各分量。'],
 MESH:['网格设计与质量','局部尺度或壁面控制和工况不匹配','局部截断、不同网格族或目标范围改变','核实实际网格和局部模型，在保持其他条件相同时比较。'],
 SHOCK:['可压缩外流','局部可压缩效应或压力恢复','离散振荡、驻点、采样稀疏或其他非连续信号','对照同站上下游状态、密度与速度，核对原始剖面。'],
 THERMAL:['热力学与控制体','参考状态、边界通量或热源遗漏','存储项或能量模型改变','核实单位和控制体，保留带符号通量并核对能量来源。'],
 DATA:['数据治理','不同采样段、存储键或单位混用','文件截断或上游格式变化','核实原件摘要与字段定义，保留原始行号。'],
 BENCH:['数值验证','离散误差、基准定义或工况不同','测量分辨率与模型差异','对齐独立基准并报告有效支持数量。']
};
function author(n,key,input,options={}){
 const e=expectations.find(t=>t.n===n)||options.definition;
 need(e,'no scenario definition');
 const category=e.category;
 const [field,cause,alternative,action]=families[category];
 const source=input.source||{},type=options.type||'E',role=options.role||'fault',label=options.label||'positive';
 const measure=label==='unlabelled'?'unlabelled':e.measure;
 const id='CFDLENS-'+category+'-'+String(n).padStart(3,'0')+'-'+key;
 const family=options.family||'analytic-'+category.toLowerCase();
 const dir=role==='control'?'controls':'cases';
 const rel='evidence/'+id+'.json',sha=options.inputDigest||writeOnce(rel,input);
 const expected=label==='positive'?[e.id]:[],forbidden=label==='positive'||label==='unlabelled'?[]:[e.id];
 const raw=[{uri:options.inputURI||'store://'+rel,sha256:sha,kind:options.kind||'materialized_input',locator:'$'},...(options.anchors||[])];
 const mode=({fault:'故障',control:'正常对照',missing:'缺证',counterexample:'反例',boundary:'边界',unlabelled:'未决',observation:'观测',benchmark:'基准'})[role];
 const result=({positive:e.fact,negative:'不应触发「'+e.title+'」',abstain:'保留证据缺口，禁止作肯定或否定判断',inapplicable:'当前假设不适用',unlabelled:'仅记录现象，禁止自动确认物理根因'})[label];
 const m=input.mesh||{},summary={};
 for(const k of ['id','cells','dimension','quality','topology','extent','global','family','scope'])if(m[k]!=null)summary[k]=m[k];
 const rec={
   case_id:id,version:options.version||'1.0.0',title:options.title||e.title+' · '+mode,
   category,domain:options.domain||field,solver:source.solver||'analytical',solver_version:source.version??null,
   geometry:input.geometry||{},physical_model:input.model||{},boundary_conditions:input.boundaries||[],
   operating_conditions:input.quantities||{},mesh_information:summary,
   source_type:type,source_reference:options.source||'verification/fixtures/development.cjs · '+String(n),
   raw_evidence:raw,observed_symptoms:options.observations||[options.note||result],
   expected_behavior:options.expect||result,actual_behavior:options.note||result,
   possible_causes:label==='negative'||label==='inapplicable'?[]:options.causes||[cause],
   confirmed_root_cause:options.confirmed||null,alternative_explanations:options.alternatives||[e.against,alternative],
   corrective_actions:options.actions||[action],before_after_comparison:options.delta||null,
   required_fields:options.required||e.needs,diagnostic_rules:[e.id,...(options.related||[])],
   expected_findings:expected,forbidden_findings:forbidden.concat(options.forbidden||[]),
   applicable_scope:options.scope||field+' · '+e.title,
   limitations:options.limits||['人工构造用于核对规则。未验证任何真实设计或求解器精度。'],
   validation_status:options.status||'REFERENCE',confidence_basis:options.confidence||'根据输入的解析构造和预登记的条件核对。',
   checksum:sha,regression_test_id:'REG-'+id.slice(8),family,group:options.group||family,
   partition:options.partition||'development',role,target:e.id,label,evidence_grade:options.grade||'构造可复算',
   cause_evidence:options.cause_evidence||[],native_project:options.native||null,origin:options.origin||'synthetic',
   injection:options.injection||null,measurement:measure
 };
 caseRecord(rec);
 if(options.cardOnly)return rec;
 const file=dir+'/'+id+'.json';
 return {id,file,record_sha256:writeOnce(file,rec),input_sha256:sha,target:e.id,partition:rec.partition};
}
function index(){
 const items=[],sets=new Map(),duplicates=new Set(),tests=new Set(),labels={};
 for(const dir of ['cases','controls']){
  for(const name of fs.readdirSync(path.join(root,dir)).sort()){
   if(!name.endsWith('.json'))continue;
   const file=dir+'/'+name,b=fs.readFileSync(path.join(root,file)),r=caseRecord(JSON.parse(b));
   need(!duplicates.has(r.case_id)&&!tests.has(r.regression_test_id)&&r.case_id+'.json'===name,'Duplicate record');
   duplicates.add(r.case_id);tests.add(r.regression_test_id);
   for(const key of ['family:'+r.family,'group:'+r.group,'sha:'+r.checksum,...(r.native_project?['project:'+r.native_project]:[])]){
     need(!sets.has(key)||sets.get(key)===r.partition,'partition leakage '+key);sets.set(key,r.partition);
   }
   if(r.raw_evidence[0].uri.startsWith('store://'))
     need(digest(fs.readFileSync(path.join(root,r.raw_evidence[0].uri.slice(8))))===r.checksum,'input checksum');
   items.push({case_id:r.case_id,version:r.version,category:r.category,solver:r.solver,source_type:r.source_type,
      role:r.role,target:r.target,group:r.group,family:r.family,partition:r.partition,file,sha256:digest(b),input:r.checksum});
   labels[r.case_id]=[r.target,r.label,r.measurement,r.expected_findings,r.forbidden_findings];
  }
 }
 items.sort((a,b)=>a.case_id.localeCompare(b.case_id,'en'));
 const hash=digest(Buffer.from(JSON.stringify(items))),truth=digest(Buffer.from(JSON.stringify(labels)));
 const cohort={schema:'CFDLens.CaseIndex/1',version:'1.0.0',sha256:hash,label_hash:truth,items};
 const folder=path.join(root,'index');fs.mkdirSync(folder,{recursive:true});
 const filename=path.join(folder,'catalog.json');
 if(fs.existsSync(filename)){
  const prior=JSON.parse(fs.readFileSync(filename));
  if(prior.sha256!==hash){
   const prev=new Map(items.map(p=>[p.case_id,p.sha256]));
    need(prior.items.every(x=>prev.get(x.case_id)===x.sha256),'an existing record changed; give revisions a fresh ID');
    writeOnce('manifests/index-'+prior.sha256+'.json',prior);
    cohort.version='1.0.'+String(Number(prior.version.split('.')[2])+1);
  }else return prior;
 }
 fs.writeFileSync(filename,JSON.stringify(cohort,null,2)+'\n');
 return cohort;
}
module.exports={author,index,writeOnce,root,expectations};
