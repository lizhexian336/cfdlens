/* Sequential processes keep the peak working set below a combined browser build. */
'use strict';
const {spawnSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const files=require('../release/web-files.json');
const entry=fs.readFileSync(path.join(root,'index.html'),'utf8');
for(const name of files){
  assert.ok(fs.existsSync(path.join(root,name)),name);
  if(!/-(?:wall|cut)\.js$/.test(name)&&name!=='index.html')assert.ok(entry.includes(name),name);
}
const version=fs.readFileSync(path.join(root,'desktop/VERSION'),'utf8').trim();
assert.equal(version,fs.readFileSync(path.join(root,'release/WEB_VERSION'),'utf8').trim());
assert.ok(entry.includes('Web v'+version));
assert.ok(entry.includes('CFDLens-Desktop-'+version+'-win-x64.zip'));
for(const test of ['check','diagnostics','physics','foam-log','import-evidence','mesh','mesh-link','mesh-zones','mesh-plots','wall-feedback']){
 const run=spawnSync(process.execPath,[path.join(__dirname,test+'.cjs')],{cwd:root,stdio:'inherit',timeout:120000});
 if(run.error)throw run.error;
 if(run.status!==0)process.exit(run.status||1);
}
console.log('Verified CFDLens '+version+' assets, original review, diagnosis, archive compatibility and mesh worksheets.');
