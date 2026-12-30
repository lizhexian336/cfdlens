// Desktop transport. A result becomes actionable only after the host has
// bound a matching diagnostic receipt to the unchanged local report.
const native=window.chrome?.webview;
if(native){
 const desk=$('desktop'),S=k=>document.getElementById('d'+k);
 let active='',activeHash='',record=null,working=false,problems=[],pending=null,loaded=0,savedMessage='',returnPost=false;
 const dictionary={
   select:['Analyze CFD case','一键工程分析'],folder:['OpenFOAM folder','OpenFOAM 目录'],open:['Reopen','重开记录'],
   export:['Full report JSON','完整报告 JSON'],cut:['Read section','重新取面'],random:['Random position','随机位置'],
   info:['Source checks','查看源检查'],pdf:['Export PDF','导出 PDF'],exports:['Exports folder','导出目录']
 };
 const send=(op,obj={})=>{
   if(working)return;
   working=true;loaded=0;problems=[];savedMessage='';S('error').textContent='';
   returnPost=mode==='post'&&['open','select','cut','gradients','spatial','array','qualitycsv'].includes(op);
   if(['open','select','cut','gradients','spatial','array','qualitycsv','folder'].includes(op)){
     S('task').hidden=false;S('bar').value=0;S('usage').textContent='';
     S('phase').textContent=T('Checking file…','正在核实文件…');
     S('cancel').textContent=T('Cancel read','取消读取');
     S('cancel').hidden=false;
     if(op==='cut'||op==='gradients'||op==='spatial'||op==='array')desk.scrollIntoView({block:'start'});
   }
   S('progress').textContent=T('Working…','处理中…');lock(true);
   native.postMessage(JSON.stringify({op,...obj}));
 };
 function lock(flag){
    for(const item of desk.querySelectorAll('button,select,input'))item.disabled=item.id==='dcancel'?false:flag;
    for(const el of document.querySelectorAll('.top,main>section:not(#desktop),footer'))el.inert=flag;
    document.body.classList.toggle('awaiting-desktop',flag);
    $('file').disabled=flag;
 }
 function translate(){
   for(const k in dictionary)S(k).textContent=T(...dictionary[k]);
   S('desc').textContent=T('Read-only · SIM, VTK, VTU or STAR export · Up to 12 at a time · Open data for logs and CSV',
     '只读初测 · 可选择 SIM、VTK、VTU 或 STAR 导出包，每批最多 12 项。日志和 CSV 用「打开数据」。');
   S('coord').title=T('Coordinate or signed distance (m)','坐标或有符号距离（米）');
   S('normal').title=T('Normal vector X,Y,Z','法向量 X,Y,Z');
   S('axis').lastElementChild.textContent=T('Oblique','斜切');
   if(record)diagnosis();
 }
 function limits(){
   const m=record?.volume?.sets?.[0];if(!m)return;
   const k='xyz'.indexOf(S('axis').value),b=m.bounds;
   S('normal').hidden=k>=0;S('random').hidden=k<0;
   S('span').textContent=k>=0?value(b[k],5)+' … '+value(b[k+3],5)+' m':T('Unit normal · distance in m','单位法向 · 距离 m');
   if(k>=0)S('coord').value=String((b[k]+b[k+3])/2);
 }
 function diagnosis(){
   S('source').textContent=record.path+(zh?'':' · Source diagnostics are preserved in Chinese.');
   const primary=record.aero_review?.items||[];
   const list=primary.concat((record.findings||[]).filter(x=>!primary.length||x.status!=='PASS'));
   const mh=custom?.monitorHistory;
   S('status').textContent=(record.monitor_parent?T('Rechecked from original SIM · old entry retained','已从原 SIM 复核，保留旧版记录'):
     record.first_review?.basis_run?T('Includes original analysis','包含原始分析'):T('Archive evidence','归档证据'))+
     (mh?.paired?' · CL / CD '+mh.start+'–'+mh.end+' · '+mh.paired+T(' pairs',' 步已配对'):'');
   S('detail').replaceChildren();
   const arr=[...list].sort((x,y)=>Number(x.status==='PASS')-Number(y.status==='PASS'));
   for(const item of arr){
     const row=document.createElement('p');row.className='desktopRow';
     const title=document.createElement('b');
     const display={PASS:'通过',FAIL:'未通过',WARNING:'需复核',MISSING:'缺证',INCOMPLETE:'缺证',NOT_APPLICABLE:'不适用'};
     title.textContent=(zh&&Object.hasOwn(display,item.status)?display[item.status]:item.status)+'   '+(item.name||item.title||item.rule||item.id);
     row.append(title,document.createTextNode('   '+[item.observed,item.detail,item.status==='PASS'?'':item.action||item.advice,item.source].filter(Boolean).join(' · ')));
     S('detail').append(row);
   }
   S('gap').textContent=record.first_review?.snapshot_note||'';
 }
 function hide(){
   active='';activeHash='';record=null;
   S('details').hidden=S('slice').hidden=S('export').hidden=true;
   if(!working)S('progress').textContent='';
 }
 function confirm(id){
   if(!pending||pending.doc.run_id!==id||custom!==pending.item||code!=='custom')return;
   record=pending.doc;active=id;activeHash=pending.sha;pending=null;loaded++;
   S('details').hidden=S('export').hidden=false;
   const meta=record.volume?.sets?.[0];
   S('slice').hidden=!meta||!Array.isArray(meta.bounds)||meta.bounds.length!==6;
   diagnosis();
   const rc=record.volume_frame?.receipt;
   if(!S('slice').hidden){
     S('axis').value=rc?.axis||'y';limits();
     if(rc){S('coord').value=rc.coord;S('normal').value=(rc.normal||[1,1,0]).join(',')}
   }
 }
 async function receive(message){
   const d=message.doc,epoch=++fileEpoch;
   const header={op:'receipt',id:message.id,nonce:message.nonce,sha256:message.sha256};
   try{
     if(!d||message.id!==d.run_id||!/^[0-9a-f]{32}$/.test(message.id)||!/^[0-9a-f]{64}$/.test(header.sha256))throw Error('source');
     const item=await I.report(d);
     if(epoch!==fileEpoch)throw Error('source');
     item.fileDigest=header.sha256;
     const audit=CFDDiagnostics.diagnose(item,zh?'zh':'en');
     hide();custom=item;translations();
     const selectedRecord=choose('custom',false,d.desktop_parent?'cut':'wall');
     const current=fileEpoch;
     await selectedRecord;
     if(current!==fileEpoch||a!==item)throw Error('source');
     go(returnPost&&item.post?'post':['engineering','aeropolar','propulsion','reporting'].includes(mode)?mode:item.mesh&&(item.meshOnly||mode==='mesh')?'mesh':'overview',false);
     pending={doc:d,item,sha:header.sha256};
     native.postMessage(JSON.stringify({...header,audit,language:zh?'zh':'en'}));
   }catch(e){
     pending=null;
     if(epoch===fileEpoch)guide.rejection(e,d?.name,zh?'zh':'en');
     native.postMessage(JSON.stringify({...header,error:CFDDiagnostics.invalid(e,zh?'zh':'en').issues[0].symptom}));
   }
 }
 S('axis').onchange=limits;
 S('random').onclick=()=>{
   const m=record.volume.sets[0],b=m.interest_bounds||m.wall_bounds||m.bounds,k='xyz'.indexOf(S('axis').value);
   if(k>=0)S('coord').value=Number((b[k]+(.03+.94*Math.random())*(b[k+3]-b[k])).toPrecision(9));
 };
 S('cut').onclick=()=>{
   const v=S('coord').value;
   if(!v.trim()||!Number.isFinite(Number(v))){S('error').textContent=T('Enter a finite position.','请给出有效的切面位置。');return}
   send('cut',{id:active,sha256:activeHash,axis:S('axis').value,normal:S('normal').value,coord:v});
 };
 S('select').onclick=()=>send('select');S('folder').onclick=()=>send('folder');
 S('cancel').onclick=()=>{
   if(!working)return;
   S('cancel').disabled=true;S('phase').textContent=T('Cancelling…','正在取消本次读取…');
   native.postMessage(JSON.stringify({op:'cancel'}));
 };
 document.addEventListener('cfdlens:post',e=>{
   const q=e.detail;if(!q||working||code!=='custom'||mode!=='post')return;
   if(q.operation==='cache'){send('cache');return}
   if(!active||q.id!==active||a!==custom||!['cut','gradients','spatial','array','qualitycsv'].includes(q.operation)){
     S('error').textContent=T('Reopen the native history entry first.','请从历史列表重开已核验案例，或选用一键工程分析。');
     desk.scrollIntoView({block:'start'});return;
   }
   const args={id:active,sha256:activeHash};
   if(q.operation==='spatial'||q.operation==='array'||q.operation==='qualitycsv')args.study=q.study;
   if(q.operation==='cut')Object.assign(args,{axis:q.axis,coord:q.coord,normal:q.normal});
   send(q.operation,args);
 });
 S('exports').onclick=()=>send('exports');
 S('open').onclick=()=>{if(S('list').value)send('open',{id:S('list').value})};
 S('export').onclick=()=>send('export',{id:active,sha256:activeHash});
 S('pdf').onclick=()=>{
   if(!['overview','diagnosis','reporting'].includes(mode)||drawing){S('error').textContent=T('Return to a loaded case before exporting.','请在当前工况加载完成后导出。');return}
   send('pdf');
 };
 window.CFDLensPrint=async show=>{
   $('printSnapshot')?.remove();
   if(!show)return true;
   if(drawing||!['overview','diagnosis','reporting'].includes(mode))return false;
   const page=new DOMParser().parseFromString(mode==='reporting'?reporting.snapshot():portableReview(true),'text/html');
   const host=document.createElement('div');host.id='printSnapshot';
   host.append(...Array.from(page.body.children));
   for(const k of host.querySelectorAll('script,style,form,a,iframe,input,button,object,embed'))k.remove();
   document.body.appendChild(host);
   await Promise.all(Array.from(host.querySelectorAll('img')).map(img=>img.decode()));
   return true;
 };
 $('lang').addEventListener('click',translate);
 document.addEventListener('cfdlens:section-hint',ev=>{
   const hint=ev.detail;
   if(working||!record||active!==hint.run||S('slice').hidden||!['x','y','z'].includes(hint.axis)||!Number.isFinite(hint.coord))return;
   S('axis').value=hint.axis;limits();S('coord').value=String(hint.coord);
   S('progress').textContent=T('Suggested coordinate filled in. Select Read section to inspect the original volume.',
      '已填入建议坐标。点「重新取面」可核查对应位置的原始体场。');
 });
 document.addEventListener('cfdlens:selection',e=>{
   if(e.detail!=='custom'||a!==custom||a.run!==active)hide();
 });
 native.addEventListener('message',e=>{
   const d=e.data;
   if(d.op==='history'){
     S('list').replaceChildren();
     for(const {date,row}of d.rows)S('list').add(new Option(date+'  ·  '+row.name+(row.op==='cut'?T('  /  Cut','  /  截面'):row.op==='wall'?'  /  Y⁺':row.op==='monitor'?T('  /  History rechecked','  /  监视器复核'):row.op==='view'?T('  /  Contours','  /  云图'):''),row.id));
     if(d.current)S('list').value=d.current;
     S('open').hidden=S('list').hidden=!d.rows.length;
   }else if(d.op==='startup'){
     returnPost=true;
     S('list').value=d.id;
     S('progress').textContent=T('Opening the local field snapshot…','正在载入本地三维记录…');
   }else if(d.op==='savedFile'){
     const msg=T('Saved · ','已保存 · ')+d.file;
     if(mode==='mesh'&&$('mdNotice')){
       $('mdNotice').textContent=msg;$('mdNotice').hidden=false;$('mdNotice').classList.remove('bad');
       S('progress').textContent='';
     }else savedMessage=S('progress').textContent=msg;
   }else if(d.op==='saveError'){
     const msg=T('Save failed · ','保存失败 · ')+d.reason;S('error').textContent=msg;
     if(mode==='mesh'&&$('mdNotice')){$('mdNotice').textContent=msg;$('mdNotice').hidden=false}
   }else if(d.op==='report')receive(d);
   else if(d.op==='wallNotice')S('error').textContent=T('Could not read additional evidence. Checking the original record.','未能补读原档证据，继续核对原记录。');
   else if(d.op==='confirmed')confirm(d.id);
   else if(d.op==='progress'){S('bar').value=0;S('progress').textContent=d.i+' / '+d.total+'  '+d.name}
   else if(d.op==='resource'){
      if(!working)return;
      S('task').hidden=false;
      S('bar').value=Math.max(+S('bar').value,d.percentage);
      S('phase').textContent=S('bar').value+'% · '+d.phase;
      S('usage').textContent=T('Reader ','读取进程 ')+d.used+' MiB · '+T('Free ','系统可用 ')+d.free+' MiB · '+d.seconds+' s';
      S('cancel').hidden=!d.cancelable;
   }else if(d.op==='cleared'){
      savedMessage=T('Centroid cache cleared. Original data retained.','已清理体心缓存，原始数据和历史均保留。');
      const target=$('ppMsg');if(target){target.hidden=false;target.classList.add('pp-good');target.textContent=savedMessage}
   }
   else if(d.op==='error'){
     pending=null;problems.push(d.reason);
     S('error').textContent=problems.join('\n')+'\n'+T('Check the displayed case name. Only confirmed analyses can be recut or exported as full records.',
       '请核实当前显示的案例名称。只有已核验记录可重新取面或导出完整报告。');
   }else if(d.op==='idle'){
     S('task').hidden=true;S('bar').value=0;
     S('progress').textContent=loaded?T(loaded+' reviewed',loaded+' 条已完成诊断'):savedMessage;
     working=false;lock(false);
     if(returnPost&&loaded&&mode==='post')$('post').scrollIntoView({block:'start'});returnPost=false;
   }
 });
 translate();send('history');
}
