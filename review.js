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
  function parseCSV(text){
    check(typeof text==='string'&&text.length<=12*1024*1024,'size');
    let count=1;
    for(let i=0;i<text.length;i++){
      if(text[i]==='\n'||(text[i]==='\r'&&text[i+1]!=='\n'))count++;
      check(count<=limits.rows+2,'length');
    }
    const rows=text.replace(/^\uFEFF/,'').trim().split(/\r\n?|\n/);
    check(rows.length>1&&rows.length<=limits.rows+1,'length');
    check(rows[0].length<=2400,'header');
    const headers=textCells(rows[0]);
    check(headers.length>=3&&headers.length<=limits.columns&&
      headers.slice(0,3).map(a=>a.toLowerCase()).join(',')==='iteration,cl,cd','header');
    const equations=headers.slice(3).map(k=>{
      check(/^res:[A-Za-z][A-Za-z_0-9.\-]{0,37}$/.test(k),'header');return k.slice(4);
    });
    check(new Set(equations.map(k=>k.toLowerCase())).size===equations.length,'header');
    const values=[];
    for(let i=1;i<rows.length;i++){
      check(rows[i].length<=2400,'format');
      const row=textCells(rows[i]);
      check(row.length===headers.length,'format');values.push(row.map(number));
    }
    return history(equations,values);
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
  function summarize(data){
    const {equations,values}=history(data.equations,data.values);
    const tail=values.slice(-limits.window), n=tail.length;
    const mean=x=>x.reduce((s,v)=>s+v,0)/x.length;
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
    const loads=enough?(cl.range<=limits.clRange&&cl.drift<=limits.clDrift&&
      cd.range<=limits.cdRange&&cd.drift<=limits.cdDrift?'pass':'fail'):'missing';
    const failed=residuals.filter(r=>r.status==='fail').length;
    const res=!equations.length||n<limits.window?'missing':failed?'fail':'pass';
    const ratios=tail.filter(r=>r[2]>0).map(r=>r[1]/r[2]);
    const ld=ratios.length===n&&cd.mean>0&&[...ratios,cl.mean/cd.mean].every(finite)?
      {mean:cl.mean/cd.mean,min:Math.min(...ratios),max:Math.max(...ratios)}:null;
    return {count:values.length,first:tail[0][0],end:tail[n-1][0],n,cl,cd,ld,loads,res,failed,residuals};
  }
  function csv(h){
    history(h.equations,h.values);
    return [['iteration','CL','CD',...h.equations.map(t=>'res:'+t.replaceAll(' ','_'))],
      ...h.values].map(r=>r.join(',')).join('\r\n')+'\r\n';
  }
  /* Pair checks apply only to the packaged, prequalified single-grid study.
     They must not be used to establish compatibility for an unknown mesh. */
  function pairing(a,b){
    const aa=a.alpha!==b.alpha,mm=a.mach!==b.mach;
    if(!aa&&!mm)return 'same';
    if(aa&&mm)return 'mixed';
    return aa?'alpha':'mach';
  }
  const api=Object.freeze({parseCSV,history,summarize,csv,limits,pairing,check});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.CFDReview=api;
})(globalThis);

