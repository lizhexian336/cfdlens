/* Independent section topology, pressure evidence, wind-tunnel pairing and oriented flux checks. */
'use strict';
(function(root){
 const M=typeof module!=='undefined'&&module.exports?require('./post-math.js'):root.PostMath;
 const {sub,plus,mul,dot,cross,unit,dist,mag,mix}=M;
 const need=(ok,why)=>{if(!ok)throw Error(why)};
 const num=Number.isFinite;
 const value=s=>{
   if(typeof s==='number'&&num(s))return s;
   const text=String(s??'').trim().replace(/[Dd]/,'e');
   need(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)&&num(+text),'缺少有限数值 · '+text.slice(0,32));
   return +text;
 };
 const near=(x,y,eps=1e-9)=>num(x)&&num(y)&&Math.abs(x-y)<=eps;
 const sum=a=>a.reduce((s,x)=>s+x,0);
 const mean=a=>a.length?sum(a)/a.length:null;
 const maxBy=(a,f)=>a.reduce((x,y)=>f(y)>f(x)?y:x);
 const minBy=(a,f)=>maxBy(a,x=>-f(x));
 const bounds=a=>[minBy(a,x=>x),maxBy(a,x=>x)];
 const median=a=>{const v=[...a].sort((a,b)=>a-b);return v.length?.5*(v[Math.floor((v.length-1)*.5)]+v[Math.floor(v.length*.5)]):null};
 function span(g,group){
   const entry=g?.groups?.[group];need(entry,'请选择机翼壁面。');
   let min=Infinity,max=-Infinity;
   for(let j=entry[1];j<entry[1]+entry[2];j++)for(const v of g.p[j]){const y=g.v[v][1];min=Math.min(min,y);max=Math.max(max,y)}
   return {min,max,half:Math.max(Math.abs(min),Math.abs(max))};
 }
 function lineAtY(a,b,y){return mix(a,b,(y-a[1])/(b[1]-a[1]))}
 function cutGeometry(g,group,y){
   need(g?.wall&&g.f?.cp&&g.groups[group]&&num(y),'需要机翼边界、原始拓扑与 Cp。');
   const [name,start,count]=g.groups[group],nodes=new Map(),segments=[],v=g.v;
   const field=M.vertexField(g,'cp');
   const id=(a,b)=>a===b?'v'+a:Math.min(a,b)+'/'+Math.max(a,b);
   const crossing=(i,a,b)=>{
     const A=v[a],B=v[b],t=(y-A[1])/(B[1]-A[1]),key=t===0?id(a,a):t===1?id(b,b):id(a,b);
     if(!nodes.has(key)){
       const u=field(i,a),w=field(i,b);
       need(num(u)&&num(w),'未核实交边端点场值。');
       nodes.set(key,{key,pos:mix(A,B,t),cp:u+(w-u)*t,edges:[]});
     }
     return nodes.get(key);
   };
   const found=new Set();
   for(let i=start;i<start+count;i++){
     const p=g.p[i],hits=new Set();let last=p.at(-1);
     if(p.every(j=>Math.abs(v[j][1]-y)<1e-13))throw Error('截面与原面共面，请稍移 Y 后复核。');
     for(const curr of p){
       if((v[last][1]<y)!==(v[curr][1]<y))hits.add(crossing(i,last,curr));
       last=curr;
     }
     if(hits.size<=1)continue;
     need(hits.size===2,'单面产生多条交线，未猜测连接顺序。');
     const [a,b]=hits;
     need(dist(a.pos,b.pos)>1e-14&&num(g.f.cp[i]),'截面存在退化交边或缺失压力。');
     const key=[a.key,b.key].sort().join(':');
     if(found.has(key))throw Error('共边重复，请稍移 Y 后重试。');
     found.add(key);
     const edge={a,b,i,extra:[]};a.edges.push(edge);b.edges.push(edge);segments.push(edge);
   }
   const graph=[...nodes.values()].filter(x=>x.edges.length);
   need(graph.length>=6&&graph.every(a=>a.edges.length===2),'没有闭合翼型，位置在翼外、边界选错或截线断开。');
   need(graph.length<=12000,'交点过多，请缩小壁面范围。');
   const ordered=[],links=[];
   let now=graph[0],prev=null;
   do{
     const edge=now.edges.find(k=>k!==prev);
     need(edge&&ordered.length<graph.length,'翼型环出现重复或非流形边。');
     ordered.push(now);links.push(edge);
     prev=edge;now=now===edge.a?edge.b:edge.a;
   }while(now!==graph[0]);
   need(ordered.length===graph.length,'选定范围存在多个独立闭环，请单独选择一个机翼分组。');
   return {ordered,links,group,name,y,g};
 }
 function bindNative(graph,t){
   // No matching by Cp. Every archived vertex must coincide with an original
   // crossing or a unique in-face diagonal of the already verified loop.
   const {g,y,ordered,links}=graph;
   need(t&&t.boundary===g.boundaries?.[graph.group]&&near(t.y,y)&&t.rows.length>=ordered.length,'表格边界、Y 或采样数与原翼面不符。');
   const eps=1e-9;
   const key=p=>Math.floor(p[0]/eps)+':'+Math.floor(p[2]/eps);
   const map=new Map();
   for(const node of ordered){
     const k=key(node.pos);
     if(!map.has(k))map.set(k,[]);
     map.get(k).push(node);
   }
   const inside=[];
   const positions=new Set();
   for(let i=0;i<t.rows.length;i++){
     const row=t.rows[i],point={pos:row.slice(0,3),cp:row[4],pressure:row[3],nativeIndex:i};
     need(!positions.has(point.pos.join(',')),'顶点表存在重复空间点。');positions.add(point.pos.join(','));
     const hits=new Set();
     for(const x of [-eps,0,eps])for(const z of [-eps,0,eps]){
       const bin=key([row[0]+x,y,row[2]+z]);
       for(const node of map.get(bin)||[])if(dist(point.pos,node.pos)<eps)hits.add(node);
     }
     need(hits.size<=1,'采样表顶点存在歧义。');
     if(!hits.size)inside.push(point);
     else{const node=[...hits][0];need(!node.saved,'同一交边命中多个原生点。');node.saved=point}
   }
   need(ordered.every(x=>x.saved)&&inside.length<=256,'存档表未覆盖原始边交点或附加点超出核查预算。');
   if(inside.length){
     const extras=new Map();
     for(const node of inside)extras.set(node,[]);
     let budget=0;
     for(const edge of links){
       const p=g.p[edge.i];
       for(let i=0;i<p.length;i++)for(let j=i+2;j<p.length;j++){
         if(i===0&&j===p.length-1)continue;
         const a=g.v[p[i]],b=g.v[p[j]];
         if((a[1]<y)===(b[1]<y))continue;
         const q=lineAtY(a,b,y);
         for(const node of inside){
           need(++budget<3000000,'原生截线内对角线匹配超出预算。');
           if(dist(node.pos,q)<eps)extras.get(node).push({edge,i,j,delta:dist(node.pos,q)});
         }
       }
     }
     for(const [node,candidates]of extras){
       need(candidates.length===1,'表内附加点不能唯一归属原面内部对角线。');
       const {edge,i,j,delta}=candidates[0];
       for(const x of edge.extra){
         const [p,q]=x.diag;
         need(!(p<i&&i<q&&q<j||i<p&&p<j&&j<q),'表内对角线互相交叉。');
       }
       node.diag=[i,j];node.delta=delta;node.face=edge.i;edge.extra.push(node);
     }
   }
   return inside;
 }
 function split(nodes,edges){
   const le=nodes.indexOf(minBy(nodes,p=>p.x)),te=nodes.indexOf(maxBy(nodes,p=>p.x));
   const chord=nodes[te].x-nodes[le].x;
   need(chord>1e-9,'弦长退化。');
   const path=dir=>{
     let j=le;const points=[nodes[j]],segments=[];
     while(j!==te){
       const k=(j+nodes.length+dir)%nodes.length;
       segments.push(edges[dir>0?j:k]);points.push(nodes[k]);j=k;
     }
     need(points.length>=3,'无法识别上下翼面。');
     const integral=sum(points.slice(1).map((v,i)=>.5*(points[i].z+v.z)*(v.x-points[i].x)));
     return {points,segments,integral};
   };
   const a=path(1),b=path(-1);
   need(Math.abs(a.integral-b.integral)>1e-10*chord*chord,'翼型环没有可识别的厚度。');
   const upper=a.integral>b.integral?a:b,lower=a.integral>b.integral?b:a;
   for(const k of [upper,lower])for(const row of [...k.points,...k.segments])row.xc=(row.x-nodes[le].x)/chord;
   return {upper,lower,le:nodes[le].x,te:nodes[te].x,chord};
 }
 function profile(g,group,y,tables=[],policy='prefer',halfSpan=null){
   const geom=cutGeometry(g,group,y),{ordered,links}=geom;
   const candidates=tables.filter(t=>t.boundary===g.boundaries?.[group]&&near(t.y,y));
   let note='',extra=[],table=null;
   if(policy!=='independent'&&candidates.length){
     try{
       need(candidates.length===1,'同一截面存在多个原生表。');
       extra=bindNative(geom,candidates[0]);table=candidates[0];
     }catch(e){note=e.message;if(policy==='native')throw e}
   }
   if(policy==='native')need(table,'该 Y 位置无可核实的原生顶点表。');
   const pts=[],segments=[];
   for(let i=0;i<ordered.length;i++){
     const u=ordered[i],v=ordered[(i+1)%ordered.length],edge=links[i];
     const p=table?u.saved:u;
     const delta=sub(v.pos,u.pos),length2=dot(delta,delta);
     const inner=table?[...edge.extra].sort((a,b)=>dot(sub(a.pos,b.pos),delta)):[];
     const sequence=[p,...inner,table?v.saved:v];
     let last=-1;
     for(let n=0;n<sequence.length-1;n++){
       const t=sequence[n],f=dot(sub(t.pos,u.pos),delta)/length2;
       need(f>last&&f>=-1e-7&&f<1+1e-7,'原生表内部交点的先后关系不可靠。');last=f;
       const xyz=mix(t.pos,sequence[n+1].pos,.5);
       pts.push({x:t.pos[0],z:t.pos[2],cp:t.cp,nativeIndex:t.nativeIndex,diagonal:t.diag||null,face:g.ids[edge.i]});
       segments.push({x:xyz[0],z:xyz[2],cp:g.f.cp[edge.i],face:g.ids[edge.i],index:edge.i});
     }
   }
   const {upper,lower,le,te,chord}=split(pts,segments);
   const spanInfo=span(g,group),semi=halfSpan??spanInfo.half;
   need(num(semi)&&semi>0&&Math.abs(y)<=semi+1e-9,'半展长必须大于零，且覆盖当前截面。');
   return {group,boundary:geom.name,y,le,te,chord,halfSpan:semi,eta:Math.abs(y)/semi,halfSource:halfSpan==null?'geometry':'user',
      upper,lower,points:pts,segments,pointCount:pts.length,edgeCount:ordered.length,
      diagonalCount:extra.length,diagonals:extra.map(x=>({face:x.face,position:x.pos,delta:x.delta})),
      source:table?'saved_vertex_table':'derived_from_face_edges',table:table?.table??null,note};
 }
 function interpolate(samples,x,maxGap=.15){
   if(!num(x)||x<0||x>1)return null;
   const hits=[];
   for(let j=0;j<samples.length;j++){
     const s=samples[j];if(near(s.xc,x,1e-11)){hits.push(s.cp);continue}
     if(!j)continue;
     const a=samples[j-1];
     if(near(a.xc,x,1e-11)||(a.xc-x)*(s.xc-x)>=0)continue;
     if(Math.abs(s.xc-a.xc)>maxGap||a.discontinuity||s.discontinuity)continue;
     hits.push(a.cp+(x-a.xc)/(s.xc-a.xc)*(s.cp-a.cp));
   }
   if(!hits.length||hits.some(v=>!num(v)||!near(v,hits[0],1e-9)))return null;
   return hits[0];
 }
 function measures(rows){
   const eligible=rows.filter(t=>num(t.e));
   if(!eligible.length)return {n:0,total:rows.length,mae:null,rmse:null,max:null,bias:null,worst:null};
   const worst=maxBy(eligible,t=>Math.abs(t.e));
   return {n:eligible.length,total:rows.length,mae:mean(eligible.map(t=>Math.abs(t.e))),
           rmse:Math.sqrt(mean(eligible.map(t=>t.e*t.e))),max:Math.abs(worst.e),bias:mean(eligible.map(t=>t.e)),worst};
 }
 function compare(profile,taps,kind='points',maxGap=.15){
   const rows=taps.map(t=>{
     const cp=interpolate(profile[t.side][kind],t.x,maxGap);
     return {...t,calculated:cp,localX:profile.le+t.x*profile.chord,stationY:profile.y,e:num(cp)?cp-t.cp:null};
   });
   const summary=measures(rows);
   return {rows,summary,upper:measures(rows.filter(t=>t.side==='upper')),lower:measures(rows.filter(t=>t.side==='lower'))};
 }
 // Multi-point pressure recovery, cross-checked against the sonic pressure
 // threshold for an isentropic outer flow. This does not identify a shock.
 function candidates(p,refs,options={}){
   const {minRise=.14,width=.07,from=.08,to=.92}=options;
   need(num(minRise)&&minRise>0&&num(width)&&width>.005&&width<.3&&from>=0&&from<to&&to<=1,'候选窗口设置无效。');
   const out=[],q=refs.q,gamma=refs.gamma;
   const crit=refs.pt_infty>0&&q>0&&refs.P>0&&gamma>1?(refs.pt_infty*(2/(gamma+1))**(gamma/(gamma-1))-refs.P)/q:null;
   for(const side of ['upper','lower']){
     const nodes=p[side].points,proposals=[];
     for(let j=1;j<nodes.length;j++){
       const a=nodes[j-1],b=nodes[j],x=(a.xc+b.xc)*.5;
       if(x<from||x>to||b.xc<=a.xc||b.cp<=a.cp)continue;
       const up=nodes.filter(k=>k.xc>=x-width&&k.xc<x);
       const down=nodes.filter(k=>k.xc>x&&k.xc<=x+width);
       if(up.length<2||down.length<2)continue;
       const before=median(up.map(t=>t.cp)),after=median(down.map(t=>t.cp)),rise=after-before;
       if(rise<minRise)continue;
       const tr=before+.5*rise;
       if(!(a.cp<=tr&&b.cp>=tr))continue;
       const loc=a.xc+(b.xc-a.xc)*(tr-a.cp)/(b.cp-a.cp);
       if(num(crit)&&before>crit)continue;
       proposals.push({side,x:loc,lo:a.xc,hi:b.xc,before,after,rise,crit,support:[up.length,down.length],
        sonic:num(crit)&&before<=crit&&after>=crit,definition:'pressure_rise_only',confirmed:false});
     }
     for(const t of proposals.sort((a,b)=>b.rise-a.rise)){
       if(!out.some(u=>u.side===t.side&&Math.abs(u.x-t.x)<width*1.5))out.push(t);
     }
   }
   return out;
 }
 function csvLine(s){
   const row=[];let quoted=false,cell='';
   for(let i=0;i<s.length;i++){
     const t=s[i];
     if(t==='"'){
       if(quoted&&s[i+1]==='"'){cell+='"';i++}
       else quoted=!quoted;
     }else if(!quoted&&(t===','||t==='\t'||t===';')){row.push(cell.trim());cell=''}
     else cell+=t;
   }
   need(!quoted,'CSV 引号不配对。');row.push(cell.trim());
   return row;
 }
 const stationKey=(a,i)=>a==null||!String(a).trim()?String(i+1).padStart(2,'0'):
   (/^\d+$/.test(String(a))?String(a).padStart(2,'0'):String(a).slice(0,50));
 function tunnel(text,config={}){
   need(typeof text==='string'&&text.length>0&&text.length<=5*1024*1024,'请选择 5 MiB 以内的原始测点文件。');
   let lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
   const stations=[],rows=[];
   const notes=[],sign=config.mirror===false?1:-1;
   let meta={};
   function validate(t){
     need(num(t.cp)&&Math.abs(t.cp)<1e4&&num(t.x)&&t.x>=0&&t.x<=1&&['upper','lower'].includes(t.side),
        '无效的测孔、x/c 或翼面标识。');
     need(rows.length<40000,'测孔行数超限。');
     rows.push(t);
   }
   if(/^TITLE\s*=/i.test(lines[0])&&/^VARIABLES/i.test(lines[1]||'')){
     const heads=[...lines[1].matchAll(/"([^"]*)"/g)].map(q=>q[1].toLowerCase());
     need(heads.length===10&&heads[1]==='y'&&heads[6]==='-cp'&&heads[9]==='x/c','官方数据列定义不符，未转换符号。');
     meta={source:'zone',heading:lines[0].slice(0,256),conversion:'Cp = −column 7',mirror:sign===-1};
     for(const [k,re]of Object.entries({mach:/\bMach\s+([-+.0-9]+)/i,alpha:/Incidence\s+([-+.0-9]+)/i,cl:/\bCL\s+([-+.0-9]+)/i})){
       const m=lines[0].match(re);if(m)meta[k]=value(m[1]);
     }
     meta.excludedZones=[];meta.excludedCount=0;let pos=2;
     while(pos<lines.length){
       const head=lines[pos++],match=head.match(/^ZONE\s+.*?\bI\s*=\s*(\d+)\b/i);
       need(match&&stations.length<96,'测孔分区头或数据行数不一致。');
       const count=Number(match[1]);need(count>=2&&count<=4000&&pos+count<=lines.length,'分区测点数量无效。');
       const pts=lines.slice(pos,pos+count).map(line=>line.split(/\s+/).map(value));pos+=count;
       if(/\b(?:nacelle|pylone?|fuselage)\b/i.test(head)){
          need(pts.every(a=>a.length===10),'附加分区的原始列数不符');
          meta.excludedZones.push({heading:head.slice(0,180),count});meta.excludedCount+=count;continue;
       }
       const y=pts[0][1]*sign,key=stationKey(head.match(/\bsection\s+(\d+)/i)?.[1],stations.length);
       need(pts.every(p=>p.length===10&&near(p[1]*sign,y,1e-6)),'测孔行列或展向位置不一致。');
       const peak=pts.indexOf(maxBy(pts,p=>p[9]));
       const descending=peak===0;
       need(pts.every((p,i)=>!i||(i<=peak?p[9]>=pts[i-1][9]:p[9]<=pts[i-1][9])),'无法依据测孔顺序确认上下翼面。');
       const st={key,y,taps:[],label:head.slice(0,125)};
       stations.push(st);
       pts.forEach((p,j)=>{
         const t={station:key,y,x:p[9],cp:-p[6],side:descending||j>peak?'upper':'lower',tap:j+1,minusCp:p[6],sourceX:p[0],sourceY:p[1]};
         validate(t);st.taps.push(t);
       });
     }
     if(meta.excludedCount)notes.push('非翼面分区单列，未配对 '+meta.excludedCount+' 孔');
   }else{
     const norm=k=>k.toLowerCase().replace(/^[\s"]+|[\s"]+$/g,'').replaceAll(' ','').replace('−','-');
     if(!lines[0].includes(',')){
        const delimiter=lines[0].includes('\t')?/\t+/:lines[0].includes(';')?/;/:/\s+/;
        lines=lines.map(v=>v.split(delimiter).join(','));
     }
     if(config.header?.trim()){
        const override=csvLine(config.header);
        need(override.length===csvLine(lines[0]).length,'手动表头列数不符');
        lines[0]=config.header;
     }
     const heads=csvLine(lines[0]).map(norm);
     need(heads.length===new Set(heads).size&&heads.length<=96,'CSV 表头重复或列数超限。');
     const col=(...keys)=>heads.findIndex(k=>keys.includes(k));
     const x=col('x/c','x_over_c','x_c','xc','无量纲弦向坐标');
     const cp=col('cp','cp_exp','cpexp','压力系数'),minus=col('minus_cp','-cp','negative_cp');
     const id=col('station','section','测站','截面'),side=col('branch','side','surface','翼面');
     const yi=col('y_cfd_m','y_m','y','展向位置'),tap=col('tap','id','孔号');
     need(x>=0&&(cp>=0||minus>=0),'需要 x/c、Cp 或 −Cp 列。');
     const groups=new Map();
     for(let i=1;i<lines.length;i++){
       const p=csvLine(lines[i]);need(p.length===heads.length,'第 '+(i+1)+' 行列数不一致。');
       const y=yi>=0?value(p[yi]):null;
       const key=stationKey(id>=0?p[id]:y==null?config.singleKey:String(y),0);
       const sideTxt=norm(side>=0?p[side]:config.side||'');
       const branch=['u','upper','上','上翼面','上表面'].includes(sideTxt)?'upper':['l','lower','下','下翼面','下表面'].includes(sideTxt)?'lower':'';
       need(branch,'CSV 需要 upper/lower 或上翼面/下翼面标识。');
       const c=cp>=0?value(p[cp]):-value(p[minus]);
       if(minus>=0)need(near(c,-value(p[minus]),1e-8),'Cp 与 −Cp 符号冲突。');
       const row={station:key,y,x:value(p[x]),cp:c,side:branch,tap:tap>=0?p[tap].slice(0,45):i};
       if(!groups.has(key))groups.set(key,{key,y,taps:[]});
       const st=groups.get(key);
       need(st.y===y&&groups.size<=96,'同一测站对应多个 Y 坐标或数量超限。');
       validate(row);st.taps.push(row);
     }
     stations.push(...groups.values());
     meta={source:'csv',conversion:cp>=0?'Cp':'Cp = −(−Cp)'};
   }
   need(stations.length&&rows.length&&new Set(stations.map(s=>s.key)).size===stations.length,'没有可用测站或测站编号重复。');
   for(const st of stations){
     const seen=new Set();
     for(const t of st.taps){need(!seen.has(t.tap),'同一测站孔号重复。');seen.add(t.tap)}
     const branches=new Set(st.taps.map(r=>r.side));
     if(branches.size===1)notes.push(st.key+' · '+(branches.has('upper')?'只有上翼面测孔':'只有下翼面测孔'));
   }
   return {meta,rows,stations,notes};
 }
 function stationLookup(tunnel,y,key){
   if(!tunnel)return [];
   const match=tunnel.stations.filter(s=>s.y!=null?Math.abs(s.y-y)<=1e-7:s.key===key);
   need(match.length<=1,'存在多个匹配测站，不能自动合并。');
   return match[0]?.taps||[];
 }
 function components(g,where){
   const mark=new Map(),leader=new Map(),scale=g.v.length+1;
   function root(i){let p=i;while(leader.get(p)!==p)p=leader.get(p);while(i!==p){const t=leader.get(i);leader.set(i,p);i=t}return p}
   for(let i=0;i<g.p.length;i++){
     if(!where(i))continue;
     leader.set(i,i);const f=g.p[i];let j=f.at(-1);
     for(const k of f){
       const key=Math.min(k,j)*scale+Math.max(k,j);
       if(mark.has(key)){const q=mark.get(key),u=root(q),v=root(i);if(u!==v)leader.set(v,u)}
       else mark.set(key,i);j=k;
     }
   }
   const regions=new Map();
   for(const i of leader.keys()){
     const r=root(i);if(!regions.has(r))regions.set(r,[]);regions.get(r).push(i);
   }
   return [...regions.values()].map(indices=>({indices,count:indices.length,area:sum(indices.map(i=>M.weight(g,i)))})).sort((a,b)=>b.area-a.area);
 }
 function separation(g,group=null,limit=0){
   need(g?.wall&&g.f.cf&&g.extra?.forceVerified,'尚无经积分复核的带符号流向 Cf。');
   need(num(limit),'摩擦阈值必须为有限值。');
   const match=i=>group==null||M.prepare(g).groups[i]===group;
   const neg=i=>match(i)&&num(g.f.cf[i])&&g.f.cf[i]<limit;
   const regions=components(g,neg);
   let total=0,ignored=0,n=0;
   for(let i=0;i<g.p.length;i++)if(match(i)){
     if(!num(g.f.cf[i])||!(M.weight(g,i)>0)){ignored++;continue}
     total+=M.weight(g,i);n++;
   }
   for(const r of regions){
     const j=minBy(r.indices,i=>g.f.cf[i]);
     Object.assign(r,{peak:g.f.cf[j],id:g.ids[j],index:j,center:M.center(g,j)});
   }
   const area=sum(regions.map(t=>t.area));
   return {limit,n,ignored,count:sum(regions.map(t=>t.count)),area,total,fraction:total?area/total:null,regions,diagnosticOnly:true};
 }
 function flux(g,direction=1,reference=null){
   need(g&&!g.wall&&!g.lazy&&Array.isArray(g.pieceAreas)&&g.pieceAreas.length===g.p.length,
     '需要保存了真实片段面积的体网格截面。');
   need((direction===1||direction===-1)&&near(mag(g.normal),1,1e-8),'截面正向未确认。');
   const n=mul(g.normal,direction),d=g.f;
   need(['density','u','v','w'].every(k=>d[k]?.length===g.p.length),'需要密度和三个速度分量。');
   const vp=[],signed=[],forward=[],back=[],reverse=[],areas=[],speed=[],centers=[];
   const ids=new Set();
   for(let i=0;i<g.p.length;i++){
     const a=g.pieceAreas[i],rho=d.density[i],v=[d.u[i],d.v[i],d.w[i]];
     need(num(a)&&a>0&&num(rho)&&rho>0&&v.every(num),'面积、密度或速度有缺失，终止整截面计算。');
     const p=g.p[i];
     let twice=0;
     for(let j=2;j<p.length;j++){
       const o=g.v[p[0]],b=g.v[p[j-1]],c=g.v[p[j]];
       twice+=(b[0]-o[0])*(c[1]-o[1])-(b[1]-o[1])*(c[0]-o[0]);
     }
     need(Math.abs(.5*Math.abs(twice)-a)<=Math.max(1e-18,a*1e-6),'原拓扑投影面积与封存片段不一致。');
     const vel=dot(v,n),m=rho*vel*a;
     vp.push(vel);signed.push(m);forward.push(Math.max(m,0));back.push(Math.max(-m,0));
     reverse.push(vel<0?1:0);areas.push(a);speed.push(mag(v));ids.add(g.ids[i]);
   }
   const net=sum(signed),positive=sum(forward),negative=sum(back),area=sum(areas);
   const avg=(data,weight,den)=>den>0&&data?.length===weight.length&&data.every(num)?sum(data.map((v,i)=>v*weight[i]))/den:null;
   const stats={};
   for(const [key,values]of Object.entries({vn:vp,speed,pt:d.pt,tt:d.tt,p_abs:d.p_abs,
       temperature:d.temperature,density:d.density,mach:d.mach,u:d.u,v:d.v,w:d.w})){
      const a=avg(values,areas,area),f=avg(values,forward,positive),b=avg(values,back,negative);
      let uniformity=null,rms=null;
      if(a!=null){
        const delta=values.map(v=>v-a);
        rms=Math.sqrt(avg(delta.map(x=>x*x),areas,area));
        if(Math.abs(a)>1e-15)uniformity=1-avg(delta.map(Math.abs),areas,area)/(2*Math.abs(a));
      }
      stats[key]={area:a,forward:f,reverse:b,uniformity,rms};
   }
   const reverseArea=sum(areas.map((a,i)=>reverse[i]*a));
   const regions=components(g,i=>!!reverse[i]);
   const ref=num(reference)&&reference>0?reference:null;
   const pt=stats.pt.forward;
   return {normal:n,area,net,positive,negative,reverseArea,reverseAreaFraction:reverseArea/area,
     reverseFlowRatio:negative+positive?negative/(negative+positive):null,pieces:areas.length,cells:ids.size,
     missing:g.excluded||0,segments:regions,stats,reference:ref,referenceLoss:ref&&pt!=null?ref-pt:null,
     recovery:ref&&pt!=null?pt/ref:null,values:{vn:vp,massflow:signed,reverse},areas};
 }
 // Sidecar contract for values from an independently identified STAR export.
 // No nearest-neighbour join and no trust in file paths or row order.
 const columns=['source_sha256','step','region_id','location','cell_id','boundary_id','face_offset','field','unit','value'];
 const imports={cp:'1',pressure:'Pa',p_abs:'Pa',tt:'K',pt:'Pa',temperature:'K',density:'kg/m³',mach:'1',yplus:'1',
   tau_x:'Pa',tau_y:'Pa',tau_z:'Pa',shear:'Pa',cf:'1',grad_p:'Pa/m',grad_rho:'kg/m⁴',vort:'s⁻¹',qcriterion:'s⁻²',
   tke:'m²/s²',omega:'s⁻¹',entropy:'J/(kg·K)',mu_t:'Pa·s',mu_ratio:'1',pt_gauge:'Pa',dynamic:'Pa',grad_v:'s⁻¹',delta_s:'J/(kg·K)',
   skew_angle:'°',face_validity:'1',volume_change:'1',elongation:'1',signed_volume:'m³',cell_quality:'1'};
 function sourceKeys(g){
   need(g&&!g.lazy&&/^[a-f0-9]{64}$/.test(g.source)&&Number.isSafeInteger(g.step)&&Number.isSafeInteger(g.regionId),'需先选中一份有存档摘要、区域和保存步的原始场。');
   const keys=new Map(),ids=[];
   if(g.wall){
     need(g.extra?.groups&&g.kind,'缺少壁面的边界存储偏移。');
     for(const b of g.extra.groups)for(let i=0;i<b.count;i++){
       const key=b.boundary+'/'+i;
       need(!keys.has(key),'壁面键重复。');
       keys.set(key,['',b.boundary,i]);ids.push(key);
     }
   }else{
     need(g.kind==='volume_storage_zero_based','本截面不是原始体网格零基存储序号。');
     for(const id of g.ids){keys.set(String(id),[id,'','']);ids.push(String(id))}
   }
   need(keys.size>0&&ids.length===g.p.length,'原始场索引不完整。');
   return {keys,ids};
 }
 function sidecarTemplate(g,key){
   const {keys}=sourceKeys(g);
   need(Object.hasOwn(imports,key),'未识别的物理量。');
   return [columns,...[...keys.values()].map(tuple=>[g.source,g.step,g.regionId,g.wall?'wall':'cell',...tuple,key,imports[key],''])];
 }
 function sidecar(g,raw){
   need(typeof raw==='string'&&raw.length>0&&raw.length<=20*1024*1024,'原生场 CSV 超出 20 MiB 上限。');
   const {keys,ids}=sourceKeys(g);
   const rows=raw.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
   const head=csvLine(rows.shift());
   need(head.length===columns.length&&columns.every(x=>head.includes(x)),'请使用当前字段模板，不允许按行号猜测映射。');
   need(rows.length===keys.size,'原始样本数量不匹配，请核对选择的截面和覆盖范围。');
   const order=columns.map(x=>head.indexOf(x));
   const map=new Map();let code;
   for(const line of rows){
     const entries=csvLine(line);
     need(entries.length===columns.length,'原生场 CSV 的列数不一致。');
     const [source,step,region,place,cell,patch,offset,field,unit,token]=order.map(i=>entries[i]);
     need(source===g.source&&step===String(g.step)&&region===String(g.regionId)&&place===(g.wall?'wall':'cell'),'原件摘要、保存步、区域或位置不同。');
     need(g.wall?!cell&&patch&&offset:cell&&!patch&&!offset,'面与单元索引不能混用。');
     const id=g.wall?patch+'/'+offset:cell;
     need(keys.has(id)&&!map.has(id),'出现重复或未知的原始实体键。');
     need(Object.hasOwn(imports,field)&&(!code||code===field)&&unit===imports[field],'仅接受一个受支持的字段和定义明确的 SI 单位。');
     code=field;const x=value(token);
     need(Math.abs(x)<1e40,'物理量超出显示范围。');
     if(['face_validity','volume_change'].includes(field))need(x>=0&&x<=1,'比值越界。');
     if(['face_validity','skew_angle','cell_quality','elongation','volume_change','signed_volume'].includes(field))need(!g.wall,'只可导入实际单元值。');
     if(['grad_p','grad_rho','shear','vort','mach','yplus','dynamic','tke','grad_v','skew_angle','elongation'].includes(field))need(x>=0,'模值、马赫数和 Y⁺ 不能为负。');
     if(['temperature','tt','pt','p_abs','density'].includes(field))need(x>0,'绝对温度、绝对压力和密度必须为正。');
     map.set(id,x);
   }
   const values=ids.map(id=>map.get(id)),base=g.f[code],errors=[],seen=new Set();
   for(let i=0;i<ids.length;i++)if(!seen.has(ids[i])&&num(base?.[i])){
     seen.add(ids[i]);errors.push({e:values[i]-base[i],id:ids[i]});
   }
   if(code==='cell_quality')need(!g.wall&&values.every(x=>x>=0&&x<=1),'CellQuality 使用 [0,1] 的原体单元数值，不能映射到壁面。');
   return {key:code,count:keys.size,values,errors:measures(errors)};
 }
 const api={profile,cutGeometry,span,tunnel,compare,interpolate,measures,candidates,stationLookup,flux,separation,components,
    imports,sidecarTemplate,sidecar,sourceKeys};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDAeroCore=api;
})(globalThis);
