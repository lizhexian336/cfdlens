'use strict';
/* Black-box, no solver. The caller supplies a separately sealed field file or
 * a single-file offline viewer carrying that exact engineering record. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const [dir,entry,record,source]=process.argv.slice(2);
assert.ok(dir&&entry&&record&&/^[a-f0-9]{64}$/.test(source));
fs.mkdirSync(dir);
const proof={start:new Date(),source,actions:[],errors:[],network:[],samples:[],status:'FAIL'};
const save=()=>fs.writeFileSync(path.join(dir,'checks.json'),JSON.stringify(proof,null,2));
const check=(x,msg)=>{assert.ok(x,msg);proof.actions.push(msg)};
(async()=>{
 const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
 const browser=await chromium.launch({headless:true,executablePath:process.env.CFDLENS_BROWSER||edge,
    args:['--enable-unsafe-swiftshader','--disable-background-networking','--disable-component-update','--no-first-run','--disable-extensions','--disable-sync']});
 proof.browser=browser.version();
 try{
 const ctx=await browser.newContext({acceptDownloads:true,viewport:{width:1440,height:965},locale:'zh-CN',serviceWorkers:'block'});
 await ctx.route('**/*',r=>{if(/^(file|blob|data):/.test(r.request().url()))return r.continue();proof.network.push(r.request().url().slice(0,70));return r.abort()});
 const page=await ctx.newPage();page.setDefaultTimeout(25000);
 page.on('pageerror',e=>proof.errors.push(e.stack.slice(0,700)));
 page.on('console',e=>{if(e.type()==='error')proof.errors.push(e.text().slice(0,220))});
 const p=selector=>page.locator(selector),click=async selector=>p(selector).click(),visible=async selector=>p(selector).first().waitFor({state:'visible'}),
    text=async selector=>p(selector).innerText(),tab=key=>click('[data-eng="'+key+'"]');
 const shot=async key=>{await page.screenshot({path:path.join(dir,key+'.png')});proof.samples.push({key,freeMiB:Math.floor(os.freemem()/1048576)});save()};
 const download=async id=>{const [d]=await Promise.all([page.waitForEvent('download'),click('#'+id)]);const txt=fs.readFileSync(await d.path(),'utf8');await d.delete();return txt};
 const open=async()=>{await click('#navEngineering');await visible('#evContent');check((await text('#evSource')).includes('DLR_F6_13_'),'same archived case after navigation')};
 const checkLocation=async(field,id,kind)=>{
   await page.waitForFunction(expected=>document.getElementById('ppField')?.value===expected&&
      document.getElementById('ppBusy')?.hidden&&document.getElementById('ppProbe')?.innerText.includes('#'),field);
   const needle=(await text('#ppProbe')).split('\n')[0];proof.locations??=[];
   proof.locations.push({kind,field,id,probe:needle.slice(0,125)});
   check(needle.includes('#'+id+' ')||needle.includes('#'+id+' ·')||needle.endsWith('#'+id),'native '+kind+' '+id+' in '+field);
   check(!await p('#ppMsg').isVisible(),'no projection errors');
 };
 const which=async()=>{const val=(await text('#evPick button:first-child')).match(/#(\d+)/);return Number(val[1])};
 try{
   const t=Date.now();
   await page.goto(pathToFileURL(path.resolve(entry)).href+'?lang=zh');
   if(record!=='embedded'){
     await page.setInputFiles('#file',record);
     await page.waitForFunction(()=>!document.getElementById('import').disabled);
     check(!await p('#alert').isVisible(),'input accepted');await click('#navContours');
   }
   await page.waitForFunction(()=>document.querySelector('#ppCount')?.innerText.includes('19,519')&&document.querySelector('#ppBusy')?.hidden);
   proof.startupMs=Date.now()-t;
   check((await text('#acCondition')).includes('246'),'tunnel table attached');
   await shot('01-start');
   await open();await visible('#evSeverity');await shot('02-overview');
   await click('[data-rule="MESH.YPLUS"]');check((await text('#evFinding')).includes('1.2'),'Y+ criterion in evidence');
   await click('#evToMap');await visible('#evPick button');
   check(await p('#evField').inputValue()==='yplus','Y+ finding selects correct layer');
   const id=await which();await shot('03-locations');await click('#evPick button:first-child');
   await checkLocation('yplus',id,'wall');await shot('04-wall');
   await open();await tab('map');
   await p('#evField').selectOption('gradient');await visible('#evPick button');
   const cell=await which();await click('#evPick button:first-child');
   await checkLocation('grad_p',cell,'cut');await shot('05-cut');
   await open();await tab('shock');await visible('#evShockLocate button');
   check(await p('#evBranch option').count()===16,'all 8 stations, two CFD surfaces');
   check(await p('#evTracks svg').count()===0,'one snapshot never produces a time trace');await shot('06-Cp');
   const packet=JSON.parse(await download('evJSON'));
   check(packet.source.sha256===source,'record source digest');
   check(packet.engineering.history.cl.length===1600&&packet.engineering.history.cdp.length===1600&&packet.engineering.history.cdf.length===1600,'1600 paired drag histories');
   const events=packet.analysis.signals.rows.filter(x=>x.valid).flatMap(x=>[...x.candidates,...x.weak]);
   const rises=events[0];check(events.length===5&&events.every(x=>x.support==='pressure-only'&&!x.confirmed),'5 unconfirmed pressure-only rises');
   check(await p('#evShockLocate button').count()===events.length,'all pressure brackets linked to original faces');
   await click('#evShockLocate button:first-child');await checkLocation('cp',rises.originalFaces[1],'pressure jump');await shot('07-bracket');
   await open();await tab('force');await click('#evLast');await visible('#evDragCursor');
   check((await text('#evDragCursor')).includes('1600'),'latest drag value cursor');await shot('08-forces');
   const raw=(await download('evDragExport')).trim().split(/\r?\n/).at(-1).split(',');
   check(Number(raw[1])===1600&&Number(raw[2])===packet.engineering.history.cd.at(-1),'last drag precisely exported');
   await tab('review');await click('[data-rule="MESH.YPLUS"]');await click('#evToWall');
   await visible('#ypConfig');await shot('09-wall-redesign');
   check(await p('#wallFeedback').isVisible(),'near-wall redesign linkage');
   await open();await tab('map');await p('#evField').selectOption('quality');
   check(await p('#evPick button').count()===0,'no invented mesh-quality locations');
   check(!proof.network.length&&!proof.errors.length,'no runtime exception or network request');
   proof.status='PASS';
 }catch(e){
   proof.error=e.stack.slice(0,730);
   proof.last=await page.evaluate(()=>['alert','evAlert','evSource','evSpots','ppUnder','ppProbe','ppMsg'].map(k=>document.getElementById(k)?.innerText.slice(0,156)));
   await shot('error');throw e;
 }
 }finally{
   await browser.close();proof.end=new Date();save();
   console.log(JSON.stringify({status:proof.status,actions:proof.actions.length,ms:proof.startupMs,errors:proof.errors,last:proof.last,locations:proof.locations}));
 }
})().catch(e=>{console.error(e.stack);process.exitCode=1});
