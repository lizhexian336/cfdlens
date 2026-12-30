'use strict';
// Reference numbers are constants, exact textbook solutions or a direct
// integral over a prescribed piecewise-linear signal. No production imports.
const grid={h:[4,2,1],pressureRecovery:[.96178,.96854,.97050],order:1.78617,gciPercent:.103083,limit:.97130};
const normal={gamma:1.4,mach:2,pRatio:4.5,rhoRatio:8/3,downstream:1/Math.sqrt(3)};
const time={t:[0,.2,1.1,1.5,2.5,4,5.9,8],cdp:[1,1.4,3.2,4,6,9,12.8,17],cdf:[2,2,2,2,2,2,2,2],
  totalMean:11,drift:8,slope:2};
function waveform(a,times,save){
 const x=[0,.02,.045,.06];for(let i=0;i<174;i++)x.push(.08+.91*(i/173)**1.1);
 const result={station:'L',side:'upper',x,cp:x.map(x=>-.9+times.reduce((s,t)=>s+.43/(1+Math.exp(-450*(x-t))),0)),
   mach:x.map(x=>x<.5?2:1.3),pressure:x.map(x=>x<.5?1:4.5),density:x.map(x=>x<.5?1:8/3),
   normalMach:x.map(x=>x<.5?2:1/Math.sqrt(3)),pressureKind:'absolute',gamma:1.4,machSource:'off_wall'};
 if(!a)return result;
 return {step:save,identity:'same-selected-wing-line',signals:[{...result,pressure:undefined,density:undefined,normalMach:undefined}]};
}
function nominal(){
 return {schema:'CFDLens.EngineeringData/1',
    source:{solver:'calibration record',version:'1',kind:'synthetic',id:'reference'},
    geometry:{id:'teaching body',frame:'XYZ',extent:'half'},
    mesh:{id:'M',cells:64,dimension:3,ordering:'solver-v1',location:'cell'},
    model:{regime:'steady',id:'SA',compressible:true},boundaries:[],trace:[],
    quantities:{area:{value:2,unit:'m²',from:'fixture'},speed:{value:100,unit:'m/s',from:'fixture'},rho:{value:1,unit:'kg/m³',from:'fixture'},
        alpha:{value:0,unit:'deg',from:'fixture'},beta:{value:0,unit:'deg',from:'fixture'},mach:{value:.4,unit:'1',from:'fixture'},
        reynolds:{value:200000,unit:'1',from:'fixture'}},
    reference:{basis:'half',loadMultiplier:1},axes:{drag:[1,0,0],lift:[0,0,1],flow:[1,0,0]}};
}
module.exports={grid,normal,time,waveform,nominal};
