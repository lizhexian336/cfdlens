/* CFDLens | read-only OpenFOAM solver/checkMesh text.
 * Labels are literal Time tokens. "completed" counts labelled solver blocks with
 * at least one readable solve and a following ExecutionTime marker. No claim
 * about a write, saved field, successful process exit or physical convergence.
 * The result retains bounded numeric summaries and one-based source positions.
 */
'use strict';
(function(root){
  const MAX_BYTES=12*1024*1024,MAX_LINES=220000,MAX_LINE=8192,MAX_SEGMENTS=16,MAX_FIELDS=32,TAIL=12;
  const fail=(code,line)=>{const e=new Error(code);if(line)e.line=line;throw e};
  const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  const notFinite=/^[+-]?(?:inf(?:inity)?|nan(?:\([-\w]*\))?|1\.#(?:IND|QNAN|SNAN|INF)\d*)$/i;
  const steady=/^(?:simpleFoam|buoyantSimpleFoam|rhoSimpleFoam|porousSimpleFoam|SRFSimpleFoam|MRFSimpleFoam|chtMultiRegionSimpleFoam)$/;
  const transient=/^(?:icoFoam|pisoFoam|pimpleFoam|rhoPimpleFoam|buoyantPimpleFoam|interFoam|compressibleInterFoam|sonicFoam|chtMultiRegionFoam)$/;
  const row=/^(.{1,128}?):\s+Solving for\s+([A-Za-z_][A-Za-z0-9_.:+()-]{0,79}),\s*Initial residual\s*=\s*([^,\s]+),\s*Final residual\s*=\s*([^,\s]+),\s*No Iterations\s+(\S+)\s*$/i;
  const cont=/^(?:\S{1,96}\s+)?time step continuity errors\s*:\s*sum local\s*=\s*([^,\s]+),\s*global\s*=\s*([^,\s]+),\s*cumulative\s*=\s*(\S+)$/i;
  const courant=/^(?:(Interface|Mesh)\s+)?Courant Number\s+mean:\s*([^,\s]+),?\s*max:\s*(\S+)$/i;
  function segment(line,index,reason){
    return {index,startLine:line,endLine:line,reason,solver:null,version:null,procs:null,parallel:null,
      mode:'unknown',modeLine:null,execLine:null,loopLine:null,initialMeshTime:null,noCriteriaLine:null,stopLine:null,
      labels:0,firstLabel:null,lastLabel:null,lastComplete:null,completed:0,endMarker:null,
      fields:[],continuity:{count:0,last:null,peakLocal:null,peakGlobal:null,tail:[]},
      courant:{count:0,last:null,peak:null,tail:[]},
      forces:{count:0,last:[],blocks:0,recognized:0},
      mesh:{cells:null,ok:null,failed:null,details:[]},events:{}};
  }
  function parse(text){
    if(typeof text!=='string')fail('foamFormat');
    if(text.length>MAX_BYTES)fail('size');
    const bytes=new TextEncoder().encode(text).byteLength;
    if(bytes>MAX_BYTES)fail('size');
    if(text.includes('\u0000'))fail('foamFormat');
    const out={schema:'CFDLens.OpenFOAMLog/1',bytes,lines:0,segments:[],kind:'solver'};
    let seg,step=null,line=0,rank=null,previous=null,priorLabel=null,force=null,region='',banner=false;
    let evidence=false,signature=false,computed=0,fields,meta=false;
    const split=(reason,inherit=false)=>{
      const prior=seg;
      if(out.segments.length>=MAX_SEGMENTS)fail('foamLimit',line);
      if(prior){closeForce();finish();prior.endLine=line-1;priorLabel=previous;}
      seg=segment(line||1,out.segments.length+1,reason);
      if(inherit&&prior){
        for(const k of ['solver','version','procs','parallel','mode','execLine','modeLine'])seg[k]=prior[k];
      }
      previous=null;force=null;region='';fields=new Map();meta=false;
      out.segments.push(seg);
    };
    const where=(extras={})=>({line,label:rank>0?null:(step?.label??null),...(step?.end&&!(rank>0)?{after:true}:{}),...(rank===null?{}:{rank}),...extras});
    function event(code,details=where()){
      const found=seg.events[code];
      if(found){found.count++;found.last=details}
      else seg.events[code]={count:1,first:details,last:details};
    }
    function number(s,what,nonnegative=false,integer=false){
      if(!s||s.length>56)fail('foamFormat',line);
      const a=Number(s);
      if(notFinite.test(s)||(decimal.test(s)&&!Number.isFinite(a))){
        evidence=true;event('nonfinite',where({what,token:s,...(what==='Time'||rank>0?{label:null}:{})}));return null;
      }
      if(!decimal.test(s)||(a===0&&/[1-9]/.test(s.split(/[eE]/)[0]))||
        (nonnegative&&a<0)||(integer&&!Number.isSafeInteger(a)))fail('foamFormat',line);
      return a===0?0:a;
    }
    function finish(){
      if(!step)return;
      if(!step.end||!step.solves.size||step.unreadable){
        event('partial',{line:step.line,label:step.label});step=null;return;
      }
      seg.completed++;
      seg.lastComplete={label:step.label,line:step.line,executionLine:step.end};
      for(const [name,b]of step.solves){
        if(!fields.has(name)){
          if(fields.size>=MAX_FIELDS)fail('foamLimit',line);
          const field={name,blocks:0,calls:0,iterations:0,tail:[]};
          fields.set(name,field);seg.fields.push(field);
        }
        const field=fields.get(name);
        field.blocks++;field.calls+=b.calls;field.iterations+=b.iterations;
        if(!Number.isSafeInteger(field.iterations))fail('foamLimit',line);
        b.order=seg.completed;
        append(field.tail,b);
      }
      if(step.continuity)append(seg.continuity.tail,{...step.continuity,order:seg.completed});
      step=null;
    }
    function append(a,x){if(a.length===TAIL)a.shift();a.push(x)}
    function solve(name,initial,final,it){
      const id=region?region+'/'+name:name;
      if(!step||step.end){event('unplaced',where({name:id}));return;}
      if(!step.solves.has(id)){
        if(step.solves.size>=MAX_FIELDS)fail('foamLimit',line);
        step.solves.set(id,{label:step.label,line:step.line,firstLine:line,lastLine:line,
          initial,final,iterations:0,calls:0,active:0,stalls:0,exemplar:null});
      }
      const b=step.solves.get(id);
      b.calls++;b.iterations+=it;b.final=final;b.lastLine=line;
      if(it>0){
        b.active++;
        if(final>=initial&&final>1e-12){
          b.stalls++;
          if(!b.exemplar||final>b.exemplar.final)b.exemplar=where({initial,final,iterations:it});
        }
      }
    }
    function setMode(mode){
      if(seg.events.modeConflict)return;
      if(seg.mode!=='unknown'&&seg.mode!==mode){
        event('modeConflict');seg.mode='unknown';seg.modeLine=null;
      }else{seg.mode=mode;seg.modeLine=line}
    }
    function setVersion(v){
      if(seg.version&&seg.version.replace(/^v/,'')!==v.replace(/^v/,''))event('versionConflict');
      seg.version=v;
    }
    function exec(cmd){
      if(seg.execLine||seg.labels||seg.endMarker||seg.events.fatal||seg.mesh.ok||seg.mesh.failed)split('exec');
      seg.execLine=line;
      const bits=cmd.match(/"[^"]{1,512}"|'[^']{1,512}'|\S+/g)||[];
      const names=bits.map(v=>v.replace(/['"]/g,'').split(/[\\/]/).at(-1).replace(/\.exe$/i,''));
      let name=names[0]||'';
      if(/^(mpirun|mpiexec|srun)$/i.test(name))name=names.find(k=>/Foam$|^checkMesh$|^foamRun$/.test(k))||'';
      if(/^[a-zA-Z0-9_.+-]{1,72}$/.test(name))seg.solver=name;
      if(/(?:Foam|foamRun|foamMultiRun|checkMesh)$/.test(name))signature=true;
      if(name==='checkMesh'){setMode('mesh');meta=true}
      else if(steady.test(name))setMode('steady');
      else if(transient.test(name))setMode('transient');
      if(name.startsWith('chtMultiRegion')||name==='foamMultiRun')event('regions');
      if(bits.includes('-parallel'))seg.parallel=true;
    }
    function timeToken(token){
      if(seg.mode==='mesh'||meta){
        if(token!=='constant')number(token,'Time');
        return;
      }
      if(token==='constant'){
        if(seg.labels||seg.mode==='steady'||seg.mode==='transient')fail('foamFormat',line);
        meta=true;setMode('mesh');return;
      }
      const label=token.endsWith('s')&&decimal.test(token.slice(0,-1))?token.slice(0,-1):token;
      const t=number(label,'Time');
      if(t===null){finish();return}
      if(seg.endMarker)split('afterEnd');
      if(!previous&&priorLabel&&t<=priorLabel.value)event('overlap',{line,label,previousLabel:priorLabel.label,previousLine:priorLabel.line});
      if(previous!==null&&t<=previous.value){
        const before=previous;
        split('overlap',true);event('overlap',{line,label,previousLabel:before.label,previousLine:before.line});
      }else finish();
      step={line,label,end:null,solves:new Map(),continuity:null,unreadable:false};
      previous={value:t,label,line};seg.labels++;seg.firstLabel??=label;seg.lastLabel=label;
      closeForce();region='';
    }
    function closeForce(){
      if(force?.layout&&!force.rows)event('forceLayout',{line:force.head,label:force.label});
      force=null;
    }
    function forceData(l){
      let m;
      if(/^forceCoeffs\s+\S{1,112}\s+write\s*:$/i.test(l)){
        closeForce();force={head:line,label:step?.label??null,layout:false,rows:0};seg.forces.blocks++;seg.forces.firstLine??=line;return true;
      }
      if(!force)return false;
      if(/^Coefficient\s+Total\s+Pressure\s+Viscous\s+Internal$/i.test(l)){
        force.layout=true;seg.forces.recognized++;return true;
      }
      if(!force.layout||line-force.head>45){closeForce();return false}
      if(!(m=/^([A-Za-z][\w().\-]{0,72}):\s+(.+)$/.exec(l))){closeForce();return false}
      const name=m[1];if(!['Cd','Cl','CmPitch'].includes(name))return true;
      const parts=m[2].trim().split(/\s+/);
      if(parts.length!==4){event('forceLayout');return true}
      const values=parts.map(k=>number(k,name));
      if(values.includes(null))return true;
      const [total,pressure,viscous,internal]=values;
      const sum=pressure+viscous+internal,delta=total-sum;
      if(!Number.isFinite(delta))fail('foamFormat',line);
      // Half of the last printed decimal place for noninteger fields,
      // plus a conservative floor for ordinary six significant digit output.
      const tol=parts.reduce((acc,k,j)=>{
        const [coefficient,exponent]=k.toLowerCase().split('e');
        const after=coefficient.split('.')[1];
        const half=after&&values[j]!==0?0.5*10**(Number(exponent||0)-after.length):0;
        return acc+Math.max(Math.abs(values[j])*5e-6,half);
      },1e-10);
      if(!Number.isFinite(tol))fail('foamFormat',line);
      const value=where({name,total,pressure,viscous,internal,delta,tolerance:tol});
      const sums=seg.forces;force.rows++;sums.count++;
      sums.last=sums.last.filter(e=>e.name!==name);sums.last.push(value);
      if(Math.abs(delta)>tol)event('forceSum',value);
      return true;
    }
    function meshData(l){
      let m;
      if(/^(?:Mesh stats|Checking topology|Checking geometry)/i.test(l)){
        if(seg.mode==='unknown'&&!seg.labels)setMode('mesh');
        meta=true;return true;
      }
      if(!meta&&seg.mode!=='mesh')return false;
      if((m=/^cells:\s*(\d+)\s*$/i.exec(l))){
        seg.mesh.cells=number(m[1],'cells',true,true);return true;
      }
      if((m=/^Failed\s+(\d+)\s+mesh checks?\.?$/i.exec(l))){
        const n=number(m[1],'mesh checks',true,true);evidence=true;
        if(n>0){seg.mesh.failed=where({count:n});event('meshFailed',seg.mesh.failed)}
        return true;
      }
      if(/^Mesh OK\.?$/i.test(l)){seg.mesh.ok=where();evidence=true;return true}
      const patterns=[
        ['aspect',/High aspect ratio cells found.*number of cells:?\s+(\d+)/i],
        ['tet',/Error in face tets:\s*(\d+)\s+faces/i],
        ['det',/Cells with small determinant.*number of cells:\s*(\d+)/i],
        ['concave',/Concave cells .*number of cells:\s*(\d+)/i],
        ['nonortho',/Number of severely non-orthogonal .*faces:\s*(\d+)/i],
        ['short',/Edges too small.*number too small:\s*(\d+)/i]
      ];
      for(const [name,pattern] of patterns){
        if((m=pattern.exec(l))){
          if(seg.mesh.details.length<12)seg.mesh.details.push(where({name,count:number(m[1],name,true,true)}));return true;
        }
      }
      return false;
    }
    split('start');
    function read(raw){
      line++;if(line>MAX_LINES||raw.length>MAX_LINE)fail('foamLimit',line);
      let l=raw.trim(),m;rank=null;
      if(!l)return;
      if((m=/^\[(\d{1,9})\]\s*(.*)$/.exec(l))){
        rank=+m[1];l=m[2];
        if(rank>0){
          if(seg.procs!==null&&rank>=seg.procs)event('rankConflict');
          seg.parallel=true;
        }
      }
      // Parallel errors can be printed by a non-master rank.
      if(/^(?:-->\s*)?FOAM FATAL(?: IO)? ERROR\b/i.test(l)){
        signature=true;evidence=true;event(/FATAL IO/i.test(l)?'fatalIO':'fatal');return;
      }
      if(/^(?:Floating point exception\b(?!\s+trapping)|SIGFPE\b|#\d+\s+.*sigFpe::sigHandler\b)/i.test(l)||
        (/Exception code/i.test(l)&&/\bSIGFPE\b/i.test(l))){
        evidence=true;event('fpe');return;
      }
      if(/^(?:FOAM (?:parallel run )?(?:aborting|exiting)\b|MPI_ABORT\b|Segmentation fault\b|Killed(?:\s|$)|SIGSEGV\b|Aborted(?:\s|$)|.*\bexited on signal\s+\d+\b)/i.test(l)){
        evidence=true;event('abort');return;
      }
      if((m=/^deltaT\s*=\s*(\S+)(?:\s+s)?$/i.exec(l))){
        const v=number(m[1],'deltaT',true);
        if(v===0)event('zeroTimeStep');
        return;
      }
      if((m=/^bounding\s+([\w.:+-]{1,72}),\s*min:\s*(\S+)\s+max:\s*(\S+)\s+average:\s*(\S+)$/i.exec(l))){
        const lo=number(m[2],m[1]),hi=number(m[3],m[1]),mean=number(m[4],m[1]);
        if([lo,hi,mean].every(Number.isFinite))event('bounded',where({name:m[1],lo,hi,mean,...(rank>0?{label:null}:{})}));
        evidence=true;return;
      }
      if(rank>0){
        if(/Solving for |^Time\s*=|^ExecutionTime\s*=/.test(l)){
          event('ranked');evidence=true;
          if((m=row.exec(l))){
            number(m[3],m[2],true);number(m[4],m[2],true);number(m[5],m[2],true,true);
          }
        }
        if((/time step continuity errors/i.test(l)&&(m=cont.exec(l)))||(m=courant.exec(l))){
          event('ranked',where({label:null}));evidence=true;
          const start=/Courant/i.test(m[0])?2:1;
          for(const word of m.slice(start))number(word,'rank diagnostic');
        }
        return;
      }
      if(/^\|.*\bOpenFOAM\b/i.test(l)||/^OpenFOAM(?:\s*:|\s+v?\d|$)/.test(l)){
        if(seg.labels||seg.endMarker||seg.events.fatalIO||seg.events.fatal)split('banner');
        banner=true;
        if((m=/^OpenFOAM(?:\s*:\s*|\s+)(v?\d[\w.-]{0,32})\b/i.exec(l)))setVersion(m[1]);
        return;
      }
      if((m=/\bVersion:\s*([0-9v][\w.-]{0,32})/i.exec(l))&&/^\||^Version:/.test(l)){setVersion(m[1]);return}
      if(/^Build\s*:/.test(l)){
        if(seg.labels||seg.endMarker)split('build');
        m=/\b(?:OPENFOAM|version)=([v0-9][\w.-]{0,32})/i.exec(l);
        if(m){setVersion(m[1]);banner=true}
        return;
      }
      if((m=/^Exec\s*:\s*(.+)$/.exec(l))){exec(m[1]);return}
      if((m=/^nProcs\s*:\s*(\d+)\s*$/.exec(l))){
        const n=number(m[1],'nProcs',true,true);if(n<1)fail('foamFormat',line);
        if((seg.procs!==null&&n!==seg.procs)||(seg.parallel===true&&n===1))event('rankConflict');
        seg.procs=n;seg.parallel=n>1;return;
      }
      if(/^Starting time loop\b/i.test(l)){
        if(seg.labels||seg.loopLine)split('loop',true);
        seg.loopLine=line;return;
      }
      if((m=/^Create mesh for time\s*=\s*(\S+)/.exec(l))){
        if(decimal.test(m[1]))seg.initialMeshTime=m[1];return;
      }
      if((m=/\bOperating solver in (steady[- ]?state|transient) mode/i.exec(l))){
        setMode(m[1].toLowerCase()==='transient'?'transient':'steady');return;
      }
      if(/^(?:SIMPLE|PIMPLE|PISO):\s+no convergence criteria found/i.test(l)){seg.noCriteriaLine=line;return}
      if(/^(?:SIMPLE|PIMPLE|PISO):?\s+solution converged\b/i.test(l)){seg.stopLine=line;return}
      if(/^End\.?$/i.test(l)){
        closeForce();finish();seg.endMarker=line;return;
      }
      if((m=/^Time\s*=\s*(\S+)(?:\s+s)?$/i.exec(l))){timeToken(m[1]);return}
      if(/^Time\s*=/i.test(l))fail('foamFormat',line);
      if((m=/^Solving for (?:fluid|solid) region\s+([\w.-]{1,72})/i.exec(l))){
        region=m[1];event('regions');return;
      }
      if((m=row.exec(l))){
        if(/\s/.test(m[1]))event('regions');
        evidence=true;
        const a=number(m[3],m[2],true),b=number(m[4],m[2],true),n=number(m[5],m[2],true,true);
        if(a===null||b===null||n===null){if(step)step.unreadable=true;return}
        if(step)computed++;
        solve(m[2],a,b,n);return;
      }
      if(/Solving for .{1,100},\s*Initial residual\b/i.test(l)){
        event('malformed');if(step)step.unreadable=true;return;
      }
      if(/time step continuity errors/i.test(l)&&(m=cont.exec(l))){
        if(!/^time step/i.test(l))event('regions');
        const loc=number(m[1],'continuity local',true),glob=number(m[2],'continuity global'),acc=number(m[3],'continuity cumulative');
        evidence=true;
        if(loc!==null&&glob!==null&&acc!==null){
          const value=where({local:loc,global:glob,cumulative:acc});
          const c=seg.continuity;c.count++;c.last=value;
          if(!c.peakLocal||loc>c.peakLocal.local)c.peakLocal=value;
          if(!c.peakGlobal||Math.abs(glob)>Math.abs(c.peakGlobal.global))c.peakGlobal=value;
          if(step&&!step.end)step.continuity=value;
        }
        return;
      }
      if((m=courant.exec(l))){
        const mean=number(m[2],'Courant mean',true),max=number(m[3],'Courant max',true);
        evidence=true;
        if(mean!==null&&max!==null){
          const value=where({mean,max,kind:m[1]?.toLowerCase()||'bulk'});
          // Several solvers print Co before advancing Time. A value printed
          // outside an open block is reported at its own line, not the prior step.
          if(step?.end)value.label=null;
          const c=seg.courant;c.count++;c.last=value;
          if(!c.peak||max>c.peak.max)c.peak=value;
          if(!m[1])append(c.tail,value);
          if(mean>max)event('coConflict',value);
        }
        return;
      }
      if(/time step continuity errors\s*:|^(?:(?:Interface|Mesh)\s+)?Courant Number mean:/i.test(l)){
        event('malformed');return;
      }
      if((m=/^ExecutionTime\s*=\s*(\S+)\s+s\b/.exec(l))){
        const time=number(m[1],'ExecutionTime',true);
        if(time!==null&&step){
          if(step.end)event('unplaced');
          else step.end=line;
        }
        return;
      }
      if(forceData(l))return;
      if(meshData(l))return;
    }
    let pos=0;
    for(let i=0;i<text.length;i++){
      if(text.charCodeAt(i)!==10&&text.charCodeAt(i)!==13)continue;
      read(text.slice(pos,i));
      if(text.charCodeAt(i)===13&&text.charCodeAt(i+1)===10)i++;
      pos=i+1;
    }
    if(pos<text.length)read(text.slice(pos));
    closeForce();finish();seg.endLine=out.lines=line;
    if(!evidence||!(signature||banner||computed))fail('foamFormat');
    const anyMesh=out.segments.some(z=>z.mode==='mesh');
    out.kind=anyMesh?(out.segments.every(z=>z.mode==='mesh')?'mesh':'mixed'):'solver';
    return out;
  }
  function diagnose(record,lang='en'){
    const t=(en,zh)=>lang==='zh'?zh:en;
    const all=record.segments,s=all.at(-1),facts=[],issues=[];
    const pretty=v=>Number.isFinite(v)?String(Number(v.toPrecision(8))):'—';
    const at=r=>t('line ','第 ')+r.line+t('',' 行')+(r.label!=null?(r.after?t(' · after Time = ',' · 已打印计时的前一标签 Time = '):' · Time = ')+r.label:'')+
      (r.rank!=null?' · rank '+r.rank:'');
    const fact=(label,value)=>facts.push({label,value:String(value)});
    const ev=(label,value,r,limit)=>({label,value,...(r?{at:at(r)}:{}),
      ...(limit===undefined?{}:{limit}),source:t('OpenFOAM text log','OpenFOAM 文本日志')});
    const add=(code,severity,symptom,impact,evidence,actions,retest,causes=[])=>{
      issues.push({code:'FOAM_'+code,severity,symptom,impact,evidence,causes:causes.map(([hypothesis,reason])=>({hypothesis,reason})),
        actions,retest,level:causes.length?'L3':'L2'});
    };
    const mode={steady:t('steady','定常'),transient:t('transient','瞬态'),mesh:t('mesh audit','网格检查'),unknown:t('undetermined','未知')};
    const rank=s.parallel===true?t('parallel','并行'):s.parallel===false?t('serial','串行'):t('not reported','未声明');
    fact(t('Run segments','运行段数'),all.length);
    fact(t('Segment shown','展示段'),s.index+' · '+s.startLine+'–'+s.endLine);
    fact(t('Executable','程序'),s.solver||t('not reported','未声明'));
    fact(t('Version','版本'),s.version||t('not reported','未声明'));
    fact(t('Run mode','运行类型'),mode[s.mode]);fact(t('Execution','运行方式'),rank+(s.procs?' · nProcs '+s.procs:''));
    if(s.mode!=='mesh'){
      fact(t('Time labels','时间标签'),s.labels+(s.labels?' · '+s.firstLabel+' → '+s.lastLabel:''));
      fact(t('Blocks with ExecutionTime','有完整计时记录的标签块'),s.completed);
      if(s.lastComplete)fact(t('Last such block','最后完整计时块'),at(s.lastComplete));
      if(s.fields.length)fact(t('Solves by field','各字段求解次数'),s.fields.map(f=>f.name+' × '+f.calls).join(', '));
      if(s.noCriteriaLine)fact(t('No solver convergence criteria reported','日志声明未设置求解收敛判据'),at({line:s.noCriteriaLine}));
      if(s.stopLine)fact(t('Solver stop message','求解程序停止消息'),at({line:s.stopLine}));
      if(s.continuity.last)fact(t('Last continuity · local / global / cumulative','末次连续性输出 · 局部 / 全局 / 累计'),
        [s.continuity.last.local,s.continuity.last.global,s.continuity.last.cumulative].map(pretty).join(' / ')+' · '+at(s.continuity.last));
      if(s.courant.peak)fact(t('Highest reported Courant number','日志 Courant 数峰值'),pretty(s.courant.peak.max)+' ('+s.courant.peak.kind+') · '+at(s.courant.peak));
      if(s.forces.count)fact(t('Four-column force rows','四分量载荷行数'),s.forces.count);
     }else{
      if(s.mesh.cells!==null)fact(t('Reported cell count','日志网格单元数'),s.mesh.cells);
      if(s.mesh.failed)fact(t('Failed mesh checks','网格失败项数'),s.mesh.failed.count+' · '+at(s.mesh.failed));
      if(s.mesh.ok)fact(t('Mesh result in the supplied log','所给日志中的网格结论'),'Mesh OK · '+at(s.mesh.ok));
    }
    fact(t('End marker on final segment','末段 End 标记'),s.endMarker?at({line:s.endMarker}):t('absent','缺失'));
    function found(key){
      const data=all.map(z=>z.events[key]).filter(Boolean);
      return data.length?{first:data[0].first,last:data.at(-1).last,count:data.reduce((n,b)=>n+b.count,0)}:null;
    }
    const inspect=t('Inspect the cited line and the preceding block in the unchanged original log.','查看原日志所列行号及其上一段输出。');
    const sourceCheck=t('Confirm the solver, case and run segment before comparing records.','先核实求解器、算例和运行段，再比较记录。');
    const rerun=t('On a separate copy, repeat the failing interval and verify both the exit status and the latest saved fields.','在副本重放出错区间，同时核对退出状态和最新保存场。');
    const overlap=found('overlap');
    if(all.length>1){
      const split=all[1];
      add('SEGMENTS','missing',
        t('More than one run segment was detected.','检测到多个运行段。'),
        t('Repeated starts or labels make a merged tail ambiguous. Only the final segment supplies the displayed history.','多次启动或标签重复，直接拼接会使末窗不明确。展示的曲线依据仅取末段。'),
        [ev(t('Segments','段数'),all.length,{line:split.startLine})],
        [sourceCheck,t('Match each start to its checkpoint and written time directories.','逐段核对起算检查点和已写出的时间目录。')],
        t('Reopen one run per file and confirm the first and last valid labels independently.','分段重新读取，独立确认每段有效起止标签。'));
    }
    if(overlap){
      const a=overlap.first;
      add('OVERLAP','warning',t('A Time label repeats or moves backwards.','Time 标签重复或回退。'),
        t('The earlier rows may have been superseded. This file does not identify which state was retained.','旧记录可能被后续区间替代。仅凭本日志无法知道实际保留的场。'),
        [ev(t('Previous label','前一标签'),a.previousLabel,{line:a.previousLine}),ev(t('New label','新标签'),a.label,a)],
        [t('Compare the restart directory to the last write.','对照重启目录和末次写出时刻。'),inspect],
        t('Retain one verified sequence per segment and check the repeated label against the saved fields.','每段仅保留经核实的序列，对照保存场核验重复标签。'));
    }
    const nonfinite=found('nonfinite');
    if(nonfinite){
      const v=nonfinite.first;
      add('NONFINITE','fail',t('A logged numerical value is not finite.','日志出现非有限数值。'),
        t('The affected interval cannot support a quantitative trend.','受影响区间不能用于定量趋势判断。'),
        [ev(v.what,v.token,v),ev(t('Invalid printed values','异常数值总数'),nonfinite.count)],
        [inspect,t('Locate the first affected equation and inspect the nearest earlier written field for invalid extrema.','定位首个异常方程，并检查最近的上一个保存场是否已有异常极值。')],
        t('Reproduce the same interval on a copy. Confirm finite values in the log and in the saved fields.','在副本按相同区间复现，同时确认日志和保存场的数值均有限。'),
        [[t('Invalid arithmetic or an invalid field may have entered this diagnostic.','该输出可能涉及非法运算或已损坏的场值。'),t('A numerical slot contains a non-finite token. This identifies the symptom, not its origin.','数值位置出现非有限标记。该记录只能定位现象。')],
         [t('The text may have been transformed or damaged.','文本转换或损坏也可能造成异常。'),t('The reader cannot confirm the corresponding field values from text alone.','仅有文本，无法核对对应的实际场值。')]]);
    }
    const io=found('fatalIO'),fpe=found('fpe'),fatal=found('fatal'),abort=found('abort');
    if(io)add('FATAL_IO','fail',t('The solver reported a fatal I/O error.','求解器报告致命读写错误。'),
      t('The failing operation did not complete normally. A previous field may still be on disk.','读写流程未正常完成，磁盘上的场可能来自较早状态。'),
      [ev(t('Error marker','错误标记'),'FOAM FATAL IO ERROR',io.first)],
      [inspect,t('Check the named file, dictionary entry and line in a copy, including the relevant processor directory.','在副本核查日志指向的文件、字典项及行号，并检查相关分区目录。')],rerun,
      [[t('The file or dictionary may violate the expected format.','文件或字典格式可能与读取要求不符。'),t('The application explicitly raised an I/O diagnostic.','应用明确报告了读写错误。')],
       [t('A partial or inaccessible file may be involved.','文件可能不完整或无法访问。'),t('The marker alone does not separate a syntax issue from a file access problem.','该标记本身无法区分语法与文件访问问题。')]]);
    if(fpe)add('FPE','fail',t('A floating-point exception was reported.','日志报告浮点异常。'),
      t('Values after the exception may be incomplete.','异常之后的数据可能不完整。'),
      [ev(t('Signal','异常信号'),'SIGFPE',fpe.first)],
      [inspect,t('Identify the first failing equation and compare the preceding valid fields, ranges and boundary values.','定位第一个失败方程，比对之前有效的场、取值范围及边界值。')],rerun,
      [[t('A field may be outside the domain of a numerical operation.','场值可能超出数值运算的定义域。'),t('A floating-point trap was logged at the cited line.','所列行号记录了浮点异常。')],
       [t('Initialization or an update may have produced a zero divisor.','初始化或更新过程中可能出现零分母。'),t('A signal alone cannot distinguish division by zero from overflow or another invalid operation.','仅凭信号无法区分除零、溢出或其他非法运算。')]]);
    if(fatal||abort&&!(io||fpe)){
      const a=fatal||abort;
      add('ABORT','fail',t('An abort or fatal error was reported.','日志含中止或致命错误标记。'),
        t('The process may have stopped before a complete write.','进程可能在写出完成前停止。'),
        [ev(t('Termination marker','终止标记'),fatal?'FOAM FATAL ERROR':'abort',a.first)],
        [inspect,t('Check the earliest rank-specific error and the process exit record.','核实最早的分区错误和进程退出记录。')],rerun);
    }
    const bounded=found('bounded');
    if(bounded){
      const v=bounded.first;
      add('BOUNDING','warning',t('A bounding operation was reported for '+v.name+'.','日志记录了对 '+v.name+' 的限幅。'),
        t('The clipped field may mask excursions. This line does not give the final field or the number of affected cells.','限幅后的数据可能掩盖极值。此行不能证明末场正常，也未给出受影响单元数量。'),
        [ev(v.name+' · min',v.lo,v),ev(v.name+' · max',v.hi,v),ev(v.name+' · average',v.mean,v),ev(t('All bounding messages','所有限幅消息合计'),bounded.count,v)],
        [t('Check the lower bound, initialization and boundary values for the named field.','核查该场的限幅值、初值与边界条件。'),
         t('Compare pre-limit extrema near boundaries and mesh transitions.','对比边界和网格过渡处限幅前的极值。')],
        t('Under the same settings, check if bounding persists after initialization and compare unbounded inputs on the affected cells.','保持设置一致，检查初始化后是否反复限幅，并核对相关单元限幅前的输入。'),
        [[t('The current value may have crossed a model bound.','当前场值可能越过模型的限值。'),t('The named field was reported by the bounding routine.','限幅输出中包含该场名和极值。')],
         [t('A local update or an imposed value may be responsible.','局部更新或指定的边界值可能导致偏离。'),t('The summarized extrema do not identify locations or separate initial values from computed updates.','极值摘要没有空间定位，也不能区分初值和计算更新。')]]);
    }
    const mesh=all.find(z=>z.mesh.failed);
    if(mesh){
      const names={aspect:t('High aspect ratio cells','高长宽比单元'),tet:t('Low-quality decomposition faces','四面体分解质量异常的面'),
        det:t('Small determinant cells','行列式过小单元'),concave:t('Concave cells','凹单元'),
        nonortho:t('Severely non-orthogonal faces','严重非正交面'),short:t('Short edge indicator','短边指标')};
      const z=mesh.mesh,items=z.details;
      const hypotheses=items.length?[
        [t('Local geometry may be poorly resolved.','局部几何可能没有得到良好离散。'),t('The mesh report names flagged entities. Inspect the corresponding cell or face sets first.','日志对具体几何对象给出提示。先核查对应的单元集或面集。')],
        [t('The run may use stricter geometry tests than a previous audit.','本次网格检查的项目或阈值可能与先前不同。'),t('The summary depends on the selected checks. The active solver mesh has not been independently matched.','汇总依赖所选检查项目。本次日志与实际求解网格的对应关系仍需核实。')]]:[];
      add('MESH_FAIL','fail',t('checkMesh reported failed checks.','checkMesh 报告网格检查未通过。'),
        t('Local geometric quality can affect discretization. A failure count cannot locate a solver error on its own.','局部几何质量可能影响离散。仅凭失败数量无法断定求解异常的原因。'),
        [ev(t('Failed checks','失败项目数'),z.failed.count,z.failed),...items.map(i=>ev(names[i.name],i.count,i))],
        [t('Match the log to the actual mesh version, region and check settings.','核对日志对应的网格版本、区域和检查设置。'),
         t('Inspect the flagged sets before changing local mesh sizing or geometry.','先定位异常集合，再决定是否调整局部网格尺寸或几何。')],
        t('Repeat checkMesh with identical options on the revised mesh. Compare each flagged set and rerun an independent flow check.','在修改后的网格上以相同选项重跑 checkMesh。逐项对照异常集合，并独立复查流场。'),hypotheses);
    }
    const conflict=all.find(z=>z.mesh.ok&&z.mesh.failed);
    if(conflict)add('MESH_CONFLICT','missing',t('Both success and failure markers appear in the mesh audit.','同一网格日志中出现通过和失败标记。'),
      t('Separate the mesh times and regions before using the summary.','须按网格时刻及区域拆分后再使用汇总。'),
      [ev('Mesh OK',1,conflict.mesh.ok),ev(t('Failed checks','失败项目数'),conflict.mesh.failed.count,conflict.mesh.failed)],
      [sourceCheck],t('Match one outcome to one mesh, region and time.','一份结论只对应一个网格、区域和时刻。'));
    const flags=all.find(z=>z.mesh.ok&&!z.mesh.failed&&z.mesh.details.some(i=>i.count>0));
    if(flags){
      const first=flags.mesh.details.find(i=>i.count>0);
      add('MESH_FLAGGED','warning',t('Mesh OK includes reported geometry flags.','网格总体通过，仍列出局部几何提示。'),
       t('Inspect the cited entities against the active quality policy.','需按实际网格质量要求核查所列局部对象。'),
       [ev(first.name,first.count,first),ev('Mesh OK',1,flags.mesh.ok)],[inspect],t('Confirm the same check settings, mesh time and region.','核实相同检查设置、网格时刻和区域。'));
    }
    const sum=found('forceSum');
    if(sum){
      const z=sum.first;
      add('FORCE_SUM','warning',t('A printed force coefficient does not close.','打印的力系数分项无法闭合。'),
        t('Direction and component comparisons may be unreliable. This check applies only to the explicit Total / Pressure / Viscous / Internal layout.','载荷方向及分项对照可能失真。本项仅适用于显式 Total / Pressure / Viscous / Internal 表头。'),
        [ev(z.name+' · Total',z.total,z),ev('Pressure',z.pressure,z),ev('Viscous',z.viscous,z),ev('Internal',z.internal,z),
         ev(t('Total minus component sum','总量减分项和'),z.delta,z,z.tolerance)],
        [t('Compare this row with its original forceCoeffs output file and solver version.','对照对应的 forceCoeffs 原始输出和求解器版本。'),
         t('Verify axes, reference values, patch selection and output precision.','逐项核对力轴、参考量、选面和写出精度。')],
        t('Recompute the same row at higher precision using the declared component convention.','按已确认的分项定义，以更高输出精度复核同一行。'),
        [[t('The report may use a different component convention.','报告可能采用不同的分项定义。'),t('The displayed sum differs from Total beyond the rounding allowance.','分项和与总量的差已超出打印精度预留值。')],
         [t('Post-processing or parallel output may have mixed columns.','后处理或并行输出可能混入了其他列。'),t('Only printed values are available. The unmodified table has not been independently verified.','现在只有日志中的打印值，尚未独立核对原始表格。')]]);
    }
    const requireClear=[
      ['zeroTimeStep','ZERO_STEP',t('A zero deltaT was reported.','日志中出现零步长。')],
      ['modeConflict','MODE_CONFLICT',t('Conflicting solver and mode indicators.','程序名与运行模式提示冲突。')],
      ['versionConflict','VERSION_CONFLICT',t('The log reports incompatible versions.','日志版本声明冲突。')],
      ['rankConflict','RANK_CONFLICT',t('Rank markers conflict with the reported process count.','分区标识与进程数不符。')],
      ['coConflict','COURANT_CONFLICT',t('The mean Courant number exceeds the reported maximum.','Courant 数均值超过所报最大值。')],
      ['ranked','RANKS',t('Non-master rank output is present. Its histories were excluded.','日志含非主进程输出，未并入监视器序列。')],
      ['regions','REGIONS',t('Regional output needs a separate check for each region.','需要按区域分开核对日志。')],
      ['partial','PARTIAL',t('At least one labelled block lacks a complete solve and timing record.','至少一个标签块缺少完整求解行或耗时标记。')],
      ['malformed','MALFORMED',t('Some diagnostic rows could not be read completely.','部分诊断行未能完整读取。')],
      ['unplaced','UNPLACED',t('Some solver rows have no unambiguous open Time block.','部分求解行没有唯一的当前 Time 标签块。')],
      ['forceLayout','FORCE_LAYOUT',t('The force table layout is incomplete or unsupported.','力系数表列布局不完整或不受支持。')]
    ];
    for(const [key,code,title] of requireClear){
      const z=found(key);if(!z)continue;
      add(code,'missing',title,t('The affected rows cannot establish a continuous, comparable history.','受影响的数据无法证明连续且可比的历史。'),
        [ev(t('Occurrences','出现次数'),z.count,z.first)], [inspect,sourceCheck],
        t('Read the matching complete, unmerged log and confirm the stated layout.','重读完整、未拼接的匹配日志并核对输出格式。'));
    }
    const incomplete=all.find(z=>!z.endMarker);
    if(incomplete&&!fatal&&!io&&!abort&&!fpe){
      add('NO_END','missing',t('A run segment has no End marker.','有运行段缺少 End 标记。'),
        t('The log may be an excerpt, still being written or interrupted. No completion status can be inferred.','可能是节选、尚未完成写入或中断，无法确定完成状态。'),
        [ev(t('Segment','运行段'),incomplete.index,{line:incomplete.endLine,label:incomplete.lastLabel})],
        [t('Check for a continued log, the process exit code and the latest actual write.','检查续算日志、进程退出码和最后一次实际写出。')],
        t('Compare the last complete block with saved fields before joining runs.','核实最后一个完整标签块与已写出场的关系，再考虑衔接续算。'));
    }
    if(s.mode==='mesh'&&!s.mesh.ok&&!s.mesh.failed&&!io&&!fatal){
      add('MESH_INCOMPLETE','missing',t('No checkMesh outcome was found.','未找到 checkMesh 结论。'),
        t('A line containing End cannot verify mesh quality.','仅有 End 不能说明网格质量。'),
        [ev(t('Last line','末行'),s.endLine,{line:s.endLine})],[inspect],
        t('Obtain the complete mesh audit for the same mesh and options.','补充同一网格及同一选项下的完整检查日志。'));
    }
    if(s.mode==='unknown'&&!found('modeConflict')&&s.labels){
      add('MODE_UNKNOWN','missing',t('Steady or transient mode is not established.','定常或瞬态模式未确认。'),
        t('Time labels cannot establish physical elapsed time or iteration count here.','当前 Time 标签不能单独作为物理时长或迭代步数。'),
        [ev(t('Executable','程序'),s.solver||'—',{line:s.execLine||s.startLine})],[sourceCheck],
        t('Confirm the executable and time discretization in the original case.','检查原工程的求解程序和时间离散设置。'));
    }
    if(s.forces.blocks>s.forces.recognized&&!found('forceLayout')){
      add('FORCE_LAYOUT','missing',t('No supported header for at least one forceCoeffs block.','部分 forceCoeffs 段缺少可核验表头。'),
        t('Component closure was not checked for those blocks.','未对这些块进行分项闭合分析。'),
        [ev(t('Unmatched headers','未匹配表头数量'),s.forces.blocks-s.forces.recognized,{line:s.forces.firstLine})],[sourceCheck],
        t('Confirm the labels and columns against the original coefficient file.','对照力系数原件确认列名和排列。'));
    }
    if(s.mode!=='mesh'&&!s.completed&&!s.events.partial&&!s.events.fatal&&!s.events.abort&&!s.events.fatalIO&&!s.events.fpe){
      add('NO_HISTORY','missing',t('No complete solver block was found.','未识别到完整的求解块。'),
        t('This log cannot establish a solver history.','当前日志不足以确认求解历史。'),
        [ev(t('Complete blocks','完整块数'),0,{line:s.startLine})],[sourceCheck],
        t('Provide the full solver log including the Time and ExecutionTime markers.','提供含 Time 和 ExecutionTime 标记的完整求解日志。'));
    }
    if(s.mode!=='mesh'&&!s.events.rankConflict&&!s.events.regions&&!s.events.ranked){
      const validTail=rows=>rows.filter(v=>v.order>s.completed-TAIL);
      const enough=rows=>rows.length>=8&&rows[rows.length-1].order===s.completed&&rows[rows.length-8].order===s.completed-7;
      const med=xs=>{const p=xs.sort((a,b)=>a-b);return (p[1]/2+p[2]/2)};
      const rise=(xs,k,floor)=>{
        const p=med(xs.slice(-8,-4).map(v=>v[k])),q=med(xs.slice(-4).map(v=>v[k]));
        return q>=floor&&q>=10*Math.max(p,1e-12)?{p,q}:null;
      };
      // Repeated non-reduction is checked *within* individual matrix solves.
      // Zero-iteration and tiny solved values are never counted as stalls.
      const stalls=[];
      for(const field of s.fields){
        const recent=validTail(field.tail),bad=recent.filter(v=>v.stalls>0);
        if(bad.length>=3){
          const peak=bad.map(v=>v.exemplar).reduce((a,b)=>b.final>a.final?b:a);
          const count=peak.iterations;
          const repeated=recent.every(v=>v.calls===1&&v.iterations===count)&&count>0;
          stalls.push({field,bad,recent,peak,count,repeated});
        }
      }
      for(const {field,bad,recent,peak,count,repeated} of stalls){
        const fld=field.name;
        add('LINEAR_STALL','warning',t(fld+' has repeated linear solves without residual reduction.',fld+' 的多次线性求解未降低残差。'),
          t('The correction may not be resolved. This is a log warning, independent of outer convergence and force stability.','线性修正可能不充分。此处仅提示日志异常，外迭代和载荷稳定性应另查。'),
          [ev(t('Affected labels','受影响标签数'),bad.length,bad[0].exemplar,3),ev(t('Observed labels for field','该字段已记录标签数'),recent.length,peak),
           ev(fld+' · Initial',peak.initial,peak),ev(fld+' · Final',peak.final,peak),ev('No Iterations',count,peak)],
          [t('Check tolerance, relTol, maxIter and any final-corrector override in fvSolution.','核对 fvSolution 中的 tolerance、relTol、maxIter 及末次修正覆盖项。'),
           t('Inspect matrix conditioning, mesh checks and the matching correction in a copy. Change one solver control only after verifying the settings.','在副本中核查矩阵条件、网格检查结果和同次修正。确认设置后只改变一个求解控制量。')],
          t('Replay the same interval. Compare initial and final residuals within each call, continuity and load histories.','重放相同区间，核对每次线性求解的初末残差，并比较连续性和载荷历史。'),
          [[repeated?t('An iteration limit may be active.','可能触及线性迭代上限。'):t('Solver settings may be too permissive.','线性求解设置可能较宽松。'),
            repeated?t('Every recent solve uses '+count+' iterations. The configured limit is unknown.','近期每次线性求解均为 '+count+' 次，日志未证明上限值。'):t('Final is at least Initial on several active solves. Tolerances are not known.','多个有效调用的末残差不低于初残差，尚未核实容差。')],
           [t('A poorly conditioned matrix or preconditioner may impede reduction.','矩阵条件或预条件器适配性可能影响残差下降。'),t('Repeated non-reduction also fits conditioning problems. This log does not identify a specific cell.','反复不下降也可能与矩阵条件相关。本日志不能定位到具体网格。')]]);
      }
      const steadyTrend=s.mode==='steady'&&!s.events.partial&&!s.events.unplaced&&!s.events.malformed&&!s.events.nonfinite;
      if(steadyTrend){
        for(const field of s.fields){
          const rows=field.tail;
          if(rows.length>=8&&rows.at(-1).order===s.completed-1&&rows.at(-8).order===s.completed-8){
            add('FIELD_GAP','missing',t('The last complete block omits '+field.name+'.','最后一个完整块未记录 '+field.name+'。'),
              t('This may reflect output cadence or a solver change. The last value cannot be carried forward.','输出频率或求解设置可能已变化。不能直接沿用上一标签的数值。'),
              [ev(t('Last logged label','末次记录标签'),rows.at(-1).label,rows.at(-1)),ev(t('Last complete label','最后完整标签'),s.lastComplete.label,s.lastComplete)],
              [inspect],t('Confirm the active fields and the intended solve and logging frequency.','核对启用字段、求解频率和日志输出频率。'));
          }
          if(!enough(rows))continue;
          const change=rise(rows,'initial',1e-6);if(!change)continue;
          const last=rows.at(-1),fld=field.name;
          add('INITIAL_RISE','warning',t(fld+' initial residuals rose between recent blocks.',fld+' 近期初始残差抬升。'),
            t('A small final matrix residual could mask growth between outer blocks.','线性求解末残差较小仍可能伴随外层标签间初残差增加。'),
            [ev(t('Earlier four · median','前四个标签中位数'),change.p,rows.at(-8)),ev(t('Last four · median','后四个标签中位数'),change.q,rows.at(-4)),ev(fld+' · Initial',last.initial,{line:last.firstLine,label:last.label})],
            [t('Align the first solve per label against relaxation changes and boundary history.','按每个标签首次求解对照松弛设置变更和边界数据。'),t('Check local field extrema and mesh evidence from the same interval.','查看同一区间的场值极值和网格证据。')],
            t('Compare equal-length blocks with unchanged normalization, relaxation and sampling.','保持归一化、松弛和采样方式一致，对比等长标签块。'),
            [[t('The outer field updates may be growing.','外迭代的场更新量可能增大。'),t('The four-label median rose by at least a factor of ten.','相邻四标签中位数增至至少十倍。')],
             [t('A change in normalization or boundary values may alter the baseline.','归一化或边界值变更可能改变比较基线。'),t('The log does not establish that the inputs stayed fixed.','日志未证明输入条件保持不变。')]]);
        }
        const c=s.continuity.tail,delta=enough(c)&&rise(c,'local',1e-6);
        if(delta)add('CONTINUITY_RISE','warning',t('The last local continuity values rose.','近期局部连续性指标抬升。'),
          t('The printed local sum may hide a difference when only global cancellation is checked. It is not a measured boundary balance.','只看全局相消可能漏掉局部变化。日志指标不能替代边界通量积分。'),
          [ev('sum local · '+t('earlier median','前四标签中位数'),delta.p,c.at(-8)),ev('sum local · '+t('latest median','后四标签中位数'),delta.q,c.at(-4)),ev('global',c.at(-1).global,c.at(-1))],
          [t('Compare pressure corrections and the exact continuity formula for this solver.','核对此求解器的连续性定义和压力修正过程。'),t('Recompute the face flux balance, including sources and storage where relevant.','按需计入源项和储存项，重新核对逐面通量。')],
          t('Compare equal windows with the same time-step convention and independent flux totals.','在相同步长口径下复核等长窗口和独立通量积分。'),
          [[t('Pressure correction may leave larger local defects.','压力修正后可能仍有较大的局部缺口。'),t('The median of the last local output per label grew by at least a factor of ten.','逐标签末次局部输出的中位数增至至少十倍。')],
           [t('A scaling change may affect the logged quantity.','日志量的缩放方式可能发生变化。'),t('An isolated text log does not fix the solver formula or time-step settings.','单份文本无法固定求解器公式与步长设置。')]]);
      }
      const co=s.courant.tail;
      if(co.length>=5&&!s.events.coConflict){
        const prev=co.slice(-5,-1),last=co.at(-1),m=med(prev.map(v=>v.max));
        if(last.max>1&&last.max>=10*Math.max(m,1e-12))add('COURANT_RISE','warning',
          t('The reported maximum Courant number jumped.','日志所报最大 Courant 数突升。'),
          t('Check temporal resolution. A value above one is not a universal instability criterion.','需要复核时间分辨率。超过 1 并非通用失稳判据。'),
          [ev(t('Previous four · median maximum','前四次峰值的中位数'),m,prev[0]),ev(t('Latest maximum','末次峰值'),last.max,last),ev(t('Latest mean','末次均值'),last.mean,last)],
          [t('Compare adjacent deltaT records and local velocity or flux extrema.','核对相邻 deltaT 记录和速度或通量极值。'),t('Find the highest-Co region using the matching mesh and saved state.','用同一网格和保存场定位高 Courant 数区域。')],
          t('With other inputs fixed, compare a shorter step over the same physical interval if applicable.','其余条件不变，适用时在相同物理时间内对比更小时间步。'),
          [[t('A larger time step may amplify the maximum.','时间步增大可能抬升峰值。'),t('The peak exceeded one and reached at least ten times the prior median.','峰值超过 1，且增至前段中位数的至少十倍。')],
           [t('A local flux change or small cell may control the peak.','局部通量变化或小单元也可能主导峰值。'),t('The printed mean and maximum do not identify the governing cell or time-step cause.','打印的均值和峰值尚不能定位控制单元或证明步长成因。')]]);
      }
    }
    const weight={fail:0,warning:1,missing:2};
    issues.sort((a,b)=>weight[a.severity]-weight[b.severity]);
    return {issues,facts,scope:t(
      'Log evidence only. Time is a printed label. ExecutionTime and End are text markers. Linear residuals do not certify outer convergence, field accuracy, saved checkpoints or mass balance.',
      '仅据日志。Time 为输出标签，ExecutionTime 与 End 是文本标记。线性残差不能证明外迭代收敛、场值精度、实际保存状态或质量平衡。')};
  }
  const api=Object.freeze({parse,diagnose});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDFoamLog=api;
})(globalThis);
