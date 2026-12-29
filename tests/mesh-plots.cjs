/* Pure Node. The tiny host captures rendered HTML and dispatches only our own
 * probe callbacks. Native focus, keyboard and layout are covered in the app. */
'use strict';
const assert=require('node:assert/strict');
const P=require('../mesh-plots.js');
const M=require('../mesh.js');
function rows(h1,N,r){
  const list=[];
  let cumulative=0,h=h1;
  for(let n=1;n<=N;n++){
    const center=cumulative+h/2;
    cumulative+=h;
    list.push({n,h,cumulative,center,ratio:n===1?null:r});
    h*=r;
  }
  return list;
}
function plan(i){
  const h1=(2+i)*1e-6,r=2,N=3,list=rows(h1,N,r);
  return {model:'geometric',name:'Plan '+(i+1),h1,r,N,H:list.at(-1).cumulative,hn:list.at(-1).h,rows:list,
    yPlus:h1/2e-6,coverage:.7+i*.1,transition:2+i,cells:120*(i+1)};
}
const data={
  active:0,plans:[0,1,2,3].map(plan),
  growth:[{x:1,y:6e-6},{x:1.5,y:9.5e-6},{x:2,y:14e-6}],
  height:[{x:1e-6,y:.5},{x:2e-6,y:1},{x:3e-6,y:1.5}]
};
const noInvalid=html=>assert.doesNotMatch(html,/NaN|Infinity|undefined|<script|<iframe|<img|onerror=|javascript:/i);
const countSvg=html=>(html.match(/<svg /g)||[]).length;
for(const log of [true,false])for(const zh of [true,false]){
  const html=P.print(data,{zh,log});
  noInvalid(html);
  assert.equal(countSvg(html),6);
  assert.ok(html.includes(zh?'预计 Y⁺ 1':'Estimated Y⁺ 1'));
  assert.ok(html.includes(zh?'总厚度 H 14 μm':'Total H 14 μm'));
  assert.ok(html.includes(zh?'中心距壁 10 μm':'Centre 10 μm'));
  assert.equal(html.includes('log(1 + d / h₁)'),log);
  assert.ok(html.includes('Plan 4'));
}
// Verify the actual line coordinates for 2, 4, 8 μm heights on both scales.
// A doubling plot has equal vertical steps only on a logarithmic axis.
function poly(html){
  const m=/<path d="([^"]+)" fill="none" stroke="[^"]+" stroke-width="2.4"/.exec(html);
  return m[1].slice(1).split('L').map(x=>x.split(',').map(Number));
}
const y=P.print(data,{log:false}),z=P.print(data,{log:true});
const log=poly(z),linear=poly(y);
assert.equal(linear.length,3);
assert.equal(log[0][1]-log[1][1],log[1][1]-log[2][1]);
assert.equal(2*(linear[0][1]-linear[1][1]),linear[1][1]-linear[2][1]);
assert.ok(y.includes('14 μm'));
assert.notEqual(P.print({...data,active:2}),y);
assert.equal(countSvg(P.print({plans:[]})),0);
assert.equal(countSvg(P.print({plans:[{rows:[{n:1,h:-1,cumulative:1}]}]})),0);
assert.equal(countSvg(P.print({...data,plans:[{...plan(0),model:'tanh'}]})),2);
assert.equal(countSvg(P.print({...data,height:[{x:1,y:1},{x:1,y:2}]})),5);
assert.equal(countSvg(P.print({...data,growth:[{x:1,y:null}]})),5);
const unsafe=P.print({...data,plans:[{...plan(0),name:'<script>1</script>"&'}]});
noInvalid(unsafe);
assert.ok(unsafe.includes('&lt;script&gt;1&lt;/script&gt;&quot;&amp;'));
for(const N of [1,2,18])for(const r of [1,1+Number.EPSILON,.9,2])for(const log of [true,false]){
  const html=P.print({plans:[{model:'geometric',rows:rows(2e-6,N,r)}]},{log});
  noInvalid(html);assert.equal(countSvg(html),3);
}
function host(width){
  const parts={
    '.mpl-range':{setAttribute(k,v){this[k]=v}},'.mpl-cursor':{},'.mpl-numbers':{},'[data-mpl-key]':{},
    '.mpl-stage':{querySelector:k=>parts[k],getBoundingClientRect:()=>({left:0,top:0,width,height:240})}
  };
  parts['.mpl']={querySelector:k=>parts[k],contains:()=>true};
  const container={clientWidth:width,querySelector:k=>parts[k]};
  const click=dataset=>{
    const btn={dataset,hasAttribute:n=>n==='data-mpl-log'&&dataset.mplLog!=null};
    parts['.mpl'].onclick({target:{closest:()=>btn}});
  };
  return {container,click,parts};
}
for(const width of [288,320,640,1050]){
  const {container,click,parts}=host(width);
  let current,scale;
  P.render(container,data,{zh:false,kind:'mesh',onKind:k=>current=k,onLog:b=>scale=b});
  noInvalid(container.innerHTML);
  const pointer=(x,y)=>parts['.mpl-stage'].onpointerdown({clientX:x,clientY:y});
  pointer(40,0);
  assert.ok(parts['.mpl-numbers'].innerHTML.includes('8 μm'));
  click({mplKind:'thickness'});assert.equal(current,'thickness');
  pointer(0,0);assert.ok(parts['.mpl-numbers'].innerHTML.includes('2 μm'));
  click({mplLog:'1'});assert.equal(scale,true);
  assert.ok(container.innerHTML.includes('Log scale'));
  click({mplKind:'compare'});
  const select=parts['[data-mpl-key]'];
  for(const [key,term]of [['N','Layers N'],['coverage','70 %'],['transition','Core / hₙ'],['cells','120'],['hn','8 μm']]){
    select.value=key;select.onchange();assert.ok(container.innerHTML.includes(term));
  }
  click({mplKind:'yplus'});
  const input=parts['.mpl-range'];
  input.valueAsNumber=3;input.oninput();
  assert.ok(input['aria-valuetext'].includes('Estimated Y⁺ 1.5'));
}
// Feed the four real design requests directly through the shared calculator.
{
  const plans=[
    {solve:'r',h1:2e-6,N:18,H:.0012},
    {solve:'r',h1:2e-6,N:27,H:.00265},
    {solve:'limit',h1:2e-6,H:.00265,rMax:1.2},
    {solve:'H',h1:2e-6,N:20,r:1.2}
  ].map(p=>{
    const result=M.prism(p);assert.ok(result.ok);
    return {...result.values,rows:result.rows,model:result.model};
  });
  const chart=P.print({active:2,plans},{zh:false,key:'r'});
  noInvalid(chart);
  for(const term of ['1.34523','1.23757','Growth r 1.1967154','Layer 31','Total 2.65 mm'])assert.ok(chart.includes(term),term);
  assert.ok(P.print({active:3,plans}).includes('373.376 μm'));
}
// A dense plot keeps the SVG bounded while allowing a non-sampled row to be probed.
{
  const {container,parts}=host(710);
  const large={plans:[{model:'geometric',rows:rows(2e-6,100000,1.000002)}]};
  P.render(container,large,{kind:'thickness',zh:false});
  noInvalid(container.innerHTML);assert.ok(container.innerHTML.length<54000);
  const input=parts['.mpl-range'];
  input.valueAsNumber=81613;input.oninput();
  assert.ok(input['aria-valuetext'].includes('Layer 81613 '));
  const raw=large.plans[0].rows[81612].h;
  assert.ok(input['aria-valuetext'].includes(Number((raw*1e6).toPrecision(7))+' μm'));
  P.render(container,large,{kind:'mesh',log:true});
  noInvalid(container.innerHTML);assert.ok(container.innerHTML.length<54000);
  assert.ok(container.innerHTML.includes('按像素抽样'));
}
console.log('PASS: six mesh plots, SI labels, log scales, report escaping, missing evidence, probes and 100000 layers.');
