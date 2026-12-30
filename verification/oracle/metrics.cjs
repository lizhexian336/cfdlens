'use strict';
// One predeclared question per case, not one count per curve, cell, row or alert.
const div=(x,y)=>y>0?x/y:null;
function score(rows){
 const z={records:rows.length,run:0,positive:0,negative:0,unlabelled:0,expectedAbstentions:0,excludedByScope:0,
   TP:0,TN:0,FP:0,FN:0,missing:0,error:0,abstained:0,positiveWithheld:0,negativeWithheld:0,
   requiredFields:0,presentFields:0,elapsedMs:0,projects:new Set(),groups:new Set()};
 for(const r of rows){
   z.groups.add(r.group);if(r.project)z.projects.add(r.project);
   z.elapsedMs+=r.ms||0;
   if(r.outcome==='MISSING_EVIDENCE')z.missing++;
   if(!r.decision||r.decision==='absent'){
     if(r.outcome==='FAIL')z.error++;
     continue;
   }
   z.run++;
   z.requiredFields+=r.required;z.presentFields+=r.available;
   if(r.label==='unlabelled')z.unlabelled++;
   if(r.label==='abstain')z.expectedAbstentions++;
   if(r.label==='inapplicable')z.excludedByScope++;
   if(r.label!=='inapplicable'&&['abstain','inapplicable'].includes(r.decision))z.abstained++;
   if(['benchmark','unlabelled'].includes(r.measurement))continue;
   if(r.label==='positive'){
     z.positive++;
     if(r.decision==='positive')z.TP++;else if(r.decision==='negative')z.FN++;else z.positiveWithheld++;
   }
   if(r.label==='negative'){
     z.negative++;
     if(r.decision==='negative')z.TN++;else if(r.decision==='positive')z.FP++;else z.negativeWithheld++;
   }
 }
 const {TP,TN,FP,FN}=z;
 return {...z,projects:z.projects.size,groups:z.groups.size,precision:div(TP,TP+FP),recall:div(TP,TP+FN),
   f1:div(2*TP,2*TP+FP+FN),falsePositiveRate:div(FP,FP+TN),falseNegativeRate:div(FN,FN+TP),
   evidenceCoverage:div(z.presentFields,z.requiredFields),abstentionRate:div(z.abstained,z.run-z.excludedByScope),
   decisionCoverage:div(TP+TN+FP+FN,z.positive+z.negative),conservativeRecall:div(TP,z.positive),
   labelled:z.positive+z.negative,decided:TP+TN+FP+FN};
}
function cohorts(rows){
 function aggregate(dims){
   const m=new Map();
   for(const row of rows){
     const key=JSON.stringify(dims.map(k=>row[k]));
     if(!m.has(key))m.set(key,[]);
     m.get(key).push(row);
   }
   return [...m.values()].map(items=>({...Object.fromEntries(dims.map(k=>[k,items[0][k]])),...score(items)}));
 }
 const unique=['partition','type','measurement'];
 return {byOrigin:aggregate(unique),byDomain:aggregate([...unique,'domain']),byRule:aggregate([...unique,'target']),
   bySolver:aggregate([...unique,'solver'])};
}
module.exports={score,cohorts};
