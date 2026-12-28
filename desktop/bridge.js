// Runs inside the local viewer closure. All case names and diagnostics are text.
const native=window.chrome?.webview;
if(native){
 const desk=$('desktop'),S=k=>document.getElementById('d'+k);
 let active='',record=null,working=false,serial=0,problems=[];
 const names={source:'Source and saved step',gas:'Fluid properties',scale:'Reference values',axes:'Force axes',mesh:'Grid identity',walls:'Force surfaces',speed:'Free-stream speed',mach:'Mach number',plane:'Section data',cl_sum:'Lift components',cd_sum:'Drag components',parts:'Surface groups',fields:'Field coverage',cl_window:'Lift stability',cd_window:'Drag stability',equations:'Equation residuals',mass:'Mass balance',yplus:'Wall y+',pressure:'Pressure peak',window:'History coverage',reference:'Comparable experiment'};
 const dictionary={select:['Open SIM / VTK','导入 SIM / VTK'],folder:['OpenFOAM folder','OpenFOAM 目录'],open:['Reopen','重开记录'],export:['Full report JSON','完整报告 JSON'],cut:['Read section','重新取面'],random:['Random position','随机位置'],info:['Engineering quality review','工程质量评估']};
 const send=(op,obj={})=>{
   if(working)return;
   working=true;problems=[];S('error').textContent='';S('progress').textContent=T('Working…','处理中…');lock(true);
   native.postMessage(JSON.stringify({op,...obj}));
 };
 function lock(flag){for(const b of desk.querySelectorAll('button,select,input'))b.disabled=flag;}
 function translate(){
   for(const k in dictionary)S(k).textContent=T(...dictionary[k]);
   S('desc').textContent=T('Read-only • Up to 12 files • Latest 200 records','只读初测 · 每批最多 12 个文件 · 最近 200 条历史');
   S('coord').title=T('Coordinate or signed distance (m)','坐标或有符号距离（米）');
   S('normal').title=T('Normal vector X,Y,Z','法向量 X,Y,Z');
   S('axis').lastElementChild.textContent=T('Oblique','斜切');
   if(record)diagnosis();
 }
 function limits(){
  let m=record?.volume?.sets?.[0];if(!m)return;
  let k='xyz'.indexOf(S('axis').value),b=m.bounds;
  S('normal').hidden=k>=0;S('random').hidden=k<0;
  S('span').textContent=k>=0?value(b[k],5)+' … '+value(b[k+3],5)+' m':T('Unit normal · distance in m','单位法向 · 距离 m');
  if(k>=0)S('coord').value=String((b[k]+b[k+3])/2);
 }
 function diagnosis(){
  const r=record.aero_review;
  S('source').textContent=record.path+(zh?'':' · Source diagnostics are preserved in Chinese.');
  const list=r?.items||record.findings||[];
  const failures=list.filter(t=>t.status==='FAIL').length;
  const gaps=list.filter(t=>['INCOMPLETE','MISSING'].includes(t.status)).length;
  S('status').textContent=T(failures+' failed · '+gaps+' missing',failures+' 项未通过 · '+gaps+' 项缺证');
  S('detail').replaceChildren();
  const arr=[...list].sort((x,y)=>Number(x.status==='PASS')-Number(y.status==='PASS'));
  for(const item of arr){
    const row=document.createElement('p');row.className='desktopRow';
    const title=document.createElement('b');
    title.textContent=(zh?({PASS:'通过',FAIL:'未通过',WARNING:'需复核',MISSING:'缺证',INCOMPLETE:'缺证',NOT_APPLICABLE:'不适用'}[item.status]||item.status):item.status)+'   '+(zh?(item.name||item.title):(names[item.id]||item.id||item.rule||''));
    row.append(title,document.createTextNode('   '+[item.observed,item.detail,item.status==='PASS'?'':item.action||item.advice].filter(Boolean).join(' · ')));
    S('detail').append(row);
  }
  S('gap').textContent=record.first_review?.snapshot_note||'';
 }
 function hide(){
  active='';record=null;S('details').hidden=S('slice').hidden=S('export').hidden=true;
 }
 async function receive(d){
  const seq=++serial;
  hide();
  if(!d||!/^[0-9a-f]{32}$/.test(d.run_id))throw Error('report');
  let item,reason=null;
  try{item=await I.report(d)}catch(err){reason=err;item={family:'JSON',name:String(d.name||'CFD'),step:d.aero_review?.step,cache:{}}}
  if(seq!==serial)return;
  custom=item;translations();await choose('custom',false,d.desktop_parent?'cut':'wall');
  if(seq!==serial)return;
  active=d.run_id;record=d;go('overview',false);
  S('details').hidden=S('export').hidden=false;
  S('slice').hidden=!d.volume?.sets?.length;
  diagnosis();
  if(reason){
    S('details').open=true;
    $('history').hidden=true;
    text('noField',T('This record has no compatible map or paired monitor history. Review the engineering evidence above.','未取得兼容的场图或载荷曲线，请查看上方的工程检查明细。'));
    if(d.surface_blob||d.volume_frame_blob)warning(reason)
  }
  const rc=d.volume_frame?.receipt;
  if(!S('slice').hidden){
    S('axis').value=rc?.axis||'y';limits();
    if(rc){S('coord').value=rc.coord;S('normal').value=(rc.normal||[1,1,0]).join(',')}
  }
 }
 S('axis').onchange=limits;
 S('random').onclick=()=>{
   const m=record.volume.sets[0],b=m.interest_bounds||m.wall_bounds||m.bounds,k='xyz'.indexOf(S('axis').value);
   if(k>=0)S('coord').value=Number((b[k]+(.03+.94*Math.random())*(b[k+3]-b[k])).toPrecision(9));
 };
 S('cut').onclick=()=>{if(S('coord').value!=='')send('cut',{id:active,axis:S('axis').value,normal:S('normal').value,coord:S('coord').value})};
 S('select').onclick=()=>send('select');S('folder').onclick=()=>send('folder');
 S('open').onclick=()=>{if(S('list').value)send('open',{id:S('list').value})};
 S('export').onclick=()=>send('export',{id:active});
 $('lang').addEventListener('click',translate);
 $('case').addEventListener('change',hide);
 document.addEventListener('click',ev=>{if(ev.target.closest('[data-show],[data-difference],#loadExample'))hide()});
 $('file').addEventListener('change',hide);
 window.addEventListener('drop',hide);
 native.addEventListener('message',e=>{
   const d=e.data;
   if(d.op==='history'){
     S('list').replaceChildren();
     for(const {date,row}of d.rows)S('list').add(new Option(date+'  ·  '+row.name+(row.op==='cut'?'  /  Cut':''),row.id));
     S('open').hidden=S('list').hidden=!d.rows.length;
   }
   if(d.op==='report')receive(d.doc).catch(warning);
   if(d.op==='progress')S('progress').textContent=d.i+' / '+d.total+'  '+d.name;
   if(d.op==='error'){problems.push(d.reason);S('error').textContent=problems.join('\n')}
   if(d.op==='idle'){S('progress').textContent='';working=false;lock(false)}
 });
 translate();send('history');
}
