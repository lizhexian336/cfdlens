/* Flat, per-polygon scalar rendering. Orthographic projection and a depth
 * buffer keep picking on the displayed geometry. No interpolated field values. */
'use strict';
(function(root){
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const ramps=[
  ['#112c71','#195cbb','#1297cb','#38c3af','#aedb78','#f7db60','#f39138','#be3337'],
  ['#183579','#1d65b7','#2ea2cd','#96dae1','#ebf0ed','#f4ce8e','#f69745','#db5535','#952c39']
 ];
 const channels=ramps.map(c=>c.map(x=>x.slice(1).match(/../g).map(v=>parseInt(v,16))));
 function rgb(x,j){
   const c=channels[j],t=clamp(x,0,1)*(c.length-1),i=Math.min(c.length-2,Math.floor(t));
   return c[i].map((v,k)=>Math.round(v+(t-i)*(c[i+1][k]-v)));
 }
 function bounds(v){
   let xmin=Infinity,xmax=-Infinity,ymin=xmin,ymax=xmax;
   for(const [x,y] of v){xmin=Math.min(x,xmin);ymin=Math.min(y,ymin);xmax=Math.max(x,xmax);ymax=Math.max(y,ymax)}
   return [xmin,ymin,xmax,ymax];
 }
 const mid=(a,b)=>(a+b)*0.5;
 class Field {
   constructor(canvas,listener){
     this.canvas=canvas;this.ctx=canvas.getContext('2d',{alpha:true});this.listener=listener;
     this.grid=false;this.all=false;this.frame=0;this.touch=null;this.dirty=false;
     this.ro=new ResizeObserver(()=>this.update());this.ro.observe(canvas);
     this.camera();
     canvas.addEventListener('pointerdown',e=>{
       if(!this.a||e.button!==0)return;
       canvas.setPointerCapture(e.pointerId);
       this.touch={x:e.clientX,y:e.clientY,moved:false,pan:e.shiftKey||!this.wall,pointer:e.pointerId};
     });
     canvas.addEventListener('pointermove',e=>{
       const t=this.touch;if(!t||t.pointer!==e.pointerId||!this.a)return;
       const dx=e.clientX-t.x,dy=e.clientY-t.y;
       if(!t.moved&&Math.hypot(dx,dy)<3)return;
       t.moved=true;t.x=e.clientX;t.y=e.clientY;
       if(t.pan){this.dx+=dx;this.dy+=dy;}
       else{this.yaw+=dx/160;this.pitch=clamp(this.pitch+dy/160,-1.57,1.57)}
       this.update();
     });
     canvas.addEventListener('pointerup',e=>{
       const t=this.touch;if(!t||t.pointer!==e.pointerId)return;
       this.touch=null;
       if(t.moved)this.update();else this.choose(e);
     });
     canvas.addEventListener('lostpointercapture',()=>{this.touch=null;this.update()});
     canvas.addEventListener('wheel',e=>{
       if(!this.a)return;e.preventDefault();
       this.zoom(Math.exp(clamp(-e.deltaY/450,-0.5,0.5)),e.offsetX,e.offsetY);
     },{passive:false});
     canvas.addEventListener('keydown',e=>{
       if(!this.a)return;
       const keys={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
       if(keys[e.key]){
         const [x,y]=keys[e.key];if(this.wall&&!e.shiftKey){this.yaw+=x*0.13;this.pitch=clamp(this.pitch+y*0.13,-1.57,1.57)}
         else{this.dx+=x*14;this.dy+=y*14}
         this.update();
       }else if(e.key==='0')this.fit();
       else if(e.key==='+'||e.key==='=')this.zoom(1.2);
       else if(e.key==='-')this.zoom(1/1.2);
       else return;
       e.preventDefault();
     });
   }
   camera(){
     this.anchor=null;this.autoScale=false;
     this.yaw=this.family==='V1'?-.42:3.37;this.pitch=this.family==='V1' ? .365 : .54;this.scale=1;this.dx=0;this.dy=0;this.world=false;
   }
   fit(full=false){this.camera();this.world=full;this.update()}
   zoom(z,ox,oy){
     const w=this.canvas.clientWidth/2,h=this.canvas.clientHeight/2,next=clamp(this.scale*z,0.1,160);
     const f=next/this.scale;this.dx=this.dx*f+((ox??w)-w)*(1-f);this.dy=this.dy*f+((oy??h)-h)*(1-f);
     this.scale=next;this.update();
   }
   use(a,wall,key,group=-1,reset=true){
     this.patch=null;this.fitPatch=false;delete this.canvas.dataset.patchFaces;
     this.a=a;this.wall=wall;this.key=key;this.group=group;this.selected=null;this.touch=null;
     if(reset)this.camera();
     const g=wall&&group>=0?a.groups[group]:null;
     this.lo=g?g[1]:0;this.hi=g?g[1]+g[2]:a.p.length;
     this.prepare();this.update();
   }
   clear(){
     this.patch=null;this.fitPatch=false;delete this.canvas.dataset.patchFaces;
     this.a=null;this.raster=null;this.selected=null;this.touch=null;
     this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height);
   }
   prepare(){
     const v=this.a.f[this.key],ys=v.slice(this.lo,this.hi).sort((x,y)=>x-y);
     const min=ys[0],max=ys.at(-1),k=this.all?0:Math.floor(ys.length*.015);
     let lo=ys[k],hi=ys[ys.length-1-k];
     if(!(hi>lo)){lo=min;hi=max}
     if(!(hi>lo)){hi+=Math.max(1e-12,Math.abs(hi)*.001);lo-=Math.max(1e-12,Math.abs(lo)*.001)}
     const diverge=this.a.delta||(lo<0&&hi>0);
     if(diverge){hi=Math.max(Math.abs(lo),Math.abs(hi));lo=-hi}
     const palette=Number(diverge);
     const colors=new Uint8ClampedArray(4*v.length);
     for(let i=this.lo;i<this.hi;i++)colors.set([...rgb((v[i]-lo)/(hi-lo||1),palette),255],i*4);
     this.colors=new Uint32Array(colors.buffer);
     this.legend={min,max,lo,hi,colors:ramps[palette],clipped:ys.filter(x=>x<lo||x>hi).length};
   }
   choose(e){
     if(!this.raster||!this.a)return;
     const c=this.canvas,w=c.width,h=c.height,r=c.getBoundingClientRect();
     const x=Math.floor((e.clientX-r.left)/r.width*w),y=Math.floor((e.clientY-r.top)/r.height*h);
     if(x<0||y<0||x>=w||y>=h)return;
     const j=this.raster[y*w+x];
     this.selected=j>=0?j:null;this.listener(this.selected);this.update();
   }
   extreme(which){
     const v=this.a.f[this.key];let i=this.lo;
     for(let j=i+1;j<this.hi;j++)if(which==='max'?v[j]>v[i]:v[j]<v[i])i=j;
     this.select(i);
   }
   select(i){this.selected=i;this.listener(i);this.update()}
   markPatch(indices,fit=false){
     this.patch=null;this.fitPatch=false;delete this.canvas.dataset.patchFaces;
     if(!this.wall||!this.a||!indices?.length)return;
     const mask=new Uint8Array(this.a.p.length);
     for(const i of indices){
       if(!Number.isInteger(i)||i<this.lo||i>=this.hi||mask[i])return;
       mask[i]=1;
     }
     this.patch={indices,mask};this.fitPatch=fit;
     this.canvas.dataset.patchFaces=String(indices.length);
   }
   // Use the geometry of the actual selected face. The original ID and
   // imported value never change when the view is rotated or fitted.
   focusSelected(){
     const k=this.selected,a=this.a;if(!a||k==null||k<this.lo||k>=this.hi)return;
     const poly=a.p[k],origin=a.v[poly[0]];
     this.dx=this.dy=0;this.autoScale=true;this.scale=1;
     if(!this.wall){
       this.anchor=[0,1].map(i=>poly.reduce((s,j)=>s+a.v[j][i]/poly.length,0));
       this.update();return;
     }
     this.anchor=CFDObservations.center(a.v,poly);
     const N=[0,0,0];
     for(let j=2;j<poly.length;j++){
       const p=a.v[poly[j-1]].map((n,i)=>n-origin[i]),q=a.v[poly[j]].map((n,i)=>n-origin[i]);
       for(let i=0;i<3;i++)N[i]+=p[(i+1)%3]*q[(i+2)%3]-p[(i+2)%3]*q[(i+1)%3];
     }
     const mag=Math.hypot(...N);
     if(mag>0){
       // Look from the fluid side of an outward-oriented fluid-domain wall.
       this.yaw=Math.atan2(-N[0],N[1]);
       this.pitch=Math.asin(clamp(-N[2]/mag,-1,1));
     }
     this.paint();
     if(this.raster&&!this.raster.includes(k)){
       this.yaw+=Math.PI;this.pitch=-this.pitch;this.autoScale=true;this.paint();
     }
   }
   update(){
     if(this.frame)return;
     this.frame=requestAnimationFrame(()=>{this.frame=0;this.paint()});
   }
   paint(){
     const c=this.canvas,a=this.a;
     if(!a||!c.clientWidth||!c.clientHeight)return;
     const dpr=Math.min(this.touch?.moved ? 0.85 : 2,devicePixelRatio||1,Math.sqrt(2100000/(c.clientWidth*c.clientHeight)));
     const w=Math.max(1,Math.round(c.clientWidth*dpr)),h=Math.max(1,Math.round(c.clientHeight*dpr)),size=w*h;
     if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;
     const ctx=this.ctx,im=ctx.createImageData(w,h),pixels=new Uint32Array(im.data.buffer);
     const ids=new Int32Array(size).fill(-1);this.raster=ids;
     const depth=this.wall?new Float64Array(size).fill(-Infinity):null;
     const ca=Math.cos(this.yaw),sa=Math.sin(this.yaw),cb=Math.cos(this.pitch),sb=Math.sin(this.pitch);
     const project=([x,y,z=0])=>this.wall?[x*ca+y*sa,(y*ca-x*sa)*sb+z*cb,(x*sa-y*ca)*cb+z*sb]:[x,y,z];
     const v=a.v.map(project);
     const pts=this.wall&&this.group>=0?a.p.slice(this.lo,this.hi).flatMap(t=>t.map(j=>v[j])):v;
     const b=(!this.wall&&a.focus&&!this.world)?a.focus:bounds(pts);
     let [cx,cy]=this.anchor?project(this.anchor):[mid(b[0],b[2]),mid(b[1],b[3])];
     const unit=(this.wall ? .846 : .89)*Math.min(w/Math.max(1e-14,b[2]-b[0]),h/Math.max(1e-14,b[3]-b[1]));
     if(this.autoScale&&this.fitPatch&&this.patch){
       let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
       for(const i of this.patch.indices)for(const index of a.p[i]){
         const pt=v[index];left=Math.min(left,pt[0]);right=Math.max(right,pt[0]);top=Math.min(top,pt[1]);bottom=Math.max(bottom,pt[1]);
       }
       this.scale=clamp(.73*Math.min(w/Math.max(right-left,1e-14),h/Math.max(bottom-top,1e-14))/unit,.7,160);
       this.dx=(cx-mid(left,right))*unit*this.scale/dpr;
       this.dy=(mid(top,bottom)-cy)*unit*this.scale/dpr;
       this.autoScale=false;this.fitPatch=false;
     }else if(this.autoScale&&this.selected!=null){
       const t=bounds(a.p[this.selected].map(i=>v[i]));
       this.scale=clamp(.12*Math.min(w,h)/(Math.max(1e-14,t[2]-t[0],t[3]-t[1])*unit),1.2,160);
       this.autoScale=false;
     }
     const s=unit*this.scale;
     for(const t of v){t[0]=(t[0]-cx)*s+w/2+this.dx*dpr;t[1]=(cy-t[1])*s+h/2+this.dy*dpr}
     // Planar pieces use even-odd filling, including non-convex cut polygons.
     // Wall polygons use the original vertex loop and a triangle fan for depth only.
     function triangle(A,B,C,i){
       const ax=A[0],ay=A[1],bx=B[0],by=B[1],cx=C[0],cy=C[1];
       const l=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5)),r=Math.min(w-1,Math.floor(Math.max(ax,bx,cx)-.5));
       const t=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5)),b=Math.min(h-1,Math.floor(Math.max(ay,by,cy)-.5));
       if(l>r||t>b)return;
       const ux=bx-ax,uy=by-ay,vx=cx-ax,vy=cy-ay,det=ux*vy-uy*vx;
       if(Math.abs(det)<1e-12)return;
       for(let y=t;y<=b;y++){
         const yy=y+.5-ay;
         for(let x=l;x<=r;x++){
           const xx=x+.5-ax,f=(xx*vy-yy*vx)/det,g=(ux*yy-uy*xx)/det;
           if(f< -1e-10||g< -1e-10||f+g>1.0000000001)continue;
           const p=y*w+x,z=A[2]+f*(B[2]-A[2])+g*(C[2]-A[2]);
           if(z>depth[p]){ids[p]=i;depth[p]=z}
         }
       }
     }
     function fill(poly,i){
       let top=h,bottom=0;
       for(const j of poly){const y=v[j][1];if(y<top)top=y;if(y>bottom)bottom=y}
       const end=Math.min(h,Math.ceil(bottom-.5));
       for(let y=Math.max(0,Math.ceil(top-.5));y<end;y++){
         const yy=y+.5,hits=[];let p=v[poly.at(-1)];
         for(const k of poly){
           const q=v[k];if((p[1]>yy)!==(q[1]>yy))hits.push(p[0]+(q[0]-p[0])*(yy-p[1])/(q[1]-p[1]));p=q;
         }
         hits.sort((x,y)=>x-y);
         for(let j=1;j<hits.length;j+=2){
           const left=Math.max(0,Math.ceil(hits[j-1]-.5)),right=Math.min(w,Math.ceil(hits[j]-.5));
           if(right>left)ids.fill(i,y*w+left,y*w+right);
         }
       }
     }
     for(let i=this.lo;i<this.hi;i++){
       const p=a.p[i];
       if(!this.wall){fill(p,i);continue}
       if(p.length<=3||!window.PostMath){
         for(let j=2;j<p.length;j++)triangle(v[p[0]],v[p[j-1]],v[p[j]],i);
       }else{
         const tris=a.displayTriangles??=new Map();
         if(!tris.has(i))tris.set(i,window.PostMath.triangles(a.v,p));
         const ids=tris.get(i);
         if(ids)for(let k=0;k<ids.length;k+=3)triangle(v[ids[k]],v[ids[k+1]],v[ids[k+2]],i);
       }
     }
     for(let i=0;i<size;i++){
       const j=ids[i];if(j<0)continue;
       pixels[i]=this.colors[j];
       const edge=ids[i+1]!==j||ids[i+w]!==j;
       if((this.grid&&edge)||ids[i+1]===-1||ids[i+w]===-1){
         const k=i*4;
         im.data[k]*=.58;im.data[k+1]*=.65;im.data[k+2]*=.76;
       }
     }
     // Boundary only, computed from the visible face IDs in the depth buffer.
     // Masking does not change scalar colours, hit testing, or exported values.
     if(this.patch){
       const m=this.patch.mask,k=Math.max(1,Math.round(dpr*1.1));
       for(let i=w*k;i<size-w*k;i++){
         const j=ids[i],col=i%w;
         if(col<k||col>=w-k)continue;
         const inPatch=m[j]===1;
         if((m[ids[i-k]]===1)===inPatch&&(m[ids[i+k]]===1)===inPatch&&
            (m[ids[i-w*k]]===1)===inPatch&&(m[ids[i+w*k]]===1)===inPatch)continue;
         const p=i*4;
         im.data[p]=inPatch?255:58;im.data[p+1]=inPatch?255:19;im.data[p+2]=inPatch?255:87;im.data[p+3]=255;
       }
     }
     ctx.putImageData(im,0,0);
     const sel=this.selected;
     c.dataset.visible=sel==null?'none':(ids.includes(sel)?'yes':'no');
     if(sel!=null&&a.p[sel]){
       const p=a.p[sel],xy=this.wall?project(CFDObservations.center(a.v,p)):null;
       const x=xy?((xy[0]-cx)*s+w/2+this.dx*dpr):p.reduce((s,k)=>s+v[k][0],0)/p.length;
       const y=xy?((cy-xy[1])*s+h/2+this.dy*dpr):p.reduce((s,k)=>s+v[k][1],0)/p.length;
       ctx.beginPath();ctx.arc(x,y,8*dpr,0,Math.PI*2);
       ctx.lineWidth=4*dpr;ctx.strokeStyle='white';ctx.stroke();ctx.strokeStyle='#112644';ctx.lineWidth=2*dpr;ctx.stroke();
       ctx.beginPath();ctx.arc(x,y,2*dpr,0,Math.PI*2);ctx.fillStyle='#172d40';ctx.fill();
     }
     ctx.save();ctx.scale(dpr,dpr);
     const axes=this.wall?[[ca,-sa*sb,'X'],[sa,ca*sb,'Y'],[0,cb,'Z']]:[[1,0,a.axes[0]], [0,1,a.axes[1]]];
     ctx.font='600 10px Consolas,monospace';ctx.textBaseline='middle';ctx.textAlign='center';
     ctx.translate(41,h/dpr-36);
     axes.forEach(([x,y,k],i)=>{
       ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(24*x,-24*y);ctx.strokeStyle=['#b04431','#007967','#174d9a'][i];ctx.lineWidth=1.6;ctx.stroke();
       ctx.fillStyle=ctx.strokeStyle;ctx.fillText(k,32*x,-32*y);
     });ctx.restore();
     c.dataset.ready=String(++this.paints||1);
   }
 }
 Field.prototype.paints=0;
 root.CFDField=Field;
})(globalThis);

