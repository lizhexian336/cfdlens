#!/usr/bin/env node
/* Run from the root of a clean CFDLens directory. No npm dependencies. */
'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const read=k=>fs.readFileSync(k,'utf8').replace(/\r\n/g,'\n');
const icon='data:image/svg+xml;base64,'+Buffer.from(read('mark.svg')).toString('base64');
const rules=[];
let html=read('index.html').replaceAll('src="mark.svg"','src="'+icon+'"').replace('href="mark.svg"','href="'+icon+'"');
const css=read('style.css')+'\n'+read('guide.css');
assert(!/<\/style/i.test(css));
html=html.replace(/<link rel="stylesheet" href="guide\.css\?v=\d+">/,'')
  .replace(/<link rel="stylesheet" href="style\.css\?v=\d+">/,()=>'<style>'+css+'</style>');
html=html.replace(/<script src="([a-z-]+\.js)(?:\?v=\d+)?"><\/script>/g,(_m,k)=>{
 assert(['review.js','io.js','field.js','samples.js','app.js','foam-log.js','diagnostics.js','observations.js','guide.js'].includes(k));
 let js=read(k);
 if(k==='samples.js'){
   const parts=JSON.parse(read('release/web-files.json')).filter(x=>x.endsWith('-wall.js')||x.endsWith('-cut.js'));
   assert.equal(parts.length,6);
   for(const name of parts)js+='\n'+read(name);
 }
 assert(!/<\/script/i.test(js));
 rules.push("'sha256-"+crypto.createHash('sha256').update(js).digest('base64')+"'");
 return '<script>'+js+'</script>';
});
assert.equal(rules.length,9);
html=html.replace("script-src 'self'","script-src "+rules.join(' '));
assert(!html.includes('script src=')&&!html.includes('rel="stylesheet"'));
const file=process.argv[2]||'CFDLens.html';
fs.writeFileSync(file,html,{flag:'wx'});
console.log(crypto.createHash('sha256').update(html).digest('hex'),file);
