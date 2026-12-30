#!/usr/bin/env node
/* Run from the root of a clean CFDLens directory. No npm dependencies. */
'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const read=k=>fs.readFileSync(k,'utf8').replace(/\r\n/g,'\n');
const icon='data:image/svg+xml;base64,'+Buffer.from(read('mark.svg')).toString('base64');
const rules=[];
let html=read('index.html').replaceAll('src="mark.svg"','src="'+icon+'"').replace('href="mark.svg"','href="'+icon+'"');
const files=JSON.parse(read('release/web-files.json'));
const css=files.filter(x=>x.endsWith('.css')).map(read).join('\n');
assert(!/<\/style/i.test(css));
html=html.replace(/<link rel="stylesheet" href="([a-z-]+\.css)\?v=\d+">/g,(_m,k)=>{
  assert(files.includes(k));return k==='style.css'?'<style>'+css+'</style>':'';
});
html=html.replace(/<script src="([a-z-]+\.js)(?:\?v=\d+)?"><\/script>/g,(_m,k)=>{
 assert(files.includes(k)&&!/-(?:wall|cut)\.js$/.test(k));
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
assert.equal(rules.length,files.filter(k=>k.endsWith('.js')&&!/-(?:wall|cut)\.js$/.test(k)).length);
html=html.replace("script-src 'self'","script-src "+rules.join(' '));
assert(!html.includes('script src=')&&!html.includes('rel="stylesheet"'));
const file=process.argv[2]||'CFDLens.html';
const restricted=read('knowledge-pack.js').includes('"private":true');
assert(!restricted||file.endsWith('.private.html'),'Restricted evidence must be a .private.html file');
if(restricted)html=html.replace('<main class="wide">','<main class="wide"><p class="yp-caution">本机证据库 · 包含真实案例数据，请勿公开。 Local evidence only.</p>');
// Optional local handover. The public build passes only the destination,
// so it can never collect a user's case from a working directory.
if(process.argv.length>3){
 const monitors=process.argv[3]==='--private-monitor-case';
 const flow=process.argv[3]==='--private-flow-case';
 assert(process.argv.length===5&&(flow||monitors||process.argv[3]==='--private-wall-case')&&file.endsWith('.private.html'),
   'Use output.private.html --private-flow-case, --private-wall-case or --private-monitor-case and a report.json');
 const p=process.argv[4],stat=fs.lstatSync(p);
 assert(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>0&&stat.size<=96*1048576,'Expected a local full report');
 const bytes=fs.readFileSync(p),packet=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 assert(packet.schema==='FoamLab.Result/1'&&(flow?packet.post_fields?.wall&&packet.post_fields?.plane&&packet.surface?.available:monitors?packet.monitor_review?.schema==='CFDLens.MonitorAudit/1'&&
     packet.monitor_review?.state==='paired'&&packet.monitor_review_sha256:packet.surface?.available&&packet.surface?.fields?.yplus),
   'A complete report with the selected native evidence is required');
 const hash=crypto.createHash('sha256').update(bytes).digest('hex');
 const data='<script type="application/octet-stream" id="localWallPacket" data-mode="'+(flow?'flow':monitors?'monitors':'wall')+'" data-digest="'+hash+'">'+bytes.toString('base64')+'</script>';
 html=html.replace('<main class="wide">',()=>'<main class="wide">'+data+
   (restricted?'':'<p class="yp-caution">本地工程回放 · 文件内含案例数据，勿直接公开。 Private case data included.</p>'));
 assert(html.includes('id="localWallPacket"'));
 console.log('Local-only case fingerprint',hash);
}
fs.writeFileSync(file,html,{flag:'wx'});
console.log(crypto.createHash('sha256').update(html).digest('hex'),file);
