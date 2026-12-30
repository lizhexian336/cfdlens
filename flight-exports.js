/* Native-size exports. Draw again at the requested resolution and restore
 * the measured view in a finally block. Display scaling never changes data. */
'use strict';
window.CFDSceneExport=function({engine,doc,scene,title,unit,T,fmt,save,startView,ck,val,warn}){
 const esc=CFDEngineeringReport.escape;
 const rgb=c=>'rgb('+c.join(',')+')';
 function capture(width=1920,transparent=false){
   const stage=scene(),scale=stage.scale;
   if(![1920,2560,3840].includes(width)||!scale||!engine.layers.length)throw Error('请先载入实际场。');
   const height=width*9/16,k=width/1920;
   const data=doc.post?.references||{},canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
   canvas.width=width;canvas.height=height;
   if(!transparent){ctx.fillStyle='white';ctx.fillRect(0,0,width,height)}
   const keep={w:engine.w,h:engine.h,dpr:engine.dpr,scale:engine.scale,pan:engine.pan.slice()};
   const graphHeight=Math.round(818*k),fit=Math.min(width/keep.w,graphHeight/keep.h);
   try{
      if(engine.gl&&Math.max(width,graphHeight)>engine.gl.getParameter(engine.gl.MAX_RENDERBUFFER_SIZE))throw Error('GPU 尺寸超限，请降低分辨率。');
      engine.w=engine.canvas.width=engine.overlay.width=width;
      engine.h=engine.canvas.height=engine.overlay.height=graphHeight;
      engine.dpr=1.8*k;engine.pan=keep.pan.map(x=>x*fit);engine.scale=keep.scale*fit;engine.paint();
      ctx.drawImage(engine.canvas,0,100*k);ctx.drawImage(engine.overlay,0,100*k);
   }finally{
      for(const [key,v]of Object.entries(keep))engine[key]=v;
      engine.canvas.width=engine.overlay.width=keep.w;engine.canvas.height=engine.overlay.height=keep.h;
      engine.paint();
   }
   ctx.scale(k,k);
   const text=(x,y,t,size=21,max=1824,bold=false,color='#18384b')=>{
      ctx.fillStyle=color;ctx.font=(bold?'600 ':'')+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';ctx.fillText(t,x,y,max);
   };
   const describe=stage.series.filter(t=>t.opacity!==0).map(t=>{
       const g=t.g,key=t.field||stage.field;
       return (g.wall?T('Wall','壁面'):g.label)+(g.f[key]&&!t.tint?' '+title(key)+' ['+unit(key)+']':' · geometry');
   });
   const top=[doc.name||doc.family,'Ma '+fmt(doc.mach??data.Ma),'Re '+fmt(data.Re,8),'αXZ '+fmt(data.flow_angle_xz,6)+'°',T('Step ','步 ')+(doc.step??'—')].join('    ');
   const caption=describe.join('  /  '),type=stage.style.smooth?T('Interpolated vertex display','顶点插值显示'):T('Original cells / faces','原单元与原面填色');
   const extra=document.getElementById('flLabels')?.textContent||'';
   const camera=engine.axes;
   const xyz=v=>v.map(z=>fmt(z,5)).join(', ');
   const line=(y)=>{ctx.fillStyle='#a8c0cb';ctx.fillRect(45,y,1830,1)};
   if(transparent){ctx.fillStyle='rgba(255,255,255,.92)';ctx.fillRect(0,0,1920,100);ctx.fillRect(0,920,1920,160)}
   text(48,43,top,27,1640,true);text(1706,43,'CFDLens',27,174,true,'#006e65');text(48,80,caption||T('Geometry and flow structures','几何和流动结构'),21);line(98);line(919);
   const legends=[{key:stage.field,range:scale}];
   const wall=stage.series.find(t=>t.g.wall&&t.scale&&t.field);
   if(wall)legends.push({key:wall.field,range:wall.scale});
   legends.forEach(({key,range},i)=>{
      const x=48+916*i,start=x+275,w=440;
      text(x,954,title(key)+' ['+unit(key)+']',20,255,true);
      const colors=CFDView.palettes[stage.style.palette];
      for(let j=0;j<220;j++){ctx.fillStyle=rgb(CFDView.ramp(colors,j/219,stage.style.levels));ctx.fillRect(start+j*2,936,2.05,17)}
      text(start,977,fmt(range.lo,7),17,160);
      ctx.textAlign='right';text(start+w,977,fmt(range.hi,7),17,160);ctx.textAlign='left';
   });
   text(48,1004,[type,extra].filter(Boolean).join('  ·  '),18);
   text(48,1031,'XYZ / m    '+T('View normal','观察方向')+' ['+xyz(camera[2])+']    '+T('Up','向上')+' ['+xyz(camera[1])+']   '+(engine.perspective&&!engine.flat?'Perspective':'Orthographic')+
      (stage.style.clip?'   Clip n,d ['+xyz(stage.style.clip)+']':''),18);
   text(48,1061,[doc.originalKind||doc.family,'SHA-256 '+(doc.identity||doc.fileDigest||T('not available','缺失')),T('Case record','记录')+' '+(doc.run||'—')].join('  ·  '),17,1824,false,'#405f70');
   return {canvas,source:doc.identity||doc.fileDigest||null,run:doc.run||null,step:doc.step??null,field:stage.field,unit:unit(stage.field),caption,
     width,height,lo:scale.lo,hi:scale.hi,top,type,extra,camera:engine.camera(),scene:startView()};
 }
 function exportImage(kind){
    const a=capture(+val('Size'),ck('Transparent')),image=a.canvas;
    if(kind==='png')image.toBlob(blob=>{if(blob)save(blob,'CFDLens-'+a.field+'-'+a.width+'.png','image/png')});
    if(kind==='svg'){
       const body=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${a.width}" height="${a.height}" viewBox="0 0 ${a.width} ${a.height}">
       <title>${esc(a.caption)}</title><desc>CFDLens · GPU raster view inside SVG · ${esc(a.top)}</desc>
       <metadata>${esc(JSON.stringify({...a,canvas:undefined}))}</metadata>
       <image width="${a.width}" height="${a.height}" xlink:href="${image.toDataURL('image/png')}"/></svg>`;
       save(body,'CFDLens-'+a.field+'-'+a.width+'.svg','image/svg+xml');
    }
    if(kind==='figure'){
       const item={...a,caption:[a.caption,a.extra].filter(Boolean).join(' · '),png:image.toDataURL('image/png')};delete item.canvas;
       doc.figures??=[];
       if(doc.figures.length>=10||doc.figures.reduce((s,x)=>s+x.png.length,0)+item.png.length>26*1024**2)throw Error('本报告最多 10 张图片，总计 26 MiB，请减少图片或分辨率。');
       doc.figures.push(item);
       warn(T('Added to Report','已加入工程报告')+' · '+doc.figures.length,true);
    }
 }
 return {capture,exportImage};
};
