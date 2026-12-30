'use strict';
// A dependency-free validator for the exact draft 2020-12 keywords in our
// schemas. Fail closed if an unsupported assertion is added to a schema.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const load=n=>JSON.parse(fs.readFileSync(path.join(__dirname,n+'.schema.json'),'utf8'));
const caseSchema=load('case'),engineering=load('engineering');
const supported=new Set(['$id','$schema','description','title','const','enum','type','required','properties',
  'additionalProperties','minProperties','maxProperties','items','maxItems','minItems','maxLength','minLength',
  'pattern','minimum','maximum','uniqueItems']);
const obj=t=>t!==null&&typeof t==='object'&&!Array.isArray(t);
const need=(x,reason)=>{if(!x)throw Error(reason)};
function schemaRules(s){
 for(const k of Object.keys(s))need(supported.has(k),'Unsupported schema keyword '+k);
 for(const c of Object.values(s.properties||{}))schemaRules(c);
 if(s.items)schemaRules(s.items);
 if(obj(s.additionalProperties))schemaRules(s.additionalProperties);
}
[caseSchema,engineering].forEach(schemaRules);
function type(v,t){
 if(t==='integer')return Number.isSafeInteger(v);
 if(t==='number')return Number.isFinite(v);
 if(t==='object')return obj(v);
 if(t==='array')return Array.isArray(v);
 if(t==='null')return v===null;
 return typeof v===t;
}
function validate(s,v,at='$'){
 if(s.type)need([].concat(s.type).some(t=>type(v,t)),at+' type');
 if('const'in s)need(s.const===v,at+' const');
 if(s.enum)need(s.enum.includes(v),at+' enum');
 if(typeof v==='number')need(Number.isFinite(v)&&v>=(s.minimum??-Infinity)&&v<=(s.maximum??Infinity),at+' bounds');
 if(typeof v==='string'){
   need(v.length>=(s.minLength||0)&&v.length<=(s.maxLength??Infinity),at+' length');
   if(s.pattern)need(new RegExp(s.pattern).test(v),at+' pattern');
 }
 if(Array.isArray(v)){
   need(v.length>=(s.minItems||0)&&v.length<=(s.maxItems??Infinity),at+' size');
   if(s.uniqueItems)need(new Set(v.map(x=>JSON.stringify(x))).size===v.length,at+' duplicates');
   if(s.items)v.forEach((x,i)=>validate(s.items,x,at+'['+i+']'));
 }
 if(obj(v)){
   for(const k of s.required||[])need(Object.hasOwn(v,k),at+' missing '+k);
   const keys=Object.keys(v);
   need(keys.length>=(s.minProperties||0)&&keys.length<=(s.maxProperties??Infinity),at+' properties');
   for(const k of keys){
     need(!['__proto__','constructor','prototype'].includes(k),at+' forbidden key');
     if(Object.hasOwn(s.properties||{},k))validate(s.properties[k],v[k],at+'.'+k);
     else if(s.additionalProperties===false)throw Error(at+' unexpected '+k);
     else if(obj(s.additionalProperties))validate(s.additionalProperties,v[k],at+'.'+k);
   }
 }
 return v;
}
function caseRecord(c){
 validate(caseSchema,c);
 const fields=['expected_findings','forbidden_findings','diagnostic_rules','required_fields'];
 for(const k of fields)need(c[k].length===new Set(c[k]).size,c.case_id+' duplicate '+k);
 need(c.diagnostic_rules.includes(c.target),'unregistered test target');
 need(!c.expected_findings.some(f=>c.forbidden_findings.includes(f)),'contradictory findings');
 need(c.checksum===c.raw_evidence[0].sha256,'primary evidence identity differs');
 if(c.label==='positive')need(c.expected_findings.includes(c.target),'positive without target');
 if(['negative','abstain','inapplicable'].includes(c.label))need(c.forbidden_findings.includes(c.target),'missing negative assertion');
 if(c.source_type==='F')need(c.confirmed_root_cause===null&&c.label==='unlabelled','unresolved anomaly cannot have truth labels');
 if(c.label==='unlabelled')need(c.measurement==='unlabelled','unlabelled sample in accuracy cohort');
 if(c.confirmed_root_cause)need(c.cause_evidence.length>0&&c.before_after_comparison&&c.validation_status==='ADJUDICATED','missing causal support');
 if(c.source_type==='D')need(c.injection?.parent_sha256&&c.injection?.operator&&c.before_after_comparison,'no injection trace');
 if(c.source_type==='E'||c.source_type==='D')need(!c.native_project,'simulation count contamination');
 if(c.native_project)need(c.raw_evidence.some(t=>t.kind==='native_archive'||t.kind==='native_log'),'native anchor required');
 for(const t of c.raw_evidence)need(/^(?:store|local|ref):\/\/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(t.uri)&&
    !t.uri.includes('..'),'unsuitable evidence URI');
 return c;
}
module.exports={validate,caseRecord,engineering,caseSchema,digest,need,obj};
