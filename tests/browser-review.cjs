/* Exercise the same DOM and untrusted input paths as a local user. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const {chromium,firefox}=require('playwright');
const [dir,entry=path.resolve(__dirname,'../index.html')]=process.argv.slice(2);
assert.ok(dir&&!fs.existsSync(dir),'Specify a new proof directory');
fs.mkdirSync(dir,{recursive:true});
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const engine=process.env.CFDLENS_ENGINE==='firefox'?firefox:chromium;
const binary=process.env.CFDLENS_BROWSER|| (engine===chromium&&fs.existsSync(edge)?edge:engine.executablePath());
const log={time:new Date(),file:path.basename(entry),engine:path.basename(binary),checks:[],screens:[],errors:[],network:[],minimumMiB:Infinity};
const output=()=>fs.writeFileSync(path.join(dir,'checks.json'),JSON.stringify(log,null,2));
const yes=(x,msg)=>{assert.ok(x,msg);log.checks.push(msg)};
(async()=>{
 const browser=await engine.launch({headless:true,executablePath:binary,args:engine===chromium?
    ['--disable-background-networking','--enable-unsafe-swiftshader','--disable-component-update','--disable-sync','--no-first-run','--disable-extensions']:[]});
 log.version=browser.version();
 try{
   const ctx=await browser.newContext({locale:'zh-CN',viewport:{width:1440,height:945},acceptDownloads:true,serviceWorkers:'block'});
   await ctx.route('**/*',r=>{const u=r.request().url();if(/^(?:file:|blob:|data:)/.test(u))return r.continue();log.network.push(u.slice(0,120));return r.abort()});
   const p=await ctx.newPage();p.setDefaultTimeout(13000);
   p.on('pageerror',e=>log.errors.push(String(e.stack).slice(0,610)));
   p.on('console',e=>{if(e.type()==='error')log.errors.push(e.text().slice(0,430))});
   const css=x=>p.locator(x),text=x=>css(x).innerText(),click=x=>css(x).click(),tab=k=>click('[data-eng="'+k+'"]');
   const download=async x=>{const [d]=await Promise.all([p.waitForEvent('download'),click(x)]);const body=fs.readFileSync(await d.path(),'utf8');await d.delete();return body};
   const packet=(name,body,type='application/json')=>({name,buffer:Buffer.from(body),mimeType:type});
   const has=async(x,t)=>yes((await text(x)).includes(t),x+' includes '+t);
   const visible=async x=>css(x).first().waitFor({state:'visible'});
   const noError=async()=>yes(!await css('#evAlert').isVisible()&&!await css('#alert').isVisible(),'no unexpected application warning');
   const fit=async key=>yes(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'fits '+key);
   const screen=async key=>{
      log.minimumMiB=Math.min(log.minimumMiB,Math.round(os.freemem()/1048576));
      await p.screenshot({path:path.join(dir,key+'.png')});log.screens.push(key);output();
   };
   const library=async id=>{
     await tab('library');await visible('#evSearch');
     await css('#evSearch').fill(id);
     await has('#evMatches','1 / ');
     await has('#evCard',id);
   };
   const play=async id=>{
      await click('#evReplay');await p.waitForFunction(t=>document.querySelector('#evSource')?.innerText.includes(t),id);
      await noError();
   };
   try{
     await p.goto(pathToFileURL(entry).href+'?lang=zh');
     await visible('#extraToggle');
     yes(await css('.top nav [data-page]').count()===6,'six primary workspaces');
     await click('#extraToggle');
     yes(await css('#extraPages [data-page]').count()===4,'four specialist workspaces');
     await p.keyboard.press('Escape');
     yes(!await css('#extraPages').isVisible(),'Escape closes secondary navigation');
     if(await css('#expandChecks').isVisible()){
       await click('#expandChecks');await visible('#decision .rule small');
       await click('#expandChecks');yes(!await css('#decision .rule small').first().isVisible(),'details collapse without hiding verdict');
     }
     await click('#navEngineering');await visible('#evSeverity');await noError();await fit('desktop');
     await css('#evSeverity').selectOption('');
     yes(await css('#evList [data-rule]').count()===57,'all rule states');
     await css('#evCategory').selectOption('CONV');await has('#evFinding','OBSERVATION');
     await click('#evFinding .ev-raw summary');await visible('#evFinding pre');
     await click('#evFinding .ev-raw summary');
     yes(!await css('#evFinding pre').isVisible(),'raw JSON available on demand');
     await click('#evRuleCases');await visible('#evSearch');
     await has('#evMatches','/ 363');
     await css('#evSearch').fill('');
     await css('[data-look=type]').selectOption('F');await has('#evMatches','0 / ');
     await css('[data-look=type]').selectOption('B');await has('#evMatches','0 / ');
     await css('[data-look=type]').selectOption('E');await css('[data-look=solver]').selectOption('Analytical input');
     yes((await css('#evRows [data-id]').count())>0,'solver filter');
     await css('[data-look=solver]').selectOption('');
     await css('[data-look=domain]').selectOption('CONV');await screen('01-solver-cases');
     await css('[data-look=domain]').selectOption('');await css('[data-look=type]').selectOption('');
     const force='CFDLENS-FORCE-013-E-FAULT';
     await library(force);await click('#evTwin');await visible('#evTwinValues table');
     await has('#evTwinValues','PASS');await has('#evTwinValues','E-CONTROL');
     await click('#evCard details:first-of-type summary');await visible('#evOriginal pre');await screen('02-control');
     await play(force);await visible('#evForcePlot svg');await has('#evForcePlot','抵消');
     const dragAtEnd=await text('#evDragCursor');await css('#evForcePlot input[type=range]').press('Home');
     yes((await text('#evDragCursor'))!==dragAtEnd,'drag probe is tied to original rows');
     await click('#evLast');await has('#evForcePlot','50 个样本');
     const rows=await download('#evDragExport');yes(rows.trim().split(/\r?\n/).length===51,'raw drag window export');
     await css('#evFrom').fill('100');await css('#evTo').fill('1');await click('#evApply');
     await visible('#evAlert');await click('#evAll');await noError();await screen('03-drag');
     const doc=await download('#evJSON'),q=JSON.parse(doc);
     yes(q.analysis.drag.classification==='CANCELLATION'&&q.provenance.libraryCase===force,'signed cancellation and identity');
     const csv=await download('#evCSV'),html=await download('#evHTML');
     yes(csv.trim().split(/\r?\n/).length===58&&csv.includes('FORCE.'),'57 rule CSV');
     yes(!/<script/i.test(html)&&html.includes('HYPOTHESIS')&&html.includes('CDp'),'static evidence report');
     await tab('compare');
     await p.setInputFiles('#evRef',packet('roundtrip.json',doc));await visible('#evPair h3');await noError();
     await css('#evPurpose').selectOption('cell');
     // Identical force histories alone cannot establish cell ordering.
     await has('#evPair','INSUFFICIENT_EVIDENCE');await has('#evPair','ordering');
     const aligned=structuredClone(q.engineering);
     aligned.source.id='manufactured-aligned-cell-test';
     Object.assign(aligned.mesh,{ordering:'fixture-A-ordered',location:'cell'});
     aligned.quantities={mach:{from:'test',value:0.5,unit:'1'},alpha:{from:'test',value:0,unit:'rad'}};
     const alignedFile=packet('identity.json',JSON.stringify(aligned));
     await p.setInputFiles('#evFile',alignedFile);await visible('#evForcePlot');
     await tab('compare');await css('#evPurpose').selectOption('cell');
     await p.setInputFiles('#evRef',alignedFile);await visible('#evPair h3');
     yes((await text('#evPair h3')).startsWith('COMPARABLE ·'),'matched identity and ordering can be compared');
     aligned.mesh.ordering='fixture-B-reordered';
     await p.setInputFiles('#evRef',packet('other.json',JSON.stringify(aligned)));
     await p.waitForFunction(()=>document.querySelector('#evPair h3')?.innerText.includes('NOT_COMPARABLE'));
     await has('#evPair','fixture-B-reordered');
     await tab('evidence');await has('#evContent','SI');
     const shock='CFDLENS-SHOCK-034-E-FAULT';
     await library(shock);await play(shock);await visible('#evShockCSV');
     await visible('#evTracks svg');await visible('#evShockPlot svg');
     const line0=await css('#evShockPlot svg>path').getAttribute('d'),cp0=await text('#evCpValue');
     await click('#evInvert');yes((await css('#evShockPlot svg>path').getAttribute('d'))!==line0&&await text('#evCpValue')===cp0,'Cp axis reversal preserves raw values');
     await css('#evShockPlot input[type=range]').press('Home');yes((await text('#evCpValue'))!==cp0,'Cp probe matches selected branch');
     await has('#evContent','匹配区间');await screen('04-multistep');
     const shockCSV=await download('#evShockCSV');yes(shockCSV.includes('ΔCp'),'pressure-rise CSV');
     await tab('map');await visible('#evField');await noError();
     await tab('verify');await visible('#evLoadVerification');await has('#evContent','数据集');
     const receipt=process.env.CFDLENS_TEST_RECEIPT;
     if(receipt){
       await p.setInputFiles('#evVerifyFile',receipt);
       // An earlier bundled snapshot can already have a table. Wait for
       // the digest-checked replacement rather than the old table.
       await p.waitForFunction(()=>document.querySelector('#evResults .ev-note')?.textContent.includes('用户载入'));
       await visible('#evResults table');await has('#evResults','用户载入');
       const rejected=JSON.parse(fs.readFileSync(receipt));rejected.datasetSHA256='0'.repeat(64);
       await p.setInputFiles('#evVerifyFile',packet('mismatch.json',JSON.stringify(rejected)));await visible('#evAlert');await has('#evAlert','不匹配');
       await tab('verify');await visible('#evResults table');
     }
     await screen('05-verification');
     await click('#lang');await has('#evContent','Independent verification');await fit('English');
     await click('#lang');await has('#evContent','独立验证中心');
     await p.setInputFiles('#evFile',packet('bad.json','{"x":'));await visible('#evAlert');
     await has('#evSource',shock);
     const monitor='迭代步,总体升力系数,总体阻力系数,总体压力阻力系数,总体摩擦阻力系数\n'+
        Array.from({length:160},(_,i)=>[i+1,.5,.03,.02,.01].join(',')).join('\n');
     await p.setInputFiles('#evFile',packet('测试监视器.csv',monitor,'text/csv'));
     await visible('#evForcePlot');await noError();
     const custom=JSON.parse(await download('#evJSON'));
     yes(custom.engineering.history.cd.length===160&&custom.provenance.libraryCase===null,'Chinese monitor import and cleared prior case');
     if(process.env.CFDLENS_TEST_FIELD){
       await click('#evDataHelp summary');await css('#evTempCap').fill('600');
       const file=process.env.CFDLENS_TEST_FIELD;
       await p.setInputFiles('#evFile',file);await visible('#evCancel');await click('#evCancel');
       await visible('#evAlert');await has('#evAlert','取消');await has('#evSource','测试监视器');
       const t0=Date.now();
       await p.setInputFiles('#evFile',file);
       await css('#evSpots td').first().waitFor({state:'visible',timeout:120000});
       log.temperatureLoadMs=Date.now()-t0;
       await has('#evSpots','80142');await has('#evSpots','992.57838');await has('#evContent','2152607');
       yes(await css('#evPick button').count()===0,'CSV_LINE not a geometric cell key');
       const result=JSON.parse(await download('#evJSON'));
       const t=result.engineering.trace[0];
       yes(t.rows===2152607&&t.exceeded===2&&t.retainedHotRows===24,'real complete temperature scan');
       yes(result.analysis.issues.some(f=>f.id==='THERMAL.HOT'),'declared 600 K review limit');
       yes(result.source.sha256===null&&result.source.blockManifestSHA256?.length===64,'whole-file versus chunk digest');
       log.manifest=result.source.blockManifestSHA256;
       await screen('11-thermal');
     }
     await p.setInputFiles('#file',packet('replay.json',doc));await visible('#evSeverity');
     const round=JSON.parse(await download('#evJSON'));
     yes(round.analysis.drag.classification===q.analysis.drag.classification&&round.source.id===q.source.id,'reimport via general file picker');
     await click('#evBack');await noError();yes(!(await text('#evSource')).includes('FAULT'),'restore original sample');
     log.private=await p.evaluate(()=>window.CFDKnowledgePack.private);
     const before='CFDLENS-DATA-053-B-INITIAL-BEFORE',after='CFDLENS-DATA-053-B-INITIAL-AFTER';
     if(log.private)await library(after);
     if(log.private){
       await click('#evTwin');await visible('#evTwinValues table');await has('#evTwinValues',before);await screen('06-real-before-after');
       const wb='CFDLENS-BENCH-055-A-WB-273';
       await library(wb);await play(wb);await has('#evContent','246 / 246');
       await screen('07-tunnel');
       await library('CFDLENS-CONV-001-B-DLR13');await play('B-DLR13');
       await has('#evFinding','FINDING');await screen('08-dlr');
     }else {await library(force);yes(!await css('#evReplay').isDisabled(),'public case replay');}
     await p.setViewportSize({width:390,height:844});await library(force);await fit('phone library');await screen('09-phone');
     await play(force);await fit('phone forces');
     await p.setViewportSize({width:1024,height:768});await tab('review');await fit('tablet');await screen('10-tablet');
     await click('#navOverview');await visible('#case');await css('#case').selectOption({index:1});await click('#navEngineering');
     await has('#evSub','STAR-CCM+');yes(!(await text('#evSource')).includes(force),'sample switch invalidates previous draft');
     await click('#navMesh');await visible('#mesh');await click('#navDiagnosis');await visible('#diagnosis');await click('#navContours');await visible('#post');
     await click('#navEngineering');await visible('#evSeverity');await noError();
     yes(log.network.length===0&&log.errors.length===0,'offline, no browser errors');
     log.status='PASS';
   }catch(e){
     log.status='FAIL';log.reason=e.message;
     log.last=await p.evaluate(()=>['evSource','evAlert','alert','evContent'].map(k=>document.getElementById(k)?.innerText?.slice(0,260))).catch(()=>null);
     await screen('error').catch(()=>{});throw e;
   }
 }finally{
   await browser.close();output();
   console.log(JSON.stringify({engine:log.engine,version:log.version,count:log.checks.length,status:log.status,errors:log.errors.slice(0,3),last:log.last}));
 }
})().catch(e=>{console.error(e.stack);process.exitCode=1});
