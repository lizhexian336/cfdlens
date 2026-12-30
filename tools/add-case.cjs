#!/usr/bin/env node
/* Add one independent case to the private operator library, without changing
 * the sealed release dataset. No production rule is evaluated in this process. */
'use strict';
const {Library}=require('../verification/regression/store.cjs');
const {admit}=require('../verification/regression/extensions.cjs');
function main(args){
  const help='node tools/add-case.cjs --input engineering.json --native original.sim --review adjudication.json --evidence-root private-directory';
  if(args.includes('--help')){console.log(help);return}
  const opt={};
  for(let i=0;i<args.length;i+=2){
     const key=args[i].slice(2);
     if(!args[i].startsWith('--')||!['input','native','review','evidence-root'].includes(key)||!args[i+1]||opt[key])throw Error(help);
     opt[key]=args[i+1];
  }
  if(!opt.input||!opt.native||!opt.review||!opt['evidence-root'])throw Error(help);
  const key=opt['evidence-root'];
  const record=admit(new Library(key,true),opt),lib=new Library(key,true);
  const item=lib.catalog.get(record.case_id);
  if(!item||!lib.input(lib.record(item)).raw)throw Error('Evidence recheck failed');
  console.log(JSON.stringify({...record,dataset:lib.sequence.version,datasetSHA256:lib.sequence.sha256},null,2));
}
if(require.main===module)try{main(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=2}
module.exports={main};
