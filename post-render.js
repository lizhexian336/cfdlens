/* GPU view over validated native layers. Works without a network, toolkit installation or renderer-specific results. */
'use strict';
(function(root){
 const M=root.PostMath;
 const {sub,plus,mul,dot,cross,unit,mix,mag}=M;
 const palettes={
    thermal:[[33,42,108],[31,86,176],[20,156,207],[30,190,161],[148,210,83],[246,224,69],[249,142,44],[208,60,37],[132,22,58]],
    diverge:[[34,60,142],[61,133,203],[152,202,233],[241,246,241],[247,192,129],[218,80,56],[141,26,44]],
    teal:[[14,28,58],[22,63,104],[18,122,139],[31,173,151],[120,211,129],[229,240,125],[255,246,192]]
 };
 const ramp=(pal,v,steps)=>{
   const f=Math.min(1,Math.max(0,v)),z=(steps>1?Math.round(f*(steps-1))/(steps-1):f)*(pal.length-1);
   const i=Math.min(pal.length-2,Math.floor(z)),a=pal[i],b=pal[i+1];
   return a.map((x,k)=>Math.round(x+(b[k]-x)*(z-i)));
 };
 const basis=(e,up=[0,0,1])=>{const z=unit(e),x=unit(cross(up,z));return [x,cross(z,x),z]};
 const views={front:basis([-1,0,0]),back:basis([1,0,0]),top:basis([0,0,1],[0,1,0]),bottom:basis([0,0,-1],[0,1,0]),
   side:basis([0,-1,0]),right:basis([0,1,0]),iso:basis([-.44,-1,.95])};
 const vs=`#version 300 es
 precision highp float;
 layout(location=0) in vec3 coord;
 layout(location=1) in float sampleVal;
 layout(location=2) in vec3 faceNormal;
 uniform vec3 rightAxis,upAxis,toward,center;
 uniform vec2 scale,offset;
 uniform float zscale,bias,eye;
 uniform vec4 clipPlane;
 uniform vec3 planeU,planeV,planeO;
 out vec2 uv;
 out float val,lit,side;
 void main(){
   vec3 p=coord-center;
   float z=dot(p,toward);
   float w=1.-eye*z;
   gl_Position=vec4(vec2(dot(p,rightAxis),dot(p,upAxis))*scale+offset*w,(eye>0.?w-.42:-z*zscale)-bias*w,w);
   val=sampleVal;
   lit=0.8+0.2*abs(dot(faceNormal,toward));
   side=dot(coord,clipPlane.xyz)-clipPlane.w;
   uv=vec2(dot(coord-planeO,planeU),dot(coord-planeO,planeV));
 }`;
 const fs=`#version 300 es
 precision highp float;
 in float val,lit,side;
 in vec2 uv;
 uniform vec4 windowBounds;
 uniform sampler2D lut;
 uniform vec2 rangeVal;
 uniform int levels;
 uniform float opacity;
 uniform vec3 fixedColor;
 uniform bool fixedMode,useLight;
 out vec4 color;
 void main(){
   if(side>0.||any(lessThan(uv,windowBounds.xy))||any(greaterThan(uv,windowBounds.zw)))discard;
   float u=clamp((val-rangeVal.x)/(rangeVal.y-rangeVal.x),0.,1.);
   if(levels>1)u=floor(u*float(levels-1)+.5)/float(levels-1);
   vec3 rgb=fixedMode?fixedColor:texture(lut,vec2(u,.5)).rgb;
   color=vec4(rgb*(useLight?lit:1.),opacity);
 }`;
 function program(gl){
    function compile(k,source){
      const sh=gl.createShader(k);gl.shaderSource(sh,source);gl.compileShader(sh);
      if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
      return sh;
    }
    const program=gl.createProgram();
    for(const item of [compile(gl.VERTEX_SHADER,vs),compile(gl.FRAGMENT_SHADER,fs)]){gl.attachShader(program,item);gl.deleteShader(item)}
    gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);return program;
 }
 function selected(t,i){return !t.enabled||t.enabled(i)}
 function projectPoint(r,p){
    const v=sub(p,r.center),a=r.axes;
    const z=dot(v,a[2]),w=1-z*eye(r),k=w>.21?r.scale/w:NaN;
    return [r.w*.5+r.pan[0]+dot(v,a[0])*k,r.h*.5+r.pan[1]-dot(v,a[1])*k,z];
 }
 function eye(r){return r.perspective&&!r.flat?1/(r.radius*1.8):0}
 function projected(r,g){
    const pts=M.prepare(g).xyz,x=new Float64Array(pts.length),y=new Float64Array(pts.length),z=new Float64Array(pts.length);
    for(let i=0;i<pts.length;i++){const p=projectPoint(r,pts[i]);x[i]=p[0];y[i]=p[1];z[i]=p[2]}
    return {x,y,z};
 }
 function clipOK(t,c,p){return !t.g.wall||!c||dot(c,p)<=c[3]+1e-10}
 function inBox(g,point,settings){
   if(!settings.crop||g.wall||!g.focus)return true;
   const p=sub(point,g.origin),u=dot(p,g.u),v=dot(p,g.w),b=g.focus;
   return u>=b[0]&&v>=b[1]&&u<=b[2]&&v<=b[3];
 }
 function fitPoints(t,useFocus){
    const g=t.g,mesh=M.prepare(g);
    if(!g.wall&&g.focus&&useFocus){
       const [x,y,a,b]=g.focus;
       return [[x,y],[a,y],[a,b],[x,b]].map(p=>M.world(g,p));
    }
    if(!t.enabled)return mesh.xyz;
    const pts=[],seen=new Set();
    for(let i=0;i<g.p.length;i++)if(selected(t,i))for(const k of g.p[i])if(!seen.has(k)){seen.add(k);pts.push(mesh.xyz[k])}
    return pts;
 }
 function visibleTriangles(layer,view,cb){
    const g=layer.g,a=M.prepare(g),{x,y,z}=projected(view,g);
    const data=g.f[layer.field??view.settings.field];
    for(let t=0;t<a.owners.length;t++){
      const i=a.owners[t];if(!selected(layer,i)||data&&!Number.isFinite(data[i]))continue;
      const j=t*3,u=a.indices[j],v=a.indices[j+1],w=a.indices[j+2];
      const x1=x[v]-x[u],x2=x[w]-x[u],y1=y[v]-y[u],y2=y[w]-y[u],det=x1*y2-x2*y1;
      if(!Number.isFinite(det)||Math.abs(det)<1e-13)continue;
      cb(i,u,v,w,x,y,z,x1,x2,y1,y2,det);
    }
 }
 function raster(view){
    // Headless / disabled-WebGL fallback. Keep full original statistics.
    const c=view.ctx,settings=view.settings,pal=palettes[settings.palette],w=view.w,h=view.h;
    const buf=c.createImageData(w,h),depth=new Float64Array(w*h).fill(-Infinity);
    const lut=Array.from({length:512},(_,i)=>ramp(pal,i/511,settings.levels));
    const paint=(id,rgb,alpha)=>{
      const k=id*4,orig=buf.data[k+3]/255,newA=alpha+(1-alpha)*orig;
      for(let a=0;a<3;a++)buf.data[k+a]=(rgb[a]*alpha+buf.data[k+a]*orig*(1-alpha))/(newA||1);
      buf.data[k+3]=newA*255;
    };
    const lines=(u,v,z0,z1,color,a)=>{
      const count=Math.max(1,Math.ceil(Math.max(Math.abs(v[0]-u[0]),Math.abs(v[1]-u[1]))));
      const limit=Math.min(count,Math.max(w,h)*3);
      for(let i=0;i<=limit;i++){
        const t=i/limit,x=Math.round(u[0]+t*(v[0]-u[0])),y=Math.round(u[1]+t*(v[1]-u[1]));
        if(x<0||x>=w||y<0||y>=h)continue;
        if(z0+(z1-z0)*t>=depth[y*w+x]-view.radius*.0008)paint(y*w+x,color,a);
      }
    };
    for(const t of view.layers){
      const g=t.g,a=M.prepare(g),key=t.field??settings.field,data=g.f[key],smooth=data&&settings.smooth?M.vertexField(g,key):null;
      const has=data!=null;
      const alpha=t.opacity??(g.wall?settings.opacity:settings.sliceOpacity);
      if(alpha<=0)continue;
      if(settings.style!=='wire'||!g.wall)visibleTriangles(t,view,(i,u,v,l,x,y,z,x1,x2,y1,y2,det)=>{
        const xmin=Math.max(0,Math.floor(Math.min(x[u],x[v],x[l]))),xmax=Math.min(w-1,Math.ceil(Math.max(x[u],x[v],x[l])));
        const ymin=Math.max(0,Math.floor(Math.min(y[u],y[v],y[l]))),ymax=Math.min(h-1,Math.ceil(Math.max(y[u],y[v],y[l])));
        const fu=has&&(smooth?smooth(i,u):data[i]),fv=has&&(smooth?smooth(i,v):data[i]),fl=has&&(smooth?smooth(i,l):data[i]);
        const clip=g.wall&&settings.clip,cu=clip&&dot(a.xyz[u],clip),cv=clip&&dot(a.xyz[v],clip),cl=clip&&dot(a.xyz[l],clip);
        for(let Y=ymin;Y<=ymax;Y++){
          const dy=Y+.5-y[u];
          for(let X=xmin;X<=xmax;X++){
            const dx=X+.5-x[u];let b=(dx*y2-dy*x2)/det,d=(dy*x1-dx*y1)/det,e=1-b-d;
            if(eye(view)){
              b/=1-eye(view)*z[v];d/=1-eye(view)*z[l];e/=1-eye(view)*z[u];const sum=b+d+e;
              if(sum<=0)continue;b/=sum;d/=sum;e/=sum;
            }
            if(b<-1e-7||d<-1e-7||e<-1e-7||clip&&cu*e+cv*b+cl*d>clip[3])continue;
            if(settings.crop&&!g.wall&&g.focus){
              const q=e*g.v[u][0]+b*g.v[v][0]+d*g.v[l][0],r=e*g.v[u][1]+b*g.v[v][1]+d*g.v[l][1];
              if(q<g.focus[0]||q>g.focus[2]||r<g.focus[1]||r>g.focus[3])continue;
            }
            const j=Y*w+X,s=z[u]*e+z[v]*b+z[l]*d;
            if(s<depth[j])continue;
            const range=t.scale||settings,f=(fu*e+fv*b+fl*d-range.lo)/(range.hi-range.lo);
            const color=t.tint|| (has?lut[Math.min(511,Math.max(0,Math.round(f*511)))]:[170,189,200]);
            paint(j,color,alpha);depth[j]=s;
          }
        }
      });
      if(settings.style!=='solid'||settings.drawMesh){
        const {x,y,z}=projected(view,g);
        for(let i=0;i<a.edgeOwner.length;i++){
          const k=a.edgeOwner[i],u=a.edges[i*2],v=a.edges[i*2+1];
          if(!selected(t,k))continue;
          let A=a.xyz[u],B=a.xyz[v],limit=g.wall&&settings.clip;
          if(!inBox(g,mul(plus(A,B),.5),settings))continue;
          if(limit){
            const a0=dot(A,limit)-limit[3],b0=dot(B,limit)-limit[3];
            if(a0>0&&b0>0)continue;
            if(a0>0)A=mix(A,B,a0/(a0-b0));else if(b0>0)B=mix(A,B,a0/(a0-b0));
          }
          const p=limit?projectPoint(view,A):[x[u],y[u],z[u]],q=limit?projectPoint(view,B):[x[v],y[v],z[v]];
          lines(p,q,p[2],q[2],[30,59,76],settings.style==='wire'?.85:.48);
        }
      }
    }
    for(const seg of view.lines){
      if(seg.g&&!inBox(seg.g,mul(plus(seg.p[0],seg.p[1]),.5),settings))continue;
      const r=projectPoint(view,seg.p[0]),s=projectPoint(view,seg.p[1]);
      lines(r,s,r[2],s[2],seg.color,1);
    }
    for(const overlay of settings.overlay||[]){
       const v=overlay.buffer,step=overlay.lines?14:21,range=overlay.scale||settings;
       const stride=step*Math.max(1,Math.ceil(v.length/step/9000));
       for(let j=0;j+step<=v.length;j+=stride){
          const count=overlay.lines?2:3;
          for(let k=0;k<(count===2?1:3);k++){
            const i0=j+7*k,i1=j+7*((k+1)%count);
            const a=[v[i0],v[i0+1],v[i0+2]],b=[v[i1],v[i1+1],v[i1+2]];
            if(settings.clip&&(dot(a,settings.clip)>settings.clip[3]||dot(b,settings.clip)>settings.clip[3]))continue;
            const A=projectPoint(view,a),B=projectPoint(view,b);if(!A.every(Number.isFinite)||!B.every(Number.isFinite))continue;
            const t=overlay.color?overlay.color.map(n=>n*255):ramp(pal,(v[i0+3]-range.lo)/(range.hi-range.lo),settings.levels);
            lines(A,B,A[2],B[2],t,overlay.alpha);
          }
       }
    }
    c.putImageData(buf,0,0);
 }
 class View{
   constructor(canvas,overlay,probe){
     this.canvas=canvas;this.overlay=overlay;this.probe=probe;this.axes=views.iso;this.center=[0,0,0];this.radius=1;
     this.layers=[];this.lines=[];this.batches=[];this.pan=[0,0];this.scale=1;this.w=0;this.h=0;this.mark=null;
     try{this.gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true,premultipliedAlpha:false,powerPreference:'high-performance'})}catch{}
     if(this.gl)this.setup();else this.ctx=canvas.getContext('2d');
     canvas.dataset.renderer=this.gl?'WebGL2':'CPU';
     canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();this.lost=true});
     canvas.addEventListener('webglcontextrestored',()=>{this.lost=false;this.setup();this.display(this.layers,this.settings,this.lines)});
     this.events();
   }
   setup(){
     const g=this.gl,p=this.program=program(g);
     this.loc=Object.fromEntries(['rightAxis','upAxis','toward','center','scale','offset','zscale','bias',
       'clipPlane','rangeVal','levels','opacity','fixedColor','fixedMode','useLight','lut','planeU','planeV','planeO','windowBounds','eye'].map(k=>[k,g.getUniformLocation(p,k)]));
     g.clearColor(0,0,0,0);g.enable(g.DEPTH_TEST);g.depthFunc(g.LEQUAL);g.disable(g.CULL_FACE);
     this.tex=g.createTexture();g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,this.tex);
     g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);
     g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);
     g.uniform1i(this.loc.lut,0);
   }
   events(){
     const c=this.canvas;
     let active=null;
     c.onpointerdown=e=>{
       if(!this.layers.length||e.button>2)return;
       e.preventDefault();c.setPointerCapture(e.pointerId);
       active={sx:e.clientX,sy:e.clientY,x:e.clientX,y:e.clientY,pan:this.flat||e.shiftKey||e.button!==0,id:e.pointerId};
     };
     c.onpointermove=e=>{
       if(!active||active.id!==e.pointerId)return;
       const dx=e.clientX-active.x,dy=e.clientY-active.y;
       active.x=e.clientX;active.y=e.clientY;
       if(active.pan){this.pan[0]+=dx*this.dpr;this.pan[1]+=dy*this.dpr}
       else{
         const [x,y,z]=this.axes,t=dx*.008,p=dy*.008;
         const right=unit(plus(mul(x,Math.cos(t)),mul(z,Math.sin(t))));
         const depth=unit(cross(right,y));
         const up=unit(sub(mul(y,Math.cos(p)),mul(depth,Math.sin(p))));
         this.axes=[right,up,unit(cross(right,up))];
       }
       this.request();
     };
     c.onpointerup=e=>{
       if(!active||active.id!==e.pointerId)return;
       const hit=Math.hypot(e.clientX-active.sx,e.clientY-active.sy)<4;active=null;
       if(hit){const r=c.getBoundingClientRect();this.pick((e.clientX-r.left)*this.dpr,(e.clientY-r.top)*this.dpr)}
     };
     c.onpointercancel=c.onlostpointercapture=()=>{active=null};
     c.oncontextmenu=e=>e.preventDefault();
     c.addEventListener('wheel',e=>{
       e.preventDefault();const r=c.getBoundingClientRect();
       this.zoom(Math.exp(Math.max(-1,Math.min(1,-e.deltaY*.0014))),(e.clientX-r.left)*this.dpr,(e.clientY-r.top)*this.dpr);
     },{passive:false});
     c.ondblclick=()=>this.fit();
   }
   zoom(f,x=this.w/2,y=this.h/2){
     const z=Math.max(1/500,Math.min(500,this.scale*f/this.fitScale));
     const next=this.fitScale*z;f=next/this.scale;
     this.pan=[x-this.w/2-(x-this.w/2-this.pan[0])*f,y-this.h/2-(y-this.h/2-this.pan[1])*f];this.scale=next;this.request();
   }
   resize(){
     const c=this.canvas,r=c.getBoundingClientRect();if(!r.width||!r.height)return;
     this.dpr=Math.min(devicePixelRatio||1,2,2400/r.width,1800/r.height);
     const w=Math.max(1,Math.round(r.width*this.dpr)),h=Math.max(1,Math.round(r.height*this.dpr));
     if(w!==this.w||h!==this.h){
        this.w=c.width=this.overlay.width=w;this.h=c.height=this.overlay.height=h;
        if(this.layers.length)this.fit();
     }
   }
   orient(key){
     if(key==='plane'){
       const g=this.layers.find(t=>!t.g.wall)?.g;
       if(g)this.axes=[g.u,g.w,cross(g.u,g.w)];
     }else this.axes=views[key]||views.iso;
     this.fit();
   }
   fit(all=false){
     if(!this.layers.length)return;
     const [x,y,z]=this.axes;
     let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity,z0=Infinity,z1=-Infinity;
     const frame=this.layers.some(t=>t.g.wall)?this.layers.filter(t=>t.g.wall):this.layers;
     const targets=all?this.layers:frame;
     for(const t of targets){
       const pts=fitPoints(t,!all);
       for(const v of pts){
         const a=dot(x,v),b=dot(y,v),c=dot(z,v);
         x0=Math.min(x0,a);x1=Math.max(x1,a);y0=Math.min(y0,b);y1=Math.max(y1,b);z0=Math.min(z0,c);z1=Math.max(z1,c);
       }
     }
     if(!Number.isFinite(x0))return;
     this.center=plus(plus(mul(x,(x0+x1)*.5),mul(y,(y0+y1)*.5)),mul(z,(z0+z1)*.5));
     this.radius=Math.max(1e-8,Math.hypot(x1-x0,y1-y0,z1-z0));
     this.depth=this.radius;
     for(const t of this.layers)for(const v of M.prepare(t.g).xyz)this.depth=Math.max(this.depth,mag(sub(v,this.center)));
     this.scale=this.fitScale=.85*Math.min(this.w/Math.max(x1-x0,1e-12),this.h/Math.max(y1-y0,1e-12));
     this.pan=[0,0];this.request();
   }
   pick(mx,my){
     let best=null;
     for(const t of this.layers){
       if(!(t.opacity??(t.g.wall?this.settings.opacity:this.settings.sliceOpacity)))continue;
       const a=M.prepare(t.g);
       visibleTriangles(t,this,(i,u,v,w,x,y,z,x1,x2,y1,y2,den)=>{
         const dx=mx-x[u],dy=my-y[u];let b=(dx*y2-dy*x2)/den,c=(dy*x1-dx*y1)/den,r=1-b-c;
         if(Math.min(r,b,c)<-1e-7)return;
         if(eye(this)){
            r/=1-eye(this)*z[u];b/=1-eye(this)*z[v];c/=1-eye(this)*z[w];
            const sum=r+b+c;r/=sum;b/=sum;c/=sum;
         }
         const h=z[u]*r+z[v]*b+z[w]*c;
         if(best&&best.h>h)return;
         const xyz=plus(plus(mul(a.xyz[u],r),mul(a.xyz[v],b)),mul(a.xyz[w],c));
         if(!clipOK(t,this.settings.clip,xyz)||!inBox(t.g,xyz,this.settings))return;
         const key=t.field??this.settings.field;
         best={g:t.g,i,h,xyz,key,raw:t.g.f[key]?.[i]};
       });
     }
     this.mark=best;this.probe(best);this.request();
   }
   focus(g,i){
     const xyz=M.center(g,i);
     if(!xyz)return;
     const key=this.layers.find(t=>t.g===g)?.field||this.settings.field;
     const item={xyz,g,i,key,raw:g.f[key]?.[i]};
     this.mark=item;this.probe(item);
     const p=projectPoint(this,xyz);
     if(p[0]<20||p[0]>this.w-20||p[1]<20||p[1]>this.h-20){
        this.pan[0]+=this.w/2-p[0];this.pan[1]+=this.h/2-p[1];
     }
     this.request();
   }
   clear(){
     if(this.gl)for(const b of this.batches)this.gl.deleteBuffer(b.handle);
     this.batches=[];this.layers=[];this.lines=[];this.mark=null;
   }
   display(layers,settings,lines=[]){
     this.clear();this.layers=layers;this.settings=settings;this.lines=lines;
     this.flat=settings.flat;
     if(!this.gl){this.request();return}
     const gl=this.gl;
     for(const layer of layers){
       const g=layer.g,a=M.prepare(g),key=layer.field??settings.field,f=g.f[key];
       const at=f&&settings.smooth?M.vertexField(g,key):null;
       const consume=(indices,owner,n,lines)=>{
         let buf=new Float32Array(7*3*16384),used=0;
         const flush=()=>{
           if(!used)return;
           const handle=gl.createBuffer();
           gl.bindBuffer(gl.ARRAY_BUFFER,handle);
           gl.bufferData(gl.ARRAY_BUFFER,buf.subarray(0,used),gl.STATIC_DRAW);
           this.batches.push({handle,count:used/7,lines,wall:g.wall,g,control:layer,fixed:lines?(settings.edgeColor||[.045,.133,.20]):
             layer.tint?layer.tint.map(x=>x/255):!f?[.68,.755,.8]:null});
           used=0;
         };
         for(let k=0;k<owner.length;k++){
           const i=owner[k];if(!selected(layer,i)||f&&!Number.isFinite(f[i]))continue;
           if(used+7*n>buf.length)flush();
           const normal=g.extra?.normals?.[i]||g.normal||[0,0,1];
           for(let j=0;j<n;j++){
             const id=indices[k*n+j],p=a.xyz[id],val=at?at(i,id):f?.[i];
             buf[used++]=p[0];buf[used++]=p[1];buf[used++]=p[2];buf[used++]=val??0;
             buf[used++]=normal[0];buf[used++]=normal[1];buf[used++]=normal[2];
           }
         }
         flush();
       };
       if(layer.solid!==false&&(settings.style!=='wire'||!g.wall))consume(a.indices,a.owners,3,false);
       if(settings.style!=='solid'||settings.drawMesh)consume(a.edges,a.edgeOwner,2,true);
     }
     const sets=new Map();
     for(const seg of lines){
       const key=seg.color.join(',')+seg.layer+(seg.alpha??1);
       if(!sets.has(key))sets.set(key,{wall:!!seg.wall,g:seg.g,alpha:seg.alpha??1,color:seg.color,items:[]});
       sets.get(key).items.push(seg);
     }
     for(const pack of sets.values()){
        const data=new Float32Array(pack.items.length*14);let k=0;
        for(const seg of pack.items)for(const p of seg.p){data[k]=p[0];data[k+1]=p[1];data[k+2]=p[2];k+=7}
        const handle=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,handle);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
        this.batches.push({handle,count:data.length/7,lines:true,iso:true,wall:pack.wall,g:pack.g,control:{opacity:pack.alpha},fixed:pack.color.map(x=>x/255)});
     }
     for(const b of settings.overlay||[]){
       if(!b.buffer?.length||!b.alpha)continue;
       const handle=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,handle);gl.bufferData(gl.ARRAY_BUFFER,b.buffer,gl.STATIC_DRAW);
       this.batches.push({handle,count:b.buffer.length/7,lines:!!b.lines,wall:false,extra:b,iso:true,fixed:b.color||null});
     }
     this.request();
   }
   camera(){
     return {center:this.center.slice(),axes:this.axes.map(v=>v.slice()),radius:this.radius,depth:this.depth,scale:this.scale/this.w,
       pan:[this.pan[0]/this.w,this.pan[1]/this.h],fit:this.fitScale/this.w,perspective:!!this.perspective};
   }
   restore(v){
     const xyz=x=>Array.isArray(x)&&x.length===3&&x.every(Number.isFinite);
     if(!xyz(v.center)||!Array.isArray(v.axes)||v.axes.length!==3||!v.axes.every(x=>xyz(x)&&Math.abs(mag(x)-1)<1e-7)||
         Math.abs(dot(v.axes[0],v.axes[1]))>1e-7||dot(cross(v.axes[0],v.axes[1]),v.axes[2])<.999999||
         !Array.isArray(v.pan)||v.pan.length!==2||!v.pan.every(Number.isFinite)||![v.fit,v.radius,v.depth,v.scale].every(x=>Number.isFinite(x)&&x>0&&x<1e15))throw Error('无效相机参数 / Invalid camera');
     this.axes=v.axes.map(x=>x.slice());this.center=v.center.slice();this.pan=[v.pan[0]*this.w,v.pan[1]*this.h];
     this.radius=v.radius;this.depth=v.depth;this.fitScale=v.fit*this.w;this.scale=v.scale*this.w;
     this.perspective=!!v.perspective;this.request();
   }
   request(){
     if(this.frame)return;this.frame=requestAnimationFrame(()=>{this.frame=0;this.paint()});
   }
   paint(){
     if(!this.w||this.lost||!this.layers.length)return;
     if(!this.gl)raster(this);else{
       const gl=this.gl,l=this.loc,s=this.settings;
       const tex=new Uint8Array(256*4);
       for(let j=0;j<256;j++){tex.set(ramp(palettes[s.palette],j/255,0),4*j);tex[4*j+3]=255}
       gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,1,0,gl.RGBA,gl.UNSIGNED_BYTE,tex);
       gl.viewport(0,0,this.w,this.h);
       gl.depthMask(true);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
       gl.uniform3fv(l.rightAxis,this.axes[0]);gl.uniform3fv(l.upAxis,this.axes[1]);gl.uniform3fv(l.toward,this.axes[2]);
       gl.uniform3fv(l.center,this.center);
       gl.uniform2f(l.scale,2*this.scale/this.w,2*this.scale/this.h);gl.uniform2f(l.offset,2*this.pan[0]/this.w,-2*this.pan[1]/this.h);
       gl.uniform1f(l.zscale,.91/(this.depth||1));
       gl.uniform1f(l.eye,eye(this));
       gl.uniform2f(l.rangeVal,s.lo,s.hi);gl.uniform1i(l.levels,s.levels);
       gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
       const draw=(b,alpha)=>{
         const range=b.control?.scale||b.extra?.scale||s;
         gl.uniform2f(l.rangeVal,range.lo,range.hi);
         alpha=b.extra?b.extra.alpha:b.control?.opacity??alpha;
         if(b.lines&&!b.extra&&!b.iso&&s.drawMesh)alpha=s.edgeAlpha;
         if(!(alpha>0))return;
         gl.bindBuffer(gl.ARRAY_BUFFER,b.handle);
         for(const [id,n,offset]of [[0,3,0],[1,1,12],[2,3,16]]){
           gl.enableVertexAttribArray(id);gl.vertexAttribPointer(id,n,gl.FLOAT,false,28,offset);
         }
         gl.uniform4fv(l.clipPlane,(b.wall||b.extra)&&s.clip?s.clip:[0,0,0,1]);
         const crop=s.crop&&!b.wall&&b.g?.focus,z=[0,0,0];
         gl.uniform3fv(l.planeO,crop?b.g.origin:z);
         gl.uniform3fv(l.planeU,crop?b.g.u:z);
         gl.uniform3fv(l.planeV,crop?b.g.w:z);
         gl.uniform4fv(l.windowBounds,crop?b.g.focus:[-1,-1,1,1]);
         gl.uniform1f(l.opacity,alpha);gl.uniform1i(l.fixedMode,b.fixed?1:0);
         gl.uniform3fv(l.fixedColor,b.fixed||[0,0,0]);
         gl.uniform1i(l.useLight,(b.wall||b.extra)&&!!b.fixed&&!b.lines?1:0);
         gl.uniform1f(l.bias,b.iso?.000045:b.lines?.000019:0);
         if(alpha<.999)gl.enable(gl.BLEND);else gl.disable(gl.BLEND);
         gl.drawArrays(b.lines?gl.LINES:gl.TRIANGLES,0,b.count);
       };
       for(const b of this.batches)if(!b.wall&&!b.lines)draw(b,s.sliceOpacity);
       for(const b of this.batches)if(b.extra&&b.lines)draw(b,1);
       if(s.opacity>0){
         if(s.opacity<1){
           gl.colorMask(false,false,false,false);
           for(const b of this.batches)if(b.wall&&!b.lines)draw(b,1);
           gl.colorMask(true,true,true,true);
         }
         for(const b of this.batches)if(b.wall&&!b.lines)draw(b,s.opacity);
       }
       for(const b of this.batches)if(b.lines&&!b.extra&&(b.wall?s.opacity:s.sliceOpacity)>0)draw(b,b.iso?1:(b.wall?s.opacity:s.sliceOpacity)*(s.style==='wire'?.88:.56));
       gl.disable(gl.BLEND);
     }
     this.annotations();
   }
   annotations(){
     const ctx=this.overlay.getContext('2d'),w=this.w,h=this.h,r=this.dpr;
     ctx.clearRect(0,0,w,h);ctx.save();
     if(this.mark){
       const [x,y]=projectPoint(this,this.mark.xyz);
       ctx.beginPath();ctx.arc(x,y,6*r,0,Math.PI*2);ctx.strokeStyle='#ffffff';ctx.lineWidth=4*r;ctx.stroke();
       ctx.strokeStyle='#112944';ctx.lineWidth=2*r;ctx.stroke();
       ctx.fillStyle='#ffe75b';ctx.fill();
     }
     ctx.scale(r,r);ctx.translate(56,h/r-55);
     ctx.font='600 12px Segoe UI';ctx.lineWidth=2;
     for(let k=0;k<3;k++){
        const x=this.axes[0][k],y=-this.axes[1][k];
        if(Math.hypot(x,y)<.05)continue;
        ctx.strokeStyle=ctx.fillStyle=['#ba4436','#187341','#1d60aa'][k];
        ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(29*x,29*y);ctx.stroke();ctx.fillText('XYZ'[k],40*x-4,40*y+4);
     }
     ctx.restore();
   }
   dispose(){
      this.clear();
      if(this.gl){this.gl.deleteTexture(this.tex);this.gl.deleteProgram(this.program)}
      if(this.frame)cancelAnimationFrame(this.frame);
   }
 }
 root.CFDView={View,palettes,ramp,projectPoint};
})(globalThis);
