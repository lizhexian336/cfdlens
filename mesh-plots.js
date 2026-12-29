/* Offline prism-layer graphics. The caller owns all physical quantities in SI.
 * The SVG samples the display only. The probe reads the original input rows.
 */
'use strict';
(function(root){
  const kinds=['mesh','thickness','cumulative','growth','yplus','compare'];
  const metrics=['h1','yPlus','N','H','r','hn','coverage','transition','cells'];
  const widgets=new WeakMap();
  const ok=v=>Number.isFinite(v)&&v>0;
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt=(v,d=7)=>Number.isFinite(v)?Number(v.toPrecision(d)).toString().replace(/e\+/,'e'):'—';
  const pt=v=>Number(v.toFixed(2));
  const bound=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
  const xy=(x,y)=>pt(x)+','+pt(y);
  const ink='#17394c',muted='#4b6577',grid='#dce6eb',teal='#00776a',blue='#256f9c',focus='#b4510b';
  const font="Segoe UI, Microsoft YaHei UI, PingFang SC, sans-serif";
  const text=(x,y,s,anchor='start',color=muted,size=12,weight=400)=>
    `<text x="${pt(x)}" y="${pt(y)}" text-anchor="${anchor}" fill="${color}" font-weight="${weight}" font-size="${size}">${esc(s)}</text>`;
  const line=(x,y,u,v,color=grid,w=1,dash='')=>
    `<path d="M${xy(x,y)} L${xy(u,v)}" fill="none" stroke="${color}" stroke-width="${w}"${dash?' stroke-dasharray="'+dash+'"':''}/>`;
  const dot=(x,y,color=teal,r=3)=>`<circle cx="${pt(x)}" cy="${pt(y)}" r="${r}" fill="${color}" stroke="white" stroke-width="1.4"/>`;
  const rect=(x,y,w,h,fill,r=0)=>`<rect x="${pt(x)}" y="${pt(y)}" width="${pt(w)}" height="${pt(h)}" rx="${r}" fill="${fill}"/>`;
  const name=(p,i)=>typeof p?.name==='string'&&p.name.trim()?p.name.trim().slice(0,120):String.fromCharCode(65+i);
  const shorten=(s,cap)=>{
    let u=0,out='';
    for(const c of s){u+=c.codePointAt(0)>255?1.75:1;if(u>cap)return out+'…';out+=c}
    return out;
  };
  const lengthUnit=v=>Math.abs(v)<1e-3?['μm',1e6]:Math.abs(v)<1?['mm',1e3]:['m',1];
  const measured=(v,unit)=>ok(v)?fmt(v*unit[1])+' '+unit[0]:'—';
  const dist=v=>measured(v,lengthUnit(v));
  const labels=T=>({
    kinds:[T('Mesh','网格分布'),T('Layer','单层厚度'),T('Stack','累计厚度'),'H(r)','Y⁺(h₁)',T('Compare','方案对比')],
    titles:[T('Prism layers','棱柱层分布'),T('Layer thickness','单层厚度'),T('Cumulative thickness','累计厚度'),
      T('Growth and total thickness','增长率与总厚度'),T('Height and estimated Y⁺','首层高度与预计 Y⁺'),T('Plan comparison','方案对比')],
    metrics:{h1:T('First height h₁','首层完整高度 h₁'),yPlus:T('Estimated Y⁺','预计 Y⁺'),N:T('Layers N','层数 N'),
      H:T('Total height H','总厚度 H'),r:T('Growth r','相邻层增长率 r'),hn:T('Last height hₙ','末层厚度 hₙ'),
      coverage:T('Coverage H / δ₉₉','覆盖比例 H / δ₉₉'),transition:T('Core / hₙ','核心网格尺寸 / hₙ'),cells:T('Estimated prism cells','预计棱柱单元数')}
  });
  function firstAt(count,getter,target){
    let lo=0,hi=count-1;
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(getter(mid)<target)lo=mid+1;else hi=mid}
    return lo;
  }
  function closest(count,getter,target){
    const i=firstAt(count,getter,target);
    return i&&Math.abs(getter(i-1)-target)<Math.abs(getter(i)-target)?i-1:i;
  }
  // Use logarithms of the positive coordinates for the scale only.
  // For a wall at zero a shifted logarithm is explicitly labelled.
  function scale(lo,hi,log,shift=0){
    const f=shift?v=>Math.log1p(v/shift):log?Math.log:v=>v;
    const g=shift?v=>shift*Math.expm1(v):log?Math.exp:v=>v;
    const a=f(lo),b=f(hi),width=b-a;
    if(!Number.isFinite(width)||width<0)return null;
    return {t:v=>width===0 ? .5 : (f(v)-a)/width,v:t=>t<=0?lo:t>=1?hi:g(a+t*width),constant:!width};
  }
  function tick(s,count,integer=false){
    if(s.constant||integer&&count===1)return [s.v(.5)];
    const result=[];
    for(let j=0;j<count;j++){
      const x=s.v(j/(count-1)),v=integer?Math.round(x):x;
      if(Number.isFinite(v)&&result.at(-1)!==v)result.push(v);
    }
    return result;
  }
  function tickLabels(values){
    const distinct=new Set(values).size;
    for(let d=4;d<=7;d++){
      const result=values.map(x=>{
        const word=fmt(x,d);
        return word.length<=8?word:x.toExponential(Math.min(3,d-1)).replace('e+','e');
      });
      if(new Set(result).size===distinct)return result;
    }
    // A sub-pixel difference must not look like repeated identical axis labels.
    return values.map((x,i)=>i===0?fmt(x,7):'Δ'+fmt(x-values[0],3));
  }
  function xAxis(s,left,right,base,caption,integer=false){
    let n=right-left<265?3:right-left<450?4:6;
    if(integer)n=Math.min(n,Math.max(1,Math.round(s.v(1)-s.v(0))+1));
    let ticks,words,clash;
    do{
      ticks=tick(s,n,integer);
      words=tickLabels(ticks);
      let prev=-Infinity;
      clash=ticks.some((v,i)=>{
        const x=left+s.t(v)*(right-left),length=words[i].length*6.6;
        const start=x-(i===0?0:i===ticks.length-1?length:length/2);
        if(start<prev+7)return true;
        prev=start+length;return false;
      });
    }while(clash&&--n>1);
    let html=line(left,base,right,base,'#aec2ce');
    ticks.forEach((v,i)=>{
      const x=left+s.t(v)*(right-left);
      const align=ticks.length===1?'middle':i===0?'start':i===ticks.length-1?'end':'middle';
      html+=line(x,base,x,base+4,'#a5bdc9')+text(x,base+17,words[i],align,muted,11);
    });
    return html+text((left+right)/2,base+36,caption,'middle',ink,12,600);
  }
  function yAxis(s,left,right,top,base){
    const vals=tick(s,5),words=tickLabels(vals);
    return vals.map((v,i)=>{
      const y=base-s.t(v)*(base-top);
      return line(left,y,right,y)+text(left-9,y+4,words[i],'end',muted,words[i].length>8?10:11);
    }).join('');
  }
  function geometry(rows){
    if(!Array.isArray(rows)||rows.length<1)return false;
    let end=0;
    for(let i=0;i<rows.length;i++){
      const v=rows[i];
      if(!v||v.n!==i+1||!ok(v.h)||!ok(v.cumulative)||v.cumulative<=end)return false;
      end=v.cumulative;
    }
    return true;
  }
  const layerInfo=(v,T)=>[
    [T('Layer','层号'),v.n],[T('Height','单层'),dist(v.h)],
    [T('Total','累计'),dist(v.cumulative)],[T('Centre','中心距壁'),dist(v.center)]
  ];
  const isTanh=p=>p?.model==='tanh'||p?.mode==='tanh'||p?.growthMode==='tanh';
  function stack(config,rows){
    const {w,h,T,log}=config;
    const count=rows.length,H=rows.at(-1).cumulative,h1=rows[0].h;
    const [unit,factor]=lengthUnit(H),max=H*factor;
    const left=61,right=w-16,top=36,bottom=h-36;
    const sy=scale(0,max,log,log?h1*factor:0);
    if(!sy)return null;
    const Y=v=>bottom-sy.t(v*factor)*(bottom-top);
    const X=left+Math.round((right-left)*.53);
    let body=text(6,16,T('Wall distance','法向距壁')+' / '+unit,'start',ink,12,600)+
      text(right,16,(w<330?'':'N = '+count+'   ·   ')+'H = '+dist(H),'end',teal,12,600)+
      rect(left,top,right-left,bottom-top,'#edf7f8')+yAxis(sy,left,right,top,bottom);
    const cols=Math.max(4,Math.round((right-left)/47));
    for(let i=0;i<=cols;i++){
      const x=left+(right-left)*i/cols;
      body+=line(x,top,x,bottom,'#91b8bf',1);
    }
    // Show real grid boundaries at display resolution, never invented uniform layers.
    let prev=bottom+2,drawn=0,path='';
    for(let i=0;i<count;i++){
      const y=Y(rows[i].cumulative);
      if(prev-y<1.45&&i!==count-1)continue;
      path+='M'+xy(left,y)+'H'+right;
      prev=y;drawn++;
    }
    body+=`<path d="${path}" fill="none" stroke="#30848c" stroke-width="1.15"/>`;
    for(let x=left;x<=right-7;x+=11)body+=line(x,bottom+7,x+6,bottom,'#7896a6');
    body+=line(left,bottom,right,bottom,ink,2.6)+text(left,bottom+24,T('Wall','壁面')+'  d = 0','start',ink,12,600)+
      text(right,bottom+24,'h₁ = '+dist(h1),'end',teal,12,600);
    const note=[T('Tangential grid is schematic.','切向网格仅作示意。')];
    if(log)note.push(T('Normal scale log(1 + d / h₁) includes the wall.','法向刻度用 log(1 + d / h₁)，保留零壁面。'));
    if(drawn<count)note.push(T('Close lines share a pixel. Probe every layer below.','密集边线按像素抽样，可逐层查读。'));
    return {body,count,note:note.join(' '),initial:0,
      hit:(x,y)=>firstAt(count,i=>rows[i].cumulative,sy.v((bottom-y)/(bottom-top))/factor),
      values:i=>layerInfo(rows[i],T),
      cursor:i=>{
        const v=rows[i],edge=i?rows[i-1].cumulative:0,y=Y(v.cumulative),prev=Y(edge);
        let mark='<g opacity=".67">'+rect(left,y,right-left,prev-y,'#f7d2a2')+'</g>'+line(left,y,right,y,focus,1.8);
        if(ok(v.center)&&v.center>=edge&&v.center<=v.cumulative){
          const center=Y(v.center);
          mark+=line(left,center,right,center,focus,1,'4 4')+dot(X,center,focus,4.5);
        }
        return mark;
      }};
  }
  function curve(config,rows,plan){
    const {kind,w,h,log,T}=config;
    const layers=kind==='thickness'||kind==='cumulative',growth=kind==='growth';
    const count=rows.length;
    const X=i=>layers?rows[i].n:rows[i].x;
    const Y=i=>layers?rows[i][kind==='thickness'?'h':'cumulative']:rows[i].y;
    let min=Infinity,max=0;
    for(let i=0;i<count;i++){
      if(!rows[i]||!ok(X(i))||!ok(Y(i))||i&&X(i)<=X(i-1))return null;
      min=Math.min(min,Y(i));max=Math.max(max,Y(i));
    }
    const [xu,kx]=kind==='yplus'?lengthUnit(X(count-1)):['',1];
    const [yu,ky]=kind==='yplus'?['',1]:lengthUnit(max);
    const sx=scale(X(0)*kx,X(count-1)*kx,false);
    const sy=scale(log?min*ky:0,max*ky,log);
    if(!sx||!sy)return null;
    const xTitle=layers?T('Layer n','层号 n'):growth?T('Growth r','相邻层增长率 r'):T('First height h₁','首层完整高度 h₁')+' / '+xu;
    const yTitle=kind==='thickness'?T('Layer height hₙ','单层厚度 hₙ')+' / '+yu:
      kind==='yplus'?T('Estimated Y⁺','预计 Y⁺'):kind==='cumulative'?T('Cumulative Hₙ','累计厚度 Hₙ')+' / '+yu:
      T('Total H','总厚度 H')+' / '+yu;
    const left=64,right=w-18,top=36,bottom=h-46;
    const x=i=>left+sx.t(X(i)*kx)*(right-left);
    const y=i=>bottom-sy.t(Y(i)*ky)*(bottom-top);
    const tag=log?T('Log scale','对数刻度'):T('Linear scale','线性刻度');
    let body=text(6,16,yTitle,'start',ink,12,600)+text(right,16,tag,'end',muted,11,500)+
      yAxis(sy,left,right,top,bottom)+xAxis(sx,left,right,bottom,xTitle,layers);
    const maxPoints=Math.max(130,Math.round((right-left)*1.2));
    const color=kind==='yplus'||kind==='cumulative'?blue:teal;
    // Curves produced by the four design sweeps are monotone. Use both endpoints
    // and a bounded number of intermediate vertices, with full-resolution hover.
    const samples=Math.min(count,maxPoints);
    let path='',markers='';
    for(let k=0;k<samples;k++){
      const i=samples===1?0:Math.round((count-1)*k/(samples-1));
      path+=(k?'L':'M')+xy(x(i),y(i));
      if(count<=Math.floor((right-left)/10))markers+=dot(x(i),y(i),color,2.9);
    }
    if(count>1){
      body+=`<path d="${path} L${xy(right,bottom)} L${xy(left,bottom)} Z" fill="${color}" fill-opacity=".07"/>
        <path d="${path}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round"/>`;
    }
    body+=markers;
    const anchor=growth?plan?.r:plan?.h1;
    const nearest=(xp)=>closest(count,X,xp);
    const initial=layers||!ok(anchor)?count-1:nearest(anchor);
    let note='';
    if(count>samples)note=T('Curve sampled for display. Probe the full series below.','曲线按显示宽度抽样，可查读所有原始记录。');
    if(kind==='growth')note=ok(plan?.h1)&&ok(plan.N)?
      T('Fixed inputs','固定参数')+' · h₁ = '+dist(plan.h1)+' · N = '+fmt(plan.N):
      T('First height and layer count fixed.','固定首层完整高度与层数。');
    if(kind==='yplus')note=T('Flow and wall shear fixed. Values are estimates.','固定来流和壁面剪切条件。图中 Y⁺ 为估算值。');
    return {body,count,initial,note,
      hit:xp=>nearest(sx.v((xp-left)/(right-left))/kx),
      cursor:i=>line(x(i),top,x(i),bottom,focus,1,'4 3')+dot(x(i),y(i),focus,5),
      values:i=>layers?layerInfo(rows[i],T):growth?
        [[T('Growth r','增长率 r'),fmt(X(i),9)],[T('Total H','总厚度 H'),dist(Y(i))]]:
        [[T('First h₁','首层 h₁'),dist(X(i))],[T('Estimated Y⁺','预计 Y⁺'),fmt(Y(i))]]
    };
  }
  const metricValue=(plan,key)=>{
    const v=plan?.[key];
    if(!ok(v)||isTanh(plan)&&key==='r')return null;
    return v;
  };
  function comparison(config,plans,active){
    const {w,h,T,log,key,labels}=config,count=plans.length;
    const values=plans.map(plan=>metricValue(plan,key));
    const valid=values.filter(ok);
    if(!valid.length)return null;
    const max=Math.max(...valid);
    const unit=['h1','H','hn'].includes(key)?lengthUnit(max):key==='coverage'?['%',100]:['',1];
    const [u,k]=unit;
    const sx=scale(log?Math.min(...valid)*k:0,max*k,log);
    if(!sx)return null;
    const left=w<420?72:Math.min(150,Math.round(w*.2)),right=w-20,top=24,bottom=h-46;
    const pitch=(bottom-top)/count;
    const Y=i=>top+(i+.5)*pitch;
    const X=v=>left+sx.t(v*k)*(right-left);
    let body=text(left,15,log?T('Log scale','对数刻度'):T('Linear scale','线性刻度'),'start',muted,11)+
      xAxis(sx,left,right,bottom,labels.metrics[key]+(u?' / '+u:''),key==='N'&&!log);
    for(let i=0;i<count;i++){
      const v=values[i],y=Y(i),p=name(plans[i],i);
      const color=i===active?teal:blue;
      body+=' <g><title>'+esc(p)+'</title>'+text(left-10,y+4,shorten(p,Math.floor((left-20)/7)), 'end',i===active?teal:ink,12,i===active?700:500);
      if(!ok(v)){
        body+=text(left+3,y+4,T('Missing','缺失'),'start',muted,12)+'</g>';
        continue;
      }
      const x=X(v),second=x>right-96;
      body+=line(left,y,right,y,'#ebf1f5',6)+line(left,y,x,y,color,6)+dot(x,y,color,5)+
        text(x+(second?-6:6),y-9,fmt(v*k,6),second?'end':'start',color,12,600)+'</g>';
    }
    return {body,count,initial:active,note:T('Teal marks the active plan. Compare on matched flow conditions.','青绿色表示当前方案。跨方案对比需核实来流条件一致。'),
      hit:(x,y)=>bound(Math.floor((y-top)/pitch),0,count-1),
      cursor:i=>ok(values[i])?dot(X(values[i]),Y(i),focus,5):'',
      values:i=>[[T('Plan','方案'),name(plans[i],i)],[labels.metrics[key],ok(values[i])?fmt(values[i]*k,9)+(u?' '+u:''):T('Missing','缺失')]]
    };
  }

  function frame(data,opts,width){
    const zh=opts.zh!==false,T=(en,cn)=>zh?cn:en,language=labels(T);
    const plans=Array.isArray(data?.plans)?data.plans:[];
    const active=Number.isInteger(data?.active)?bound(data.active,0,Math.max(0,plans.length-1)):0;
    const plan=plans[active];
    const kind=kinds.includes(opts.kind)?opts.kind:'mesh';
    const key=metrics.includes(opts.key)?opts.key:'h1';
    const w=bound(Math.floor(width)||620,265,1080);
    const h=Math.max(w>=660?277:w>=430?254:233,kind==='compare'?70+plans.length*37:0);
    const config={kind,key,w,h,log:!!opts.log,T,labels:language};
    const title=language.titles[kinds.indexOf(kind)];
    let view=null;
    let empty=T('Supply first height, count and growth, or another independent set of three prism inputs.',
      '填写首层高度、层数和增长率，或用其他三个独立的棱柱层参数求解。');
    if(kind==='compare'){
      view=comparison(config,plans,active);
      empty=T('No comparable data for this metric. Check the plan inputs or select another metric.','这项指标还缺少可比较的数据。请补齐方案输入或切换指标。');
    }else if(isTanh(plan)&&kind!=='yplus'){
      empty=T('Hyperbolic tangent mode requires the actual layer distribution. Geometric projections are disabled.',
        '双曲正切模式需要实际层分布，已停用几何级数推算。');
    }else if(kind==='growth'||kind==='yplus'){
      const points=kind==='growth'?data?.growth:data?.height;
      if(Array.isArray(points)&&points.length)view=curve(config,points,plan);
      empty=kind==='growth'?T('Provide a positive first height and layer count for the growth sweep.','请先提供有效的首层高度与层数，再计算增长率曲线。'):
        T('Set the flow, wall shear and centre ratio to estimate Y⁺.','请补充流动条件、壁面剪切依据和中心位置比例，再估算 Y⁺。');
    }else if(geometry(plan?.rows)){
      view=kind==='mesh'?stack(config,plan.rows):curve(config,plan.rows,plan);
    }
    return {...config,view,empty,title,active,caption:kind!=='compare'&&plan?name(plan,active):''};
  }
  function svg(frame,idx){
    const {w,h,title,view}=frame;
    return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(title)}" font-family="${font}" viewBox="0 0 ${w} ${h}" width="100%" style="display:block;height:auto">
      ${rect(0,0,w,h,'#fff')}${view.body}<g class="mpl-cursor">${view.cursor(idx)}</g></svg>`;
  }
  const legend=values=>values.map(([label,v])=>esc(label)+' '+esc(v)).join('  ·  ');
  function print(data,opts={}){
    let key=opts.key;
    if(!key&&Array.isArray(data?.plans))key=metrics.find(m=>data.plans.some(p=>metricValue(p,m)!=null));
    return kinds.map(kind=>{
      const f=frame(data,{...opts,kind,key},595),v=f.view;
      const caption=f.title+(f.caption?' · '+f.caption:'');
      const content=v?svg(f,v.initial)+'<div style="font-size:13px">'+legend(v.values(v.initial))+'</div>'+
        (v.note?'<div style="color:#4b6577;font-size:12px">'+esc(v.note)+'</div>':''):'<p>'+esc(f.empty)+'</p>';
      return '<figure style="break-inside:avoid;margin:16px 0;overflow-wrap:anywhere"><figcaption style="font-weight:600">'+esc(caption)+'</figcaption>'+content+'</figure>';
    }).join('');
  }
  function controls(f){
    const {T,labels,kind,key,log,caption,title}=f;
    const tabs=kinds.map((id,i)=>
      `<button type="button" data-mpl-kind="${id}" aria-pressed="${kind===id}" title="${esc(labels.titles[i])}">${esc(labels.kinds[i])}</button>`).join('');
    const selector=metrics.map(k=>`<option value="${k}"${k===key?' selected':''}>${esc(labels.metrics[k])}</option>`).join('');
    const titleHtml=kind==='compare'?
      `<select data-mpl-key aria-label="${T('Metric','比较指标')}">${selector}</select>`:
      `<div class="mpl-title"><strong>${esc(title)}</strong>${caption?'<span>'+esc(caption)+'</span>':''}</div>`;
    return `<div class="mpl-kinds" role="group" aria-label="${T('Mesh plots','网格设计图表')}">${tabs}</div>
      <div class="mpl-head">${titleHtml}
        <div class="seg" role="group" aria-label="${T('Scale','坐标刻度')}">
          <button type="button" data-mpl-log="0" aria-pressed="${!log}">${T('Linear','线性')}</button>
          <button type="button" data-mpl-log="1" aria-pressed="${log}">${T('Log','对数')}</button>
        </div>
      </div>`;
  }
  const details=v=>v.map(([k,x])=>`<div><span>${esc(k)}</span><b>${esc(x)}</b></div>`).join('');
  function render(container,data,opts={}){
    const old=widgets.get(container);
    old?.resize?.disconnect();
    const state={key:opts.key??old?.key??'h1',log:opts.log??old?.log??false,
      kind:opts.kind??old?.kind??'mesh',zh:opts.zh??true};
    widgets.set(container,state);
    let width=0;
    function paint(keep=false){
      const focused=container.ownerDocument?.activeElement;
      let restore='';
      if(focused&&container.contains?.(focused)){
        if(kinds.includes(focused.dataset?.mplKind))restore='[data-mpl-kind="'+focused.dataset.mplKind+'"]';
        else if(['1','0'].includes(focused.dataset?.mplLog))restore='[data-mpl-log="'+focused.dataset.mplLog+'"]';
        else if(focused.hasAttribute?.('data-mpl-key'))restore='[data-mpl-key]';
        else if(focused.classList?.contains('mpl-range'))restore='.mpl-range';
      }
      width=container.clientWidth;
      const f=frame(data,state,width),v=f.view;
      const idx=keep&&Number.isInteger(state.index)&&v?bound(state.index,0,v.count-1):v?.initial;
      state.index=idx;
      const label=f.T('Probe values with arrow keys or drag','拖动滑块或按方向键查读数值');
      const plot=v?`<div class="mpl-stage">${svg(f,idx)}</div>
        <div class="mpl-numbers">${details(v.values(idx))}</div>
        <input type="range" min="1" max="${v.count}" value="${idx+1}" step="1" aria-label="${label}" title="${label}" aria-valuetext="${legend(v.values(idx))}" class="mpl-range"${v.count===1?' hidden':''}>
        ${v.note?'<div class="mpl-note">'+esc(v.note)+'</div>':''}`:
        '<div class="mpl-empty" role="status">'+esc(f.empty)+'</div>';
      container.innerHTML='<div class="mpl">'+controls(f)+plot+'</div>';
      const host=container.querySelector('.mpl');
      host.onclick=e=>{
        const b=e.target.closest?.('button');
        if(!b||!host.contains(b))return;
        if(kinds.includes(b.dataset.mplKind)){
          state.kind=b.dataset.mplKind;paint();opts.onKind?.(state.kind);
        }else if(b.hasAttribute('data-mpl-log')){
          state.log=b.dataset.mplLog==='1';paint(true);opts.onLog?.(state.log);
        }
      };
      const select=host.querySelector('[data-mpl-key]');
      if(select)select.onchange=()=>{state.key=select.value;paint()};
      if(restore)host.querySelector(restore)?.focus({preventScroll:true});
      if(!v)return;
      const input=host.querySelector('.mpl-range'),stage=host.querySelector('.mpl-stage');
      const cursor=stage.querySelector('.mpl-cursor'),readout=host.querySelector('.mpl-numbers');
      function probe(i){
        if(!Number.isInteger(i)||i<0||i>=v.count||i===state.index)return;
        state.index=i;
        const fields=v.values(i);
        cursor.innerHTML=v.cursor(i);readout.innerHTML=details(fields);
        input.value=String(i+1);input.setAttribute('aria-valuetext',fields.map(a=>a.join(' ')).join(' · '));
      }
      input.oninput=()=>probe(input.valueAsNumber-1);
      const point=e=>{
        const r=stage.getBoundingClientRect();
        if(r.width&&r.height)probe(v.hit((e.clientX-r.left)*f.w/r.width,(e.clientY-r.top)*f.h/r.height));
      };
      stage.onpointerdown=point;
      stage.onpointermove=e=>{if(e.pointerType!=='touch')point(e)};
    }
    paint();
    if(typeof ResizeObserver==='function'){
      state.resize=new ResizeObserver(()=>{
        if(!container.isConnected||widgets.get(container)!==state){state.resize.disconnect();return}
        if(container.clientWidth&&width!==container.clientWidth)paint(true);
      });
      state.resize.observe(container);
    }
  }
  const api=Object.freeze({render,print});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.CFDMeshPlots=api;
})(globalThis);
