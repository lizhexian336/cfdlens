/* CFDLens • local, deterministic screening of steady force histories.
 * No solver calls or external dependencies. See METHODS.md for conventions. */
'use strict';
(function(root){
  const error=code=>{throw new Error(code)};
  const check=(ok,code)=>{if(!ok)error(code)};
  const finite=Number.isFinite;
  const limits=Object.freeze({min:150,window:50,clRange:0.002,cdRange:0.0005,
    clDrift:0.0005,cdDrift:0.00015,residual:0.001,mass:0.001,rows:100000,columns:27});
  const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/;
  function number(s){
    check(typeof s==='string'&&decimal.test(s)&&s.length<=64,'number');
    const v=Number(s);
    check(finite(v)&&Math.abs(v)<=1e60&&(v!==0||!/[1-9]/.test(s.split(/[Ee]/)[0])),'number');
    return v;
  }
  function textCells(r){
    return r.split(',').map(t=>{
      t=t.trim();
      if(t[0]==='"'&&t[t.length-1]==='"')t=t.slice(1,-1).trim();
      check(t&&t.length<=85&&!t.includes('"'),'format');return t;
    });
  }
  function problem(code,line,info={}){
    const e=new Error(code);
    if(Number.isSafeInteger(line))e.line=line;
    Object.assign(e,info);throw e;
  }
  const componentKeys=['CLp','CLf','CDp','CDf','CM'];
  function parseCSV(text){
    check(typeof text==='string'&&text.length<=12*1024*1024,'size');
    let count=1;
    for(let i=0;i<text.length;i++){
      if(text[i]==='\n'||(text[i]==='\r'&&text[i+1]!=='\n'))count++;
      check(count<=limits.rows+2,'length');
    }
    const rows=text.replace(/^\uFEFF/,'').trimEnd().split(/\r\n?|\n/);
    if(rows.length<2||rows.length>limits.rows+1)problem('length',rows.length);
    if(rows[0].length>2400)problem('header',1);
    let headers;
    try{headers=textCells(rows[0])}catch{problem('header',1)}
    const names=headers.map(k=>k.toLowerCase());
    const req=['iteration','cl','cd'];
    const omitted=req.filter(n=>!names.includes(n));
    if(omitted.length)problem('header',1,{detail:'required',field:omitted.join(', ')});
    if(headers.length>limits.columns)problem('header',1,{detail:'columns'});
    const dup=names.findIndex((name,i)=>names.indexOf(name)!==i);
    if(dup>=0)problem('header',1,{detail:'duplicate',column:dup+1});
    const use=req.map(n=>names.indexOf(n)),extra=[],equations=[],components={};
    for(const [i,key]of headers.entries()){
      if(use.includes(i))continue;
      const part=componentKeys.find(k=>k.toLowerCase()===names[i]);
      if(part){components[part]=[];extra.push([part,i]);continue}
      if(!/^res:[A-Za-z][A-Za-z_0-9.\-]{0,37}$/.test(key))problem('header',1,{detail:'unknown',column:i+1});
      equations.push(key.slice(4));use.push(i);
    }
    const values=[];
    for(let i=1;i<rows.length;i++){
      if(rows[i].length>2400)problem('format',i+1);
      let row;
      try{row=textCells(rows[i])}catch{problem('format',i+1,{detail:'empty'})}
      if(row.length!==headers.length)problem('format',i+1,{detail:'columns',found:row.length,expected:headers.length});
      const numbers=row.map((v,j)=>{
        try{return number(v)}catch{problem('number',i+1,{field:headers[j],column:j+1})}
      });
      const step=numbers[use[0]];
      const prev=values.at(-1)?.[0];
      if(!Number.isSafeInteger(step)||step<0)problem('steps',i+1,{detail:'index',step});
      if(i>1&&step!==prev+1)problem('steps',i+1,{detail:step===prev?'repeat':step<prev?'restart':'gap',prev,step});
      values.push(use.map(col=>numbers[col]));
      for(const [k,j]of extra)components[k].push(numbers[j]);
    }
    const h=history(equations,values);
    if(extra.length)h.components=components;
    return h;
  }
  function history(equations,values){
    check(Array.isArray(equations)&&equations.length<=limits.columns-3&&
      equations.every(k=>typeof k==='string'&&/^[A-Za-z][A-Za-z_0-9.\- ]{0,54}$/.test(k))&&
      new Set(equations.map(a=>a.toLowerCase())).size===equations.length,'header');
    check(Array.isArray(values)&&values.length>=1&&values.length<=limits.rows,'length');
    values.forEach((row,i)=>{
      check(Array.isArray(row)&&row.length===3+equations.length&&
        row.every(v=>finite(v)&&Math.abs(v)<=1e60),'number');
      check(Number.isSafeInteger(row[0])&&row[0]>=0&&(!i||row[0]===values[i-1][0]+1),'steps');
    });
    return {equations,values};
  }
  function exceeds(x,threshold,d){
    const scale=Math.max(Math.abs(d.low),Math.abs(d.high),threshold);
    return x>threshold+Math.min(4*Number.EPSILON*scale,threshold*1e-11);
  }
  function summarize(data){
    const {equations,values}=history(data.equations,data.values);
    const tail=values.slice(-limits.window), n=tail.length;
    // Center means before summing. Differences near a nonzero offset
    // should not depend on the row order of equal samples.
    const mean=x=>x[0]+x.reduce((s,v)=>s+(v-x[0]),0)/x.length;
    const stats=i=>{
      const y=tail.map(r=>r[i]),hi=Math.max(...y),lo=Math.min(...y);
      return {mean:mean(y),range:hi-lo,low:lo,high:hi,last:y[n-1],
        drift:n===limits.window?Math.abs(mean(y.slice(0,25))-mean(y.slice(25))):null};
    };
    const cl=stats(1),cd=stats(2),enough=values.length>=limits.min;
    const residuals=equations.map((name,i)=>{
      const peak=Math.max(...tail.map(row=>Math.abs(row[i+3])));
      const step=tail.find(row=>Math.abs(row[i+3])===peak)[0];
      return {name,peak,step,status:n<limits.window?'missing':peak>limits.residual?'fail':'pass'};
    });
    const stable=(d,k)=>!exceeds(d.range,limits[k+'Range'],d)&&!exceeds(d.drift,limits[k+'Drift'],d);
    const loads=enough?(stable(cl,'cl')&&stable(cd,'cd')?'pass':'fail'):'missing';
    const failed=residuals.filter(r=>r.status==='fail').length;
    const res=!equations.length||n<limits.window?'missing':failed?'fail':'pass';
    const ratios=tail.filter(r=>r[2]>0).map(r=>r[1]/r[2]);
    const ld=ratios.length===n&&cd.mean>0&&[...ratios,cl.mean/cd.mean].every(finite)?
      {mean:cl.mean/cd.mean,min:Math.min(...ratios),max:Math.max(...ratios)}:null;
    return {count:values.length,first:tail[0][0],end:tail[n-1][0],n,cl,cd,ld,loads,res,failed,residuals};
  }
  function csv(h){
    history(h.equations,h.values);
    const kk=componentKeys.filter(k=>h.components?.[k]!=null);
    check(kk.every(k=>Array.isArray(h.components[k])&&h.components[k].length===h.values.length&&h.components[k].every(finite)),'number');
    const residuals=h.equations.map(t=>'res:'+t.replaceAll(' ','_'));
    check(new Set(residuals.map(k=>k.toLowerCase())).size===residuals.length,'header');
    return [['iteration','CL','CD',...residuals,...kk],
      ...h.values.map((r,i)=>kk.length?[...r,...kk.map(k=>h.components[k][i])]:r)].map(r=>r.join(',')).join('\r\n')+'\r\n';
  }
  /* Pair checks apply only to the packaged, prequalified single-grid study.
     They must not be used to establish compatibility for an unknown mesh. */
  function pairing(a,b){
    const aa=a.alpha!==b.alpha,mm=a.mach!==b.mach;
    if(!aa&&!mm)return 'same';
    if(aa&&mm)return 'mixed';
    return aa?'alpha':'mach';
  }
  const api=Object.freeze({parseCSV,history,summarize,csv,limits,pairing,check,exceeds});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.CFDReview=api;
})(globalThis);

