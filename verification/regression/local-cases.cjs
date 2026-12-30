'use strict';
const {Library,home,read,fileHash,clean}=require('./store.cjs');
const {admit}=require('./extensions.cjs');
const fs=require('node:fs'),path=require('node:path');
const {run:cases}=require('./cases.cjs');
function run(folder,options={}){
 const lib=new Library(options.root),entry=lib.catalog.get('CFDLENS-CONV-001-B-DLR13');
 const audit=lib.record(entry),original=lib.resolve('local://witness/DLR13');
 const rows=[],test=(title,observed,reference,pass=observed===reference)=>rows.push({level:1,title,observed,reference,pass});
 if(!original||!fs.existsSync(original))return [{level:1,title:'Local extension native source',missing:true}];
 const root=path.join(folder,'drafts');
 fs.mkdirSync(root,{recursive:true});
 const native=audit.raw_evidence.find(t=>t.kind==='native_archive'),file=lib.resolve(audit.raw_evidence[0].uri);
 const witness=read(file);
 if(!witness.reference?.reports?.length&&!witness.history?.cl)throw Error('Missing monitor evidence');
 const props={schema:'CFDLens.Adjudication/1',target:'FORCE.CLOSURE',key:'READ-ONLY-PRACTICE',
   type:'F',label:'unlabelled',project:audit.native_project,domain:audit.domain,
   title:'Local replay exercise · previously registered DLR-F6',
   nativeSHA256:native.sha256,locator:native.locator,scope:'Same source and same project as the anchor case.',
   observation:'Existing pressure and shear monitors inspected for data intake only.',
   limit:'No independent physical failure label. Not an additional engineering project.',
   basis:'Read-only registration exercise using previously identified native evidence.'};
 const sourceHash=fileHash(path.join(home,'knowledge/index/catalog.json'));
 const attempt=(key,change,expected)=>{
    const review=path.join(folder,key+'.private.json');
    fs.writeFileSync(review,JSON.stringify({...props,...change},null,2),{flag:'wx'});
    try{
      const r=admit(new Library(root,true),{input:file,native:original,review});
      test('registration '+key,r.case_id,expected);
    }catch(e){
      test('registration '+key,e.message,String(expected),expected instanceof RegExp&&expected.test(e.message));
    }
 };
 attempt('bad-digest',{nativeSHA256:'9'.repeat(64)},/Native hash/);
 attempt('unlabelled',{label:'positive'},/unlabelled/);
 attempt('no-basis',{type:'B',label:'positive'},/independent/);
 attempt('split',{project:'NotAnotherProject'},/split/);
 const id='CFDLENS-FORCE-014-F-READ-ONLY-PRACTICE';
 attempt('accepted',{},id);
 if(rows.at(-1).pass){
   const checks=cases({root,extended:true,case:id});
   test('New record actually replayed',checks.results[0].outcome,'PASS');
   test('Unreviewed case excluded from performance denominator',checks.metrics.byOrigin[0].labelled,0);
   test('Project identity retained',checks.results[0].group,audit.group);
   attempt('duplicate',{},/Duplicate ID/);
   test('Extension seal rechecked',fileHash(clean(root,'extensions/'+id+'/case.json')),checks.results[0].record);
 }
 test('Frozen catalogue unchanged after authoring',fileHash(path.join(home,'knowledge/index/catalog.json')),sourceHash);
 return rows;
}
module.exports={run};
