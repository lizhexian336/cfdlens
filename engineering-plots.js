/* Local, read-only plot cursors. Layout never changes the engineering arrays. */
'use strict';
window.CFDEvidencePlots=(()=>{
 const svgNS='http://www.w3.org/2000/svg';
 const keep=x=>Number(x.toFixed(3));
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 function crosshair(svg,points,readout,{x,y,start,bottom,message}){
   if(!points.length)return;
   const g=document.createElementNS(svgNS,'g');
   g.setAttribute('pointer-events','none');
   const slider=document.createElement('input');
   slider.type='range';slider.min=0;slider.max=points.length-1;slider.value=0;
   readout.before(slider);
   const line=document.createElementNS(svgNS,'line');
   for(const [k,v]of Object.entries({y1:start,y2:bottom,stroke:'#204e62','stroke-dasharray':'4 3','stroke-width':1.2})){
     line.setAttribute(k,v);
   }
   g.append(line);svg.append(g);
   const mark=document.createElementNS(svgNS,'circle');
   if(y){
     mark.setAttribute('r',4.5);mark.setAttribute('fill','#102f4b');mark.setAttribute('stroke','#fff');mark.setAttribute('stroke-width',2);
     g.append(mark);
   }
   const choose=i=>{
     const p=points[i],where=x(p);
     slider.value=i;line.setAttribute('x1',where);line.setAttribute('x2',where);
     if(y){mark.setAttribute('cx',where);mark.setAttribute('cy',y(p))}
     readout.textContent=message(p);slider.setAttribute('aria-valuetext',readout.textContent);
   };
   slider.setAttribute('aria-label',readout.getAttribute('aria-label'));
   slider.oninput=()=>choose(Number(slider.value));
   const pick=ev=>{
     const m=svg.getScreenCTM();if(!m)return;
     const px=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(m.inverse()).x;
     let i=0,j=points.length-1;
     while(i<j){const h=(i+j)>>1;if(x(points[h])<px)i=h+1;else j=h}
     if(i&&Math.abs(px-x(points[i-1]))<Math.abs(px-x(points[i])))--i;
     choose(i);
   };
   svg.addEventListener('pointermove',pick);svg.addEventListener('pointerdown',pick);
   choose(points.length-1);
 }
 function drag(container,rows,{L,fmt}){
   const svg=container.querySelector('svg');if(!svg||!rows.length)return;
   const t0=rows[0].t,range=rows.at(-1).t-t0||1;
   const controls=document.createElement('div');controls.className='ev-cursor';
   const label=document.createElement('output');label.id='evDragCursor';
   label.setAttribute('aria-label',L('逐点读取阻力','Inspect force samples'));
   controls.append(label);svg.after(controls);
   crosshair(svg,rows,label,{x:p=>129+674*(p.t-t0)/range,start:16,bottom:229,
      message:p=>['t / i = '+fmt(p.t),'CD '+fmt(p.cd),'CDp '+fmt(p.cdp),'CDf '+fmt(p.cdf),'Δ '+fmt(p.residual)].join('   ·   ')});
 }
 function sections(host,input,analysis,{L,fmt,esc}){
    const series=[];
    analysis.signals.rows.forEach((r,i)=>{
       if(!r.valid)return;
       const q=input.signals[i],pts=q.cp.map((cp,k)=>({
          cp,x:q.x_m?(q.x_m[k]-q.le_m)/(q.te_m-q.le_m):q.x[k],
          id:q.faceIds?.[k],ma:r.outerMach?q.mach[k]:null,index:k
       })).sort((a,b)=>a.x-b.x);
       series.push({meta:r,q,pts});
    });
    if(!series.length)return;
    const label=t=>t.meta.station+' · '+(t.meta.side==='upper'?L('上翼面','Upper'):L('下翼面','Lower'))+
       (Number.isFinite(t.q.y)?' · Y = '+fmt(t.q.y)+' m':'');
    const first=series.findIndex(t=>t.meta.candidates.length||t.meta.weak.length);
    host.innerHTML=`<div class="ev-bar">
      <label>${L('截面与侧别','Station and side')}<select id="evBranch">${series.map((v,i)=>`<option value="${i}"${i===first?' selected':''}>${esc(label(v))}</option>`).join('')}</select></label>
      <label><input type="checkbox" id="evInvert" checked>${L('反转 Cp 轴','Invert Cp')}</label></div>
      <div class="ev-graph" id="evShockPlot"></div>
      <div class="ev-legend"><span>● ${L('原始采样','Source samples')}</span><span>▌ ${L('压升区间','Pressure-only bracket')}</span><span>▌ ${L('有场量支持的候选','Supported candidate')}</span>
      <span>${L('大于判据间距处断开曲线','Lines break at large sample gaps')}</span></div>
      <div id="evTracks"></div>`;
    const select=host.querySelector('#evBranch'),invert=host.querySelector('#evInvert');
    const update=()=>{
      const {pts,meta}=series[Number(select.value)];
      const a=Math.min(...pts.map(p=>p.cp)),b=Math.max(...pts.map(p=>p.cp)),span=b-a||Math.max(.1,Math.abs(a)*.1);
      const lo=a-.1*span,hi=b+.1*span;
      const X=x=>74+752*x,Y=cp=>24+206*(invert.checked?(cp-lo)/(hi-lo):(hi-cp)/(hi-lo));
      const ticks=Array.from({length:6},(_,i)=>i/5);
      const grid=ticks.map(k=>{
        const u=keep(X(k)),v=keep(24+206*k),cp=invert.checked?lo+k*(hi-lo):hi-k*(hi-lo);
        return `<path d="M${u} 24V230 M74 ${v}H826" stroke="#dce6e9" fill="none"/>
         <text x="${u}" y="249" text-anchor="middle">${k.toFixed(1)}</text><text x="66" y="${v+4}" text-anchor="end">${Number(cp.toPrecision(3))}</text>`;
      }).join('');
      const zones=[...meta.weak,...meta.candidates].map(z=>{
         const color=z.support==='pressure-only'?'#c45d06':'#6d46a8';
         return `<rect x="${keep(X(z.bracket[0]))}" y="24" width="${keep(752*(z.bracket[1]-z.bracket[0]))}" height="206" fill="${color}" opacity=".16"/>
            <line x1="${keep(X(z.x))}" x2="${keep(X(z.x))}" y1="24" y2="230" stroke="${color}" stroke-dasharray="5 3" stroke-width="2"><title>x/c ${fmt(z.x)} · ΔCp ${fmt(z.rise)}</title></line>`;
      }).join('');
      const line=pts.map((p,i)=>(!i||p.x-pts[i-1].x>meta.policy.maxGap?'M':'L')+keep(X(p.x))+' '+keep(Y(p.cp))).join(' ');
      const dots=pts.length<=900?pts.map(p=>`<circle cx="${keep(X(p.x))}" cy="${keep(Y(p.cp))}" r="2.4" fill="#007569"/>`).join(''):'';
      const container=host.querySelector('#evShockPlot');
      container.innerHTML=`<svg role="img" aria-label="Cp · x/c" viewBox="0 0 870 268">
         <g fill="#486474" font-size="12"><text x="25" y="15">Cp</text><text x="837" y="249">x/c</text>${grid}</g>${zones}
         <path d="${line}" stroke="#007569" fill="none" stroke-width="1.7"/>${dots}</svg>
         <div class="ev-cursor"><output id="evCpValue" aria-label="${L('逐点读取 Cp','Inspect a Cp sample')}"></output></div>`;
      crosshair(container.querySelector('svg'),pts,container.querySelector('output'),{
        x:p=>X(p.x),y:p=>Y(p.cp),start:24,bottom:230,
        message:p=>['x/c '+fmt(p.x),'Cp '+fmt(p.cp),Number.isFinite(p.ma)?'Ma '+fmt(p.ma):null,
         p.id!=null?L('面编号 ','Face ')+p.id:null].filter(Boolean).join('   ·   ')});
      tracks(host.querySelector('#evTracks'),analysis.tracking,meta,{L,fmt});
    };
    select.onchange=update;invert.onchange=update;update();
 }
 function tracks(host,t,meta,{L,fmt}){
    host.replaceChildren();
    if(!t.eligible)return;
    const rows=t.pairs.filter(r=>r.station===meta.station&&r.side===meta.side);
    if(!rows.length||!t.frames?.length)return;
    const start=t.frames[0].t,end=t.frames.at(-1).t;
    if(!(end>start))return;
    const a=Math.min(...rows.flatMap(q=>[q.x0,q.x1])),b=Math.max(...rows.flatMap(q=>[q.x0,q.x1]));
    const pad=Math.max(.005,(b-a)*.1),left=clamp(a-pad,0,1),right=clamp(b+pad,0,1);
    const X=x=>keep(84+698*(x-start)/(end-start)),Y=x=>keep(122-100*(x-left)/(right-left));
    const drawn=rows.map(q=>`<path d="M${X(q.from)} ${Y(q.x0)} L${X(q.to)} ${Y(q.x1)}" stroke="#6d46a8" stroke-width="2" fill="none"/>
     <circle cx="${X(q.from)}" cy="${Y(q.x0)}" r="3.5"/><circle cx="${X(q.to)}" cy="${Y(q.x1)}" r="3.5"/>`).join('');
    host.innerHTML=`<h3>${L('可唯一配对的候选位置','Uniquely matched candidate positions')} · ${t.physical?L('物理时间 s','Time / s'):L('保存迭代步','Saved iteration')}</h3>
       <svg viewBox="0 0 870 154" role="img" aria-label="x/c"><g fill="#526978" font-size="12">
       <path d="M84 22H782 M84 122H782" stroke="#dae3e6"/><text x="8" y="11">x/c</text>
       <text x="75" text-anchor="end" y="27">${Number(right.toPrecision(4))}</text><text x="75" text-anchor="end" y="126">${Number(left.toPrecision(4))}</text>
       <text x="84" y="144">${fmt(start)}</text><text x="782" text-anchor="end" y="144">${fmt(end)}</text></g><g fill="#6d46a8">${drawn}</g></svg>`;
 }
 return {drag,sections};
})();
