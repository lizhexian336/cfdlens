/* Generated, path-independent inputs. No case files or external dependencies. */
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const log=require('../foam-log.js');
const {parse,diagnose}=log;
const head=(exec='simpleFoam',n=1)=>[
  '| :: OpenFOAM: Test |','| Version: v2506 |','Build : sample OPENFOAM=2506',
  'Exec : '+exec,'nProcs : '+n,'trapFpe: Floating point exception trapping enabled (FOAM_SIGFPE).','Starting time loop'
];
const solve=(k='p',a=0.5,b=1e-5,n=5)=>
  'GAMG: Solving for '+k+', Initial residual = '+a+', Final residual = '+b+', No Iterations '+n;
const continuity=(l=3e-6,g=-1e-9,c=2e-8)=>
  'time step continuity errors : sum local = '+l+', global = '+g+', cumulative = '+c;
const co=(x=0.7)=>'Courant Number mean: 0.1 max: '+x;
const done='ExecutionTime = 0.001 s ClockTime = 0 s';
const pack=(lines,h=head(),end=true)=>[...h,...lines,...(end?['End']:[])].join('\n');
const series=(n,f,h)=>pack(Array.from({length:n},(_,i)=>['Time = '+(i+1),...f(i),done]).flat(),h);
const good=series(16,i=>[solve('Ux',0,0,0),solve(),continuity()]);
const lookup=(s,code,l='en')=>diagnose(parse(s),l).issues.find(z=>z.code===code);
function invalid(s,code,line){
  assert.throws(()=>parse(s),e=>e.message===code&&(line===undefined||line===e.line));
}
invalid('','foamFormat');
invalid('Exec: echo\nrun finished\nEnd','foamFormat');
invalid('Time = 12\nresidual,force,0.1\nEnd','foamFormat');
invalid(0,'foamFormat');
invalid(good+'\u0000','foamFormat');
invalid('汉'.repeat(4194305),'size');
invalid('x'.repeat(12300),'foamLimit',1);
invalid(pack(['Time = 1',solve('p',-1),'End']),'foamFormat',9);
const base=parse(good);
assert.equal(base.schema,'CFDLens.OpenFOAMLog/1');
assert.equal(base.bytes,Buffer.byteLength(good));assert.equal(base.lines,good.split('\n').length);
assert.equal(base.kind,'solver');assert.equal(base.segments.length,1);
const s=base.segments[0];
assert.equal(s.procs,1);assert.equal(s.parallel,false);assert.equal(s.mode,'steady');
assert.equal(s.labels,16);assert.equal(s.completed,16);assert.equal(s.lastLabel,'16');
assert.equal(s.fields.find(x=>x.name==='p').tail.length,12);
assert.equal(diagnose(base).issues.length,0);
const text='\ufeff'+pack(['Time = 1.0e-3',co(),solve('p',.3,.02,2),continuity(),solve('p',.041,1e-9,4),continuity(),done],head('icoFoam -parallel',4)).replaceAll('\n','\r\n')+'\r\n';
const trans=parse(text),t=trans.segments[0],row=t.fields[0].tail[0];
assert.equal(t.parallel,true);assert.equal(t.mode,'transient');assert.equal(t.completed,1);
assert.equal(t.firstLabel,'1.0e-3');assert.equal(t.lastLabel,'1.0e-3');assert.equal(t.lastComplete.label,'1.0e-3');
assert.equal(t.continuity.count,2);assert.equal(t.courant.count,1);assert.equal(trans.lines,15);
assert.deepEqual([row.label,row.line,row.firstLine,row.lastLine,row.initial,row.final,row.iterations,row.calls],['1.0e-3',8,10,12,.3,1e-9,6,2]);
assert.deepEqual(diagnose(trans).issues,[]);
const version=parse(pack(['Time = 1s',solve(),done],['| OpenFOAM |','| Version: 13 |','Exec : foamRun -solver incompressibleFluid','PIMPLE: Operating solver in transient mode']));
assert.equal(version.segments[0].mode,'transient');
assert.equal(version.segments[0].version,'13');
assert.ok(!JSON.stringify(parse(good.replace('Exec : simpleFoam','Exec : /opt/not-public/simpleFoam -case /private/project'))).includes('private'));
const multiple=parse(good+'\n'+good);
assert.equal(multiple.kind,'solver');assert.equal(multiple.segments.length,2);
assert.ok(diagnose(multiple).issues.some(i=>i.code==='FOAM_SEGMENTS'));
const restart=pack(['Time = 0.1',solve(),done,'Time = 0.10',solve(),done,'Time = 0.05',solve(),done]);
assert.deepEqual(parse(restart).segments.map(t=>t.labels),[1,1,1]);
assert.ok(lookup(restart,'FOAM_OVERLAP'));
const interrupted=pack(['Time = 9',solve(),done,'Time = 10',solve('U')],head(),false);
assert.equal(parse(interrupted).segments[0].completed,1);
assert.equal(parse(interrupted).segments[0].lastComplete.label,'9');
assert.ok(lookup(interrupted,'FOAM_NO_END'));assert.ok(lookup(interrupted,'FOAM_PARTIAL'));
assert.ok(lookup(pack(['Time = 1',solve(),'Time = 2',solve(),done]),'FOAM_PARTIAL'));
const cap=series(12,i=>[solve('p',.7,i%2?.8:.5,2),continuity()]);
assert.equal(lookup(cap,'FOAM_LINEAR_STALL').level,'L3');
assert.ok(lookup(cap,'FOAM_LINEAR_STALL').evidence.some(e=>e.value===6));
assert.ok(!lookup(series(12,i=>[solve('p',1e-9,1e-9,0)]),'FOAM_LINEAR_STALL'));
assert.ok(lookup(series(12,i=>[solve('p',1e-7*(2**i),1e-10,6)]),'FOAM_INITIAL_RISE'));
assert.ok(lookup(series(12,i=>[solve(),continuity(1e-6*(2**i))]),'FOAM_CONTINUITY_RISE'));
assert.ok(lookup(series(10,i=>[co(i>=8?8:.2),solve()],head('pimpleFoam')),'FOAM_COURANT_RISE'));
assert.ok(!lookup(series(12,i=>[solve('p',1e-7*(2**i),1e-10,6)],head('icoFoam')),'FOAM_INITIAL_RISE'));
const fatal=pack(['Time = 1',solve(),'[2] --> FOAM FATAL IO ERROR:','[2] detail omitted','[2] FOAM exiting'],head('simpleFoam -parallel',4),false);
assert.ok(lookup(fatal,'FOAM_FATAL_IO').evidence[0].at.includes('10'));
const fp=pack(['Time = 5',solve('p','-nan',1,1),'Floating point exception (core dumped)'],head(),false);
assert.equal(lookup(fp,'FOAM_NONFINITE').severity,'fail');
assert.equal(lookup(fp,'FOAM_FPE').severity,'fail');
assert.ok(lookup(pack(['Time = 0.004',continuity('inf'),done]),'FOAM_NONFINITE'));
assert.ok(lookup(pack(['Time = 1','[1] '+solve(),done],head('simpleFoam -parallel',4)),'FOAM_RANKS'));
const mesh=['| OpenFOAM: Test |','Exec : checkMesh -allGeometry','Time = constant','    cells: 2800','Checking topology...'];
const bad=[...mesh,'***Concave cells (using face planes) found, number of cells: 7','Failed 1 mesh checks.','End'].join('\n');
assert.equal(parse(bad).kind,'mesh');assert.equal(lookup(bad,'FOAM_MESH_FAIL').level,'L3');
assert.deepEqual(diagnose(parse([...mesh,'Mesh OK.','End'].join('\n'))).issues,[]);
const forces=(col,drag)=>pack(['Time = 4',solve(),done,'forceCoeffs body write:',col,drag,'Cl: 0.5 0.45 0.05 0']);
const cols='Coefficient Total Pressure Viscous Internal';
assert.ok(lookup(forces(cols,'Cd: 0.055 0.04 0.01 0.005'),'FOAM_FORCE_SUM')===undefined);
assert.ok(lookup(forces(cols,'Cd: 0.0500000 0.048003 0.01 0.004'),'FOAM_FORCE_SUM'));
assert.ok(!lookup(forces('Coefficient Total Viscous Pressure Internal','Cd: 0.0500000 0.048003 0.01 0.004'),'FOAM_FORCE_SUM'));
for (const raw of [good,cap,text,interrupted,fatal,fp,bad,restart]){
  const rec=parse(raw);
  assert.deepEqual(JSON.parse(JSON.stringify(rec)),rec);
  for(const ln of ['zh','en']){
    const d=diagnose(rec,ln);
    assert.ok(d.facts.length&&d.scope);
    for(const {code,level,severity,evidence,causes,actions,retest,symptom,impact} of d.issues){
      assert.ok(/^FOAM_[A-Z_]+$/.test(code));assert.ok(['fail','warning','missing'].includes(severity));
      assert.ok([symptom,impact,retest].every(t=>typeof t==='string'&&t.length));
      assert.ok(evidence.length&&actions.length);
      if(level==='L3')assert.ok(causes.length>=2&&causes.every(t=>t.hypothesis&&t.reason));
    }
  }
}
// Case names and replay order must not decide a result.
assert.ok(lookup(good+'\n'+good,'FOAM_OVERLAP'));
const continued=good+'\n'+series(4,i=>[solve('p',.2,.3,2)]).replace(/Time = (\d+)\n/g,(_,x)=>'Time = '+(+x+16)+'\n');
assert.ok(lookup(continued,'FOAM_SEGMENTS'));assert.ok(!lookup(continued,'FOAM_OVERLAP'));
assert.equal(parse(continued).segments.at(-1).completed,4);
const tooFew=series(2,i=>[solve('p',.4,.5,2)]);
assert.ok(!lookup(tooFew+'\n'+tooFew,'FOAM_LINEAR_STALL'));
invalid(Array(17).fill(good).join('\n'),'foamLimit');
invalid(pack(['Time = 1',...Array.from({length:33},(_,i)=>solve('q'+i)),done]),'foamLimit');
invalid('\n'.repeat(220001),'foamLimit',220001);
invalid(pack(['Time = constant',solve(),done]),'foamFormat');
const nanAfter=pack(['Time = 1',solve(),done,'Time = nan',solve()],head(),false);
assert.equal(lookup(nanAfter,'FOAM_NONFINITE').evidence[0].at,'line 11');
assert.ok(lookup(pack(['Time = 1',solve(),done,'[3] '+solve('p','inf',1,2)],head('simpleFoam -parallel',4)),'FOAM_NONFINITE'));
assert.ok(lookup(pack(['Time = 1',solve(),done,'[1] '+continuity('inf')],head('simpleFoam -parallel',4)),'FOAM_NONFINITE'));
assert.ok(lookup(pack(['Time = 1',solve(),done,'deltaT = NaN'],head('pimpleFoam')),'FOAM_NONFINITE'));
assert.ok(lookup(pack(['Time = 3',solve(),done,'Courant Number mean: 0.1 max: 0.01'],head('pimpleFoam')),'FOAM_COURANT_CONFLICT'));
assert.equal(parse(pack([co(.2),'Time = 0.2',solve(),done,co(.8),'Time = 0.21',solve(),done],head('pimpleFoam'))).segments[0].courant.peak.label,null);
assert.ok(lookup(pack(['PIMPLE: Operating solver in transient mode','Time = 1',solve(),done]),'FOAM_MODE_CONFLICT'));
assert.ok(lookup(pack(['Time = 1',solve(),done],head('simpleFoam -parallel',1)),'FOAM_RANK_CONFLICT'));
assert.ok(lookup(pack(['Time = 1',solve(),done],['| OpenFOAM: Test |','| Version: v2506 |','Build : sample OPENFOAM=2312','Exec : simpleFoam']),'FOAM_VERSION_CONFLICT'));
assert.ok(lookup(pack(['Time = 1','Solving for fluid region air',solve(),'Solving for solid region wall',solve(),done],head('chtMultiRegionFoam')),'FOAM_REGIONS'));
assert.ok(lookup(pack(['Time = 1',solve(),'End','--> FOAM FATAL ERROR:'],head(),false),'FOAM_ABORT'));
assert.equal(lookup(pack(['Time = 1',solve(),done,'Killed'],head(),false),'FOAM_ABORT').level,'L2');
assert.ok(lookup(pack(['Time = 1',solve(),done,'forceCoeffs c write:',cols]),'FOAM_FORCE_LAYOUT'));
const boxed=pack(['Time = 1',solve('k'), 'bounding k, min: -0.042 max: 2.45 average: 0.045',done]);
assert.equal(lookup(boxed,'FOAM_BOUNDING').level,'L3');
assert.ok(lookup(pack(['Time = 1',solve(), 'bounding omega, min: -NaN max: 12 average: 1',done]),'FOAM_NONFINITE'));
const mk=[...mesh,'***Error in face tets: 3 faces with low quality or negative volume decomposition tets.'];
assert.ok(lookup([...mk,'Failed 1 mesh checks.','Mesh OK.','End'].join('\n'),'FOAM_MESH_CONFLICT'));
assert.ok(lookup([...mk,'Mesh OK.','End'].join('\n'),'FOAM_MESH_FLAGGED'));
assert.ok(lookup(series(9,i=>[solve('Ux'),...(i<8?[solve('p')]:[])]),'FOAM_FIELD_GAP'));
assert.ok(!lookup(series(9,i=>[solve('Ux'),...(i<8?[solve('p')]:[])],head('icoFoam')),'FOAM_FIELD_GAP'));
assert.ok(lookup(pack(['Time = 1',solve('p',1e-4,1e-5),'Solving for p, Initial residual = 1e-2, Final res',done]),'FOAM_MALFORMED'));
assert.ok(lookup(pack(['Time = 1',solve(),done,'Time = 2',solve('p',1e-4,1e-3,5)],head(),false),'FOAM_PARTIAL'));
assert.equal(parse(pack(['Time = 1',solve(),done,'Time = 2',solve('p',1e-4,1e-3,5)],head(),false)).segments[0].fields[0].tail.at(-1).label,'1');
assert.ok(!lookup(series(20,i=>[solve('p',.01,.001,2),solve('p',.0001,0,1)]),'FOAM_LINEAR_STALL'));
assert.ok(lookup(pack(['Time = 1',solve(),done,'[0] MPI_ABORT was invoked on rank 0'],head('simpleFoam -parallel',2),false),'FOAM_ABORT'));
assert.ok(!lookup(pack(['Time = 1',solve(),done,'trapFpe: Floating point exception trapping enabled (FOAM_SIGFPE).']),'FOAM_FPE'));
const slow=series(500,i=>[co(),solve('p',1e-8,1e-10,15),solve('p',1e-9,1e-11,6),continuity()]);
const tLong=parse(slow);assert.equal(tLong.segments[0].fields[0].calls,1000);
assert.equal(tLong.segments[0].fields[0].iterations,10500);assert.ok(JSON.stringify(tLong).length<24000);
assert.equal(lookup(pack(['Time = 1',solve(),'[3] --> FOAM FATAL ERROR:'],head('simpleFoam -parallel',4)),'FOAM_ABORT').evidence[0].at,'line 10 · rank 3');
assert.ok(lookup(pack(['Time = 1','deltaT = NaN']),'FOAM_NONFINITE'));
assert.ok(lookup(pack(['Time = 1',solve(),done,'FOAM parallel run aborting'],head('simpleFoam -parallel',8),false),'FOAM_ABORT'));
const modern=parse(pack(['Time = 1',solve(),done],['OpenFOAM v2312','Exec : foamRun','PIMPLE: Operating solver in steady-state mode']));
assert.equal(modern.segments[0].version,'v2312');assert.equal(modern.segments[0].mode,'steady');
assert.equal(parse(pack(['Time = 1',solve('p','-0',0,0),done])).segments[0].fields[0].tail[0].initial,0);
const incomplete=pack(['Time = 1',solve(),done,'Time = 2',solve('p',.01,1e-4),'ExecutionTime = 1']);
assert.ok(lookup(incomplete,'FOAM_PARTIAL'));
const migrated=pack(['Time = 1',solve(),done],head('"/installation with spaces/bin/simpleFoam" -case "case name"'));
assert.equal(parse(migrated).segments[0].mode,'steady');assert.ok(!JSON.stringify(parse(migrated)).includes('installation with'));
assert.ok(lookup(pack(['Time = 3',solve(),done,'[2] FOAM parallel run exiting'],head('simpleFoam -parallel',3),false),'FOAM_ABORT'));
// Whitespace runs in unrecognized text must not create extra force blocks.
const padded=good.replace('Starting time loop','Starting time loop\nforceCoeffs'+' '.repeat(6500)+'write-no-table');
assert.equal(parse(padded).segments[0].forces.blocks,0);
const browser=vm.createContext({TextEncoder});
vm.runInContext(fs.readFileSync(require.resolve('../foam-log.js'),'utf8'),browser);
assert.deepEqual(JSON.parse(JSON.stringify(browser.CFDFoamLog.diagnose(browser.CFDFoamLog.parse(cap),'zh'))),diagnose(parse(cap),'zh'));
console.log('PASS: OpenFOAM log reader, row provenance, correction ordering, restart isolation, evidence and browser parity.');
