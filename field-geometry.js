/* Same-face vector projection and boundary-aware streamlines. */
'use strict';
(function(root){
 const M=typeof module!=='undefined'&&module.exports?require('./post-math.js'):root.PostMath;
 const {plus:add,sub,mul,mag,dot,cross,unit,dist}=M;
 const requireThat=(x,msg)=>{if(!x)throw Error(msg)};
 const vec=x=>Array.isArray(x)&&x.length===3&&x.every(Number.isFinite);
 function seeds(shape,a,b,n,r){
    requireThat(vec(a)&&vec(b)&&Number.isInteger(n)&&n>0&&n<=192,'种子数为 1–192，坐标使用米');
    if(shape==='point')return [a];
    if(shape==='line'){
       requireThat(dist(a,b)>1e-14,'线种子的两个端点必须不同');
       return Array.from({length:n},(_,i)=>M.mix(a,b,n===1?.5:i/(n-1)));
    }
    requireThat(mag(b)>1e-15&&r>0&&Number.isFinite(r)&&['disk','circle','plane','rect'].includes(shape),'请输入有效的法向量和尺寸');
    const z=unit(b),x=unit(cross(z,Math.abs(z[2])>.89?[0,1,0]:[0,0,1])),y=cross(z,x);
    const nx=Math.ceil(Math.sqrt(n)),ny=Math.ceil(n/nx);
    return Array.from({length:n},(_,i)=>{
       let u,v;
       if(shape==='rect'||shape==='plane'){
         u=r*2*((i%nx+.5)/nx-.5);v=r*(shape==='rect'?1:2)*((Math.floor(i/nx)+.5)/ny-.5);
       }else{
         const angle=shape==='circle'?2*Math.PI*i/n:i*Math.PI*(3-Math.sqrt(5));
         const l=shape==='circle'?r:r*Math.sqrt((i+.5)/n);
         u=l*Math.cos(angle);v=l*Math.sin(angle);
       }
       return add(a,add(mul(x,u),mul(y,v)));
    });
 }
 function vector(g,i){
    const keys=g.wall?['tau_x','tau_y','tau_z']:['u','v','w'];
    const v=keys.map(k=>g.f[k]?.[i]),n=g.wall?g.extra?.normals?.[i]:g.normal;
    if(!vec(v)||!vec(n))return null;
    const u=sub(v,mul(n,dot(v,n)));return mag(u)>1e-12?u:null;
 }
 const cache=new WeakMap();
 function edges(g){
   if(cache.has(g))return cache.get(g);
   const book=new Map(),link=g.p.map(q=>new Int32Array(q.length).fill(-1));
   for(let i=0;i<g.p.length;i++){
      const p=g.p[i];
      for(let j=0;j<p.length;j++){
         const a=p[j],b=p[(j+1)%p.length],key=Math.min(a,b)*g.v.length+Math.max(a,b);
         const q=book.get(key);
         if(q===undefined)book.set(key,{i,j});
         else if(q===null)link[i][j]=-2;
         else if(link[q.i][q.j]>=0){
            const other=link[q.i][q.j];
            link[other][link[other].indexOf(q.i)]=-2;
            link[i][j]=link[q.i][q.j]=-2;book.set(key,null);
         }else{link[i][j]=q.i;link[q.i][q.j]=i}
      }
   }
   cache.set(g,link);return link;
 }
 function path2D(g,seed,sign=1,limit=200,max=Infinity,allowed=()=>true){
    const lookup=edges(g),geo=M.prepare(g);
    let pos=M.center(g,seed),c=seed,prev=-1,distance=0,why='step_limit';
    const result=[{x:pos,i:c}];
    const visited=new Set();
    for(let k=0;k<limit;k++){
       const dir=vector(g,c);if(!dir){why='stagnation';break}
       const v=mul(unit(dir),sign),n=g.wall?g.extra.normals[c]:g.normal;
       const face=g.p[c];let candidate=null,ambiguous=false;
       for(let j=0;j<face.length;j++){
          if(prev>=0&&lookup[c][j]===prev)continue;
          const a=geo.xyz[face[j]],b=geo.xyz[face[(j+1)%face.length]],d=sub(b,a),z=dot(cross(v,d),n);
          if(Math.abs(z)<1e-16)continue;
          const q=sub(a,pos),t=dot(cross(q,d),n)/z,s=dot(cross(q,v),n)/z;
          if(t<=1e-11||s< -1e-9||s>1+1e-9)continue;
          if(!candidate||t<candidate.t-1e-10){candidate={j,t,s,a,b};ambiguous=false}
          else if(Math.abs(t-candidate.t)<1e-10)ambiguous=true;
       }
       if(!candidate||ambiguous){why=ambiguous?'edge_ambiguity':'tangent_or_gap';break}
       const {a,b,s,j}=candidate;
       let next=M.mix(a,b,Math.max(0,Math.min(1,s)));
       const ds=dist(pos,next);
       if(ds<=1e-14){why='stagnation';break}
       if(distance+ds>=max){
          next=M.mix(pos,next,(max-distance)/ds);result.push({x:next,i:c});distance=max;why='length_limit';break;
       }
       distance+=ds;result.push({x:next,i:c});
       const dest=lookup[c][j];if(dest<0||!allowed(dest)){why=dest===-2?'edge_ambiguity':'boundary';break}
       const edge=c+'>'+dest;if(visited.has(edge)){why='closed_loop';break}visited.add(edge);
       const nextV=vector(g,dest);
       if(!nextV||dot(mul(nextV,sign),sub(M.center(g,dest),next))<=0){why='reversal';break}
       prev=c;c=dest;pos=next;
    }
    return {result,why,length:distance,seed,sign};
 }
 function select(g,n,filter,velocity=true){
   const ids=[];
   for(let i=0;i<g.p.length;i++)if((!velocity||vector(g,i))&&(!filter||filter(i)))ids.push(i);
   if(ids.length<=n)return ids;
   return Array.from({length:n},(_,j)=>ids[Math.floor((j+.5)*ids.length/n)]);
 }
 const glColor=h=>/^[#][0-9a-f]{6}$/i.test(h)?[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255):[.06,.32,.44];
 class Pack{
    constructor(lines,color,alpha=1,scale=null){
       this.x=[];this.lines=lines;this.color=color?glColor(color):null;this.alpha=alpha;this.scale=scale;
    }
    point(x,k=0,n=[0,0,1]){this.x.push(x[0],x[1],x[2],k,n[0],n[1],n[2])}
    line(a,b,x=0,y=x){this.point(a,x);this.point(b,y)}
    tri(a,b,c,x=0,y=x,z=x){
       const k=cross(sub(b,a),sub(c,a));if(mag(k)<=1e-20)return;
       const n=unit(k);this.point(a,x,n);this.point(b,y,n);this.point(c,z,n);
    }
    arrow(a,b,r,x=0,y=x,normal=null){
       if(dist(a,b)<1e-13)return;
       const z=unit(sub(b,a)),c=normal|| (Math.abs(z[2])<.93?[0,0,1]:[0,1,0]);
       const u=unit(cross(z,c)),v=add(b,mul(z,-r));
       this.line(a,b,x,y);for(const m of [-1,1])this.line(b,add(v,mul(u,m*r*.43)),y);
    }
    flush(){
       const t={lines:this.lines,alpha:this.alpha,color:this.color,buffer:Float32Array.from(this.x),scale:this.scale};
       this.x.length=0;return t;
    }
 }
 function isosurface(entry,tint,alpha){
    const f=entry.mesh;if(!f)return [];
    const batches=[];
    for(let j=0;j<f.length;j+=10*32000){
       const n=Math.min(32000,(f.length-j)/10),buffer=new Float32Array(n*21);
       for(let i=0,k=0;i<n;i++){
          const t=j+i*10+1,x=f[t+3]-f[t],y=f[t+4]-f[t+1],z=f[t+5]-f[t+2],a=f[t+6]-f[t],b=f[t+7]-f[t+1],c=f[t+8]-f[t+2];
          const u=y*c-z*b,v=z*a-x*c,w=x*b-y*a,inv=1/(Math.sqrt(u*u+v*v+w*w)||1);
          for(let h=0;h<9;h+=3){
             buffer[k++]=f[t+h];buffer[k++]=f[t+h+1];buffer[k++]=f[t+h+2];buffer[k++]=0;
             buffer[k++]=u*inv;buffer[k++]=v*inv;buffer[k++]=w*inv;
          }
       }
       batches.push({buffer,color:glColor(tint),alpha});
    }
    return batches;
 }
 function trajectory(paths,column,hex,alpha,radius,tube){
    let lo=Infinity,hi=-Infinity;
    for(const p of paths)for(const t of p.points)if(Number.isFinite(t[column])){lo=Math.min(t[column],lo);hi=Math.max(t[column],hi)}
    if(column!==-1&&lo===Infinity)throw Error('该流线没有所选标量，未生成替代值。');
    if(hi===lo){lo-=1e-8;hi+=1e-8}
    const scale=column===-1?null:{lo,hi},color=column===-1?hex:null;
    const l=new Pack(true,color,alpha,scale),v=new Pack(false,color,alpha,scale);
    const batches=[];
    for(const p of paths){
       let old=null,ring=null;
       for(let j=1;j<p.points.length;j++){
         const a=p.points[j-1],b=p.points[j],x=column===-1?0:a[column],y=column===-1?0:b[column];
         if(!Number.isFinite(x)||!Number.isFinite(y))continue;
         const A=a.slice(0,3),B=b.slice(0,3),diff=sub(B,A),n=mag(diff);
         if(n<1e-13)continue;
         if(j%32===12)l.arrow(A,B,Math.max(radius*5,n*1.6),x,y);
         else if(!tube)l.line(A,B,x,y);
         if(!tube)continue;
         const z=unit(diff),u=old&&Math.abs(dot(old,z))<.99?unit(sub(old,mul(z,dot(old,z)))):unit(cross(z,Math.abs(z[2])>.96?[0,1,0]:[0,0,1])),w=cross(z,u);
         const active=Array.from({length:6},(_,k)=>add(mul(u,radius*Math.cos(k*Math.PI/3)),mul(w,radius*Math.sin(k*Math.PI/3))));
         const left=ring||active.map(t=>add(t,A)),right=active.map(t=>add(t,B));old=u;ring=right;
         for(let k=0;k<6;k++){
            const m=(k+1)%6;
            v.tri(left[k],left[m],right[m],x,x,y);v.tri(left[k],right[m],right[k],x,y,y);
         }
         if(v.x.length>500000)batches.push(v.flush());
       }
    }
    if(v.x.length)batches.push(v.flush());if(l.x.length)batches.push(l.flush());
    return {batches,scale};
 }
 const api={seeds,vector,path2D,Pack,select,isosurface,trajectory,glColor};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDFlowGeometry=api;
})(globalThis);
