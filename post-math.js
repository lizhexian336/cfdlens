/* Original polygon loops are immutable. Derived triangles are a visibility map only. */
'use strict';
(function(root){
 const plus=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
 const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
 const mul=(a,b)=>[a[0]*b,a[1]*b,a[2]*b];
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const mag=v=>Math.hypot(...v);
 const unit=a=>{const n=mag(a);if(!(n>0&&Number.isFinite(n)))throw Error('invalid normal');return mul(a,1/n)};
 const dist=(p,q)=>mag(sub(p,q));
 const mix=(p,q,t)=>plus(p,mul(sub(q,p),t));
 const finite=Number.isFinite;
 const side=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
 function polygon(points){
   const mid=mul(points.reduce(plus,[0,0,0]),1/points.length);
   let a=[0,0,0],w=0,m=[0,0,0],p=sub(points.at(-1),mid);
   for(const v of points){
     const q=sub(v,mid),t=cross(p,q),z=mag(t);
     a=plus(a,t);m=plus(m,mul(plus(p,q),z));w+=z;p=q;
   }
   const length=mag(a);
   if(!finite(length)||length<=0||!w)return null;
   return {area:.5*length,normal:mul(a,1/length),center:plus(mid,mul(m,1/(3*w))),warp:w/length-1};
 }
 function project(points){
   if(points[0].length===2)return points;
   const metric=polygon(points);if(!metric)return null;
   const n=metric.normal.map(Math.abs),k=n.indexOf(Math.max(...n));
   return points.map(p=>[p[(k+1)%3],p[(k+2)%3]]);
 }
 // Project to the dominant normal plane, check simplicity, remove only
 // numerically collinear intermediate vertices, then clip oriented ears.
 function triangles(v,loop){
   if(loop.length<3||loop.length>256||new Set(loop).size!==loop.length)return null;
   const points=project(loop.map(i=>v[i]));if(!points)return null;
   const n=points.length;let width=0,area=0;
   for(let i=0;i<n;i++){
     const p=points[i];width=Math.max(width,Math.abs(p[0]-points[0][0]),Math.abs(p[1]-points[0][1]));
     area+=side(points[0],p,points[(i+1)%n]);
   }
   if(!finite(area)||!width)return null;
   const eps=width*width*2e-14,sgn=Math.sign(area);
   if(Math.abs(area)<=eps)return null;
   const sign=x=>Math.abs(x)<=eps?0:Math.sign(x);
   const between=(p,a,b)=>(p[0]-a[0])*(p[0]-b[0])+(p[1]-a[1])*(p[1]-b[1])<=eps;
   for(let i=0;i<n;i++){
     const j=(i+1)%n,p=points[i],q=points[j];
     if(p[0]===q[0]&&p[1]===q[1])return null;
     for(let k=i+2;k<n;k++){
       const l=(k+1)%n;if(l===i)continue;
       const a=points[k],b=points[l];
       const x=sign(side(p,q,a)),y=sign(side(p,q,b)),z=sign(side(a,b,p)),w=sign(side(a,b,q));
       if(x*y<0&&z*w<0||!x&&between(a,p,q)||!y&&between(b,p,q)||!z&&between(p,a,b)||!w&&between(q,a,b))return null;
     }
   }
   let ids=points.map((_,i)=>i),total=0;
   const out=[];
   while(ids.length>3){
     let hit=false;
     for(let j=0;j<ids.length;j++){
       const u=ids[(j+ids.length-1)%ids.length],k=ids[j],t=ids[(j+1)%ids.length];
       const a=points[u],b=points[k],c=points[t],s=sgn*side(a,b,c);
       if(Math.abs(s)<=eps&&between(b,a,c)){
         ids.splice(j,1);hit=true;break;
       }
       if(s<=eps)continue;
       let blocked=false;
       for(const l of ids){
         if(l===u||l===k||l===t)continue;
         const p=points[l];
         if(sgn*side(a,b,p)>=-eps&&sgn*side(b,c,p)>=-eps&&sgn*side(c,a,p)>=-eps){blocked=true;break}
       }
       if(blocked)continue;
       out.push(loop[u],loop[k],loop[t]);total+=s;ids.splice(j,1);hit=true;break;
     }
     if(!hit)return null;
   }
   const s=sgn*side(points[ids[0]],points[ids[1]],points[ids[2]]);
   if(!(s>eps)||Math.abs(total+s-Math.abs(area))>Math.max(eps*n,Math.abs(area)*1e-10))return null;
   out.push(...ids.map(i=>loop[i]));
   return out;
 }
 function world(g,p){return g.wall?p:plus(g.origin,plus(mul(g.u,p[0]),mul(g.w,p[1])))}
 function prepare(g){
   if(g.mesh)return g.mesh;
   const xyz=g.wall?g.v:g.v.map(p=>world(g,p)),n=g.p.length;
   const indices=[],owners=[],lost=[],edges=[],edgeOwner=[],groups=new Int16Array(n);
   if(g.groups)for(let k=0;k<g.groups.length;k++){
     const row=g.groups[k];groups.fill(k,row[1],row[1]+row[2]);
   }
   for(let i=0;i<n;i++){
     const p=g.p[i],tri=triangles(g.v,p);
     if(!tri){lost.push(i);continue}
     for(let k=0;k<tri.length;k+=3){indices.push(tri[k],tri[k+1],tri[k+2]);owners.push(i)}
     let prev=p.at(-1);
     for(const id of p){edges.push(prev,id);edgeOwner.push(i);prev=id}
   }
   g.mesh={xyz,indices:Uint32Array.from(indices),owners:Uint32Array.from(owners),edges:Uint32Array.from(edges),
     edgeOwner:Uint32Array.from(edgeOwner),groups,lost};
   return g.mesh;
 }
 function weight(g,i){return g.extra?.areas?.[i]??g.area?.[i]??g.pieceAreas?.[i]??null}
 function center(g,i){
   if(g.extra?.centers?.[i]&&g.wall)return g.extra.centers[i];
   const p=g.p[i];
   if(g.wall)return polygon(p.map(k=>g.v[k]))?.center;
   const o=g.v[p[0]];
   let x=0,y=0,s=0;
   for(let k=2;k<p.length;k++){
     const a=g.v[p[k-1]],b=g.v[p[k]],w=side(o,a,b);
     x+=w*(o[0]+a[0]+b[0]);y+=w*(o[1]+a[1]+b[1]);s+=w;
   }
   return s!==0?world(g,[x/(3*s),y/(3*s)]):null;
 }
 function vertexField(g,key){
   if(g.smooth?.key===key)return g.smooth.at;
   const a=prepare(g),data=g.f[key],groups=new Map();
   // Never smooth across named boundary groups or fill missing cells.
   for(let j=0;j<g.p.length;j++){
     const val=data[j],w=weight(g,j);
     if(!finite(val)||!(w>0&&finite(w)))continue;
     const k=a.groups[j];
     if(!groups.has(k))groups.set(k,new Map());
     const m=groups.get(k);
     for(const v of g.p[j]){
       let t=m.get(v);
       if(t){t[0]+=val*w;t[1]+=w}else m.set(v,[val*w,w]);
     }
   }
   const at=(j,i)=>{
     if(!finite(data[j]))return null;
     const t=groups.get(a.groups[j])?.get(i);
     return t?t[0]/t[1]:null;
   };
   g.smooth={key,at};return at;
 }
 function isolines(g,key,levels,enabled=()=>true){
   if(!g.f[key]||!levels.length)return [];
   const a=prepare(g),at=vertexField(g,key),out=[];
   const sorted=Array.from(new Set(levels.filter(finite))).sort((a,b)=>a-b);
   for(let k=0;k<a.owners.length;k++){
     const j=a.owners[k];if(!enabled(j))continue;
     const t=[a.indices[3*k],a.indices[3*k+1],a.indices[3*k+2]],v=t.map(i=>at(j,i));
     if(!v.every(finite))continue;
     const lo=Math.min(...v),hi=Math.max(...v);
     for(const z of sorted){
       if(z<=lo)continue;if(z>hi)break;
       const points=[];
       for(let m=0;m<3;m++){
         const p=(m+1)%3;
         if((v[m]<z)===(v[p]<z))continue;
         points.push(mix(a.xyz[t[m]],a.xyz[t[p]],(z-v[m])/(v[p]-v[m])));
       }
       if(points.length===2&&dist(points[0],points[1])>1e-14)out.push({level:z,i:j,id:g.ids[j],p:points});
     }
   }
   return out;
 }
 function stats(g,key,enabled=()=>true,bounds=null){
   let min=Infinity,max=-Infinity,lo=-1,hi=-1,total=0,masked=0,below=0,above=0;
   const checked=new Map();
   const vals=g.f[key]||[];
   for(let i=0;i<g.p.length;i++){
     if(!enabled(i))continue;
     const x=vals[i],id=g.ids[i];
     if(!g.wall&&checked.has(id)){
       if(x!==checked.get(id))throw Error('Inconsistent values for a shared cut cell');
       continue;
     }
     if(!g.wall)checked.set(id,x);
     if(!finite(x)){masked++;continue}
     total++;
     if(bounds){if(x<bounds[0])below++;if(x>bounds[1])above++}
     if(x<min){min=x;lo=i}if(x>max){max=x;hi=i}
   }
   const location=i=>i<0?null:{index:i,id:g.ids[i],xyz:center(g,i),value:vals[i],cell:!g.wall?g.extra?.centers?.[i]:null};
   return {min:location(lo),max:location(hi),total,masked,below,above};
 }
 function range(groups,key,limits){
   const valid=groups.filter(t=>t.g.f[key]);
   const raw=valid.map(t=>stats(t.g,key,t.enabled)).filter(t=>t.total);
   if(!raw.length)return null;
   const min=Math.min(...raw.map(t=>t.min.value)),max=Math.max(...raw.map(t=>t.max.value));
   let [lo,hi]=limits||[min,max];
   if(!limits&&lo===hi){const h=Math.max(1,Math.abs(lo))*1e-6;lo-=h;hi+=h}
   if(!finite(lo)||!finite(hi)||hi<=lo)throw Error('色标上限必须大于下限');
   const info=valid.map(t=>({g:t.g,s:stats(t.g,key,t.enabled,[lo,hi])}));
   return {lo,hi,min,max,info,below:info.reduce((n,t)=>n+t.s.below,0),above:info.reduce((n,t)=>n+t.s.above,0)};
 }
 const api={plus,sub,mul,dot,cross,mag,unit,dist,mix,polygon,triangles,prepare,center,world,vertexField,isolines,weight,stats,range};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PostMath=api;
})(globalThis);
