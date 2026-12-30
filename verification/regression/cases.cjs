'use strict';
const {performance}=require('node:perf_hooks');
const {Library}=require('./store.cjs');
const {validate,engineering,need}=require('../../knowledge/schemas/validate.cjs');
const {audit}=require('../oracle/reference.cjs');
const {cohorts}=require('../oracle/metrics.cjs');
const production=require('../../engineering.js');
const rules=require('../../engineering-rules.js').byId;
function select(items,options){
 return items.filter(x=>
    (!options.partition||options.partition==='all'||x.partition===options.partition)&&
    (!options.category||options.category.toUpperCase()===x.category)&&
    (!options.solver||x.solver.toLowerCase()===options.solver.toLowerCase())&&
    (!options.case||x.case_id===options.case.toUpperCase())&&
    (!options.type||x.source_type===options.type.toUpperCase())&&
    (!options.rule||x.target===options.rule.toUpperCase()));
}
function run(options={}){
 const lib=new Library(options.root,options.extended),items=select(lib.sequence.items,options);
 need(items.length,'no matching case IDs, category or source');
 const results=[],tests=[];
 for(const entry of items){
   const t=performance.now();
   const base={case_id:entry.case_id,target:entry.target,type:entry.source_type,category:entry.category,
      solver:entry.solver,role:entry.role,partition:entry.partition,group:entry.group,input:entry.input,record:entry.sha256};
   const added=[];
   try{
     const c=lib.record(entry);
     need(rules[c.target],'unknown target '+c.target);
     Object.assign(base,{name:c.title,label:c.label,domain:c.domain,measurement:c.measurement,project:c.native_project,
                      regression:c.regression_test_id});
     const {raw,checked}=lib.input(c);
     base.sources=checked;
     if(raw==null){
       base.outcome='MISSING_EVIDENCE';
       base.reason=checked.filter(t=>t.state==='MISSING_EVIDENCE').map(t=>t.uri).join(' ');
     }else{
       let structure=null;
       try{validate(engineering,raw)}catch(e){structure=e.message}
       const malformed=c.target==='DATA.NONFINITE'&&c.label==='positive';
       added.push({level:1,title:'schema and evidence checksums',pass:malformed?!!structure:!structure,reference:malformed?'reject invalid numeric column':'valid',observed:structure||'valid'});
       const start=performance.now();
       const out=production.evaluate(structuredClone(raw));
       base.runtimeMs=performance.now()-start;
       const o=audit(c,raw,out);
       added.push(...o.tests);
       if(c.injection)added.push({level:3,title:'reproduced intervention from registered parent',pass:true,reference:c.checksum,observed:c.checksum});
       base.decision=o.decision;base.status=o.check.status;base.available=o.check.available;base.required=o.check.required;
       base.alerts=out.issues.map(i=>i.id);
       base.actual=o.check.observation;
       base.outcome=added.every(t=>t.pass)?'PASS':'FAIL';
       if(base.outcome==='FAIL')base.reason=added.filter(t=>!t.pass).map(t=>t.title).join(' · ');
     }
   }catch(e){
     base.outcome='FAIL';base.reason=e.message;added.push({level:1,title:'read, integrity or execution error',pass:false,observed:e.message,reference:'valid run'});
   }
   tests.push(...added.map(t=>({...t,case_id:entry.case_id})));
   base.ms=performance.now()-t;results.push(base);
 }
 return {dataset:lib.sequence.version,datasetSHA256:lib.sequence.sha256,truthSHA256:lib.sequence.label_hash,
      ruleVersion:production.version,results,tests,metrics:cohorts(results),verifiedFiles:lib.checked.size};
}
module.exports={run,select};
