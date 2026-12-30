#!/usr/bin/env node
/* Read-only diagnostic entry. No application service or solver required.
 * See METHODS.md for scope, input forms and exit codes. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const R=global.CFDReview=require('./review.js');
require('./io.js');
const D=require('./diagnostics.js');
const W=require('./wall-feedback.js');
const args=process.argv.slice(2);
const lang=args.includes('--zh')?'zh':'en',T=(en,zh)=>lang==='zh'?zh:en;
const files=args.filter(x=>!['--log','--zh','--batch'].includes(x));
const batch=args.includes('--batch');
function fail(code){throw new Error(code)}
function statusFor(s,v){
  if(v.invalid)return 'invalid';
  if(v.status==='fail')return 'fail';
  if(!s||[s.loads,s.res].includes('missing')||v.issues.some(t=>t.severity==='missing'))return 'missing';
  if([s.loads,s.res].includes('fail'))return 'fail';
  // CSV window status is distinct from the interpretation of signed CD.
  if(v.status==='warning'&&v.issues.some(x=>x.severity==='warning'&&x.code!=='DRAG_SIGN'))return 'review';
  return 'pass';
}
async function processInput(file){
  let identity;
  try{
    const base=path.basename(file),json=/\.json$/i.test(base)&&!args.includes('--log');
    const log=args.includes('--log')||CFDInput.isLog(base);
    const state=fs.statSync(file);
    if(!state.isFile())fail('input');
    if(state.size>(json?96:12)*1048576)fail('size');
    const buf=fs.readFileSync(file);
    if(buf.length!==state.size)fail('input');
    identity=crypto.createHash('sha256').update(buf).digest('hex');
    let data;
    if(log){
      data={family:'OpenFOAM',foamLog:await CFDInput.logInput(buf)};
    }else if(json){
      data=await CFDInput.report(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf)));
    }else{
      const text=new TextDecoder('utf-8',{fatal:true}).decode(buf);
      data=W.isWallCSV(text)?W.readCSV(text,base,identity):{...R.parseCSV(text),family:'CSV'};
    }
    const s=data.values?R.summarize(data):null;
    const diagnosis=D.diagnose(data,lang);
    const monitorStatus=s?([s.loads,s.res].includes('fail')?'fail':[s.loads,s.res].includes('missing')?'missing':'pass'):'not_applicable';
    let status=statusFor(s,diagnosis);
    if(data.wallTable){
      const w=diagnosis.wallFeedback,x=w?.selected;
      status=!w||w.invalid||w.valid<w.flagged||x&&x.trial?.status!=='calculated'?'missing':'review';
    }
    if(json&&status==='pass'&&(data.recordIncomplete||data.unverifiedChecks?.length||data.recordWarning))
      status=data.recordWarning?'review':'missing';
    return {schema:data.family==='CSV'?'CFDLens.Monitors/1':'CFDLens.Audit/1',input:base,sha256:identity,format:data.family,
      status,monitorStatus,scope:s?T('Provided monitors and available evidence only. Physics not validated.','限所给监视器和可用证据，物理精度未验证。'):diagnosis.scope,
      ...(s?{limits:R.limits,...s}:{}),diagnosis};
  }catch(e){
    const diagnosis=D.invalid(e,lang);
    return {schema:'CFDLens.Audit/1',input:path.basename(file),sha256:identity||null,status:'invalid',diagnosis};
  }
}
(async()=>{
  if(!files.length||files.length>(batch?12:1)||files.some(k=>k.startsWith('--'))){
    console.error('Usage: node cli.cjs [--zh] [--log] [--batch] file [file ...]');process.exitCode=1;return;
  }
  const results=[];
  for(const file of files)results.push(await processInput(file));
  const status=['invalid','fail','review','missing','pass'].find(k=>results.some(n=>n.status===k));
  const result=batch?{schema:'CFDLens.Batch/1',status,results}:results[0];
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
  process.exitCode={pass:0,invalid:1,fail:2,missing:3,review:3}[status];
})().catch(err=>{console.error('Cannot complete review:',err.name);process.exitCode=1});
