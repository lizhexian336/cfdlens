'use strict';
/*
 * Independent H2 intake: registered projects not used for rule development.
 * One response per unique normalized checkMesh payload in each input family.
 * The case-level label means only an explicit failed mesh check.
 */
const path=require('node:path'),fs=require('node:fs');
const {Library,read,fileHash}=require('./store.cjs');
const {score}=require('../oracle/metrics.cjs');
const A=require('../../engineering-import.js'),E=require('../../engineering.js');
const pin='f9ca7ca38f6ad844d805d8d9f950262d28f55b32d17a8f992c7b563ebdc941dc';
function run(options={}){
 const lib=new Library(options.root);
 const root=lib.external&&path.join(lib.external,'holdout-mesh');
 if(!root||!fs.existsSync(path.join(root,'registered.json')))return {tests:[{level:4,missing:true,title:'H2 mesh intake',reference:pin}]};
 const f=path.join(root,'registered.json');
 if(fileHash(f)!==pin)throw Error('H2 input manifest changed');
 const records=read(f),locations=read(path.join(root,'locations.json'));
 const results=[],tests=[];
 for(const o of records){
   const file=locations[o.key];
   const title='H2 / '+o.key;
   if(!file||!path.isAbsolute(file)||/^[/\\]{2}/.test(file)||path.basename(file)!=='log.checkMesh'||!fs.existsSync(file)){
      tests.push({level:4,missing:true,title,reference:o.hash});continue;
   }
   const st=fs.lstatSync(file);
   if(!st.isFile()||st.size>12*1024**2||fileHash(file)!==o.hash)throw Error('H2 file changed '+o.key);
   const t=performance.now();
   const item={group:o.group,input:o.hash,role:'mesh check',target:'MESH.QUALITY',type:'B',measurement:'fault',label:o.label,project:o.group};
   let observed;
   try{
      const doc=A.openFoam(fs.readFileSync(file,'utf8'),'log.checkMesh',o.hash);
      const q=E.evaluate(doc).checks.find(x=>x.id==='MESH.QUALITY');
      const decision=q.alert?'positive':q.status==='PASS'?'negative':'abstain';
      observed=decision;
      Object.assign(item,{decision,required:q.required,available:q.available,ms:performance.now()-t,status:q.status});
   }catch(e){item.error=e.message.slice(0,160);observed='error'}
   if(item.label==='UNLABELLED')item.label='unlabelled';
   const match=item.label==='unlabelled'?observed!=='error':item.label===observed;
   item.outcome=match?'PASS':'FAIL';results.push(item);
   tests.push({level:4,title,pass:match,observed,reference:item.label});
 }
 return {schema:'CFDLens.NamedMeshChecks/1',pin,results,overall:score(results),
    byFamily:[...new Set(results.map(t=>t.group))].map(group=>({group,...score(results.filter(t=>t.group===group))})),tests};
}
module.exports={run,pin};
if(require.main===module){
 const r=run();console.log(r.overall,r.tests.filter(t=>!t.pass));
 if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(r,null,2),{flag:'wx'});
 if(r.tests.some(t=>!t.pass))process.exitCode=1;
}
