#!/usr/bin/env node
/* Optional headless entry for monitor CSV. Exit 0 means the available
 * windows pass. Exit 2 indicates a missed screen, 3 incomplete and 1 invalid.
 * A pass does not establish physical validation. */
'use strict';
const fs=require('node:fs');
const review=require('./review.js');
try{
  if(process.argv.length!==3)throw Error('usage: node cli.cjs path/to/monitors.csv');
  const path=process.argv[2],state=fs.statSync(path);
  if(!state.isFile()||state.size>12*1024*1024)throw Error('size');
  const s=review.summarize(review.parseCSV(fs.readFileSync(path,'utf8')));
  const status=[s.loads,s.res].includes('fail')?'fail':[s.loads,s.res].includes('missing')?'missing':'pass';
  console.log(JSON.stringify({schema:'CFDLens.Monitors/1',status,scope:'Provided monitor columns only. Physics not validated.',limits:review.limits,...s},null,2));
  process.exitCode={pass:0,fail:2,missing:3}[status];
}catch(e){console.error('Input error:',e.code||e.message);process.exitCode=1}


