"""Additional CFDLens fields. The saved wall polygons and cut payloads remain immutable."""
from __future__ import annotations
import base64
import hashlib
import math
import json
from pathlib import Path
import struct
import time
import zlib
from model import sha
from adapters import plane_codec
from adapters.component_loads import Arrays
from adapters.star_archive import Archive, number, integer
from adapters.monitor_links import require, cross, boundary_kind
import native_stencil as stencil
import flight_fields

SCHEMA='CFDLens.PostFields/1'
MIB=1024**2
ERRORS=(ArithmeticError,ValueError,RuntimeError,IndexError,KeyError,TypeError,MemoryError,EOFError,OSError,zlib.error)


def identity(d):
    """Use native report scales for normalization and static free-stream pressure for Cp."""
    m=d.get('monitor_review') or {}
    controls=d.get('mesh_controls') or {}
    source=d.get('desktop_source')
    v=controls['values'] if controls.get('source')==source else {}
    out={}
    for k,u in (('P','Pa'),('Pg','Pa'),('Pref','Pa'),('T','K'),('R','J/(kg·K)'),('gamma','1'),
                ('mu','Pa·s'),('L','m'),('Ma','1')):
        x=v.get(k) or {}
        if x.get('unit')==u and number(x.get('value')):out[k]=x['value']
    flight_fields.gas_reference(v,out)
    qualified=m.get('source')==source and m.get('state')=='paired'
    if qualified:
        roles={x['role']:x for x in m['inventory'] if x.get('status')=='paired'}
        f=roles['cl']['reference_values']
        out.update(direction=m['flow']['direction'],rho=f['density_kg_m3'],speed=f['velocity_m_s'],
                   area=f['area_m2'],force_pressure=f['pressure_Pa'],scale='report',reference_report=roles['cl']['report'])
    else:
        ar=d.get('aero_review')or{}
        if ar.get('source')==source and number(ar.get('rho'))and number(ar.get('speed')):
            out.update(rho=ar['rho'],speed=ar['speed'],scale='external_review')
    if out.get('rho',0)>0 and out.get('speed',0)>0:
        out['q']=.5*out['rho']*out['speed']**2
    if 'L' in out and 'q'in out and out.get('mu',0)>0:
        out['Re']=out['rho']*out['speed']*out['L']/out['mu']
    if 'direction' in out:
        x,y,z=out['direction']
        if abs(y)<1e-10:out['flow_angle_xz']=math.degrees(math.atan2(z,x))
    if out.get('cp_gas',0)>0 and out.get('T',0)>0 and out.get('gamma',0)>1 and out.get('R',0)>0 and out.get('Ma',-1)>=0:
        out['gas_speed']=out['Ma']*math.sqrt(out['gamma']*out['R']*out['T'])
        if 'P' in out and out['P']>0:
            out['pt_infty']=out['P']*(1+(out['gamma']-1)*.5*out['Ma']**2)**(out['gamma']/(out['gamma']-1))
    return out


def dot(x,y):
    return math.fsum(a*b for a,b in zip(x,y))


def minus(x,y):
    return (x[0]-y[0],x[1]-y[1],x[2]-y[2])


def face_metrics(vertices,loop):
    # The vector area of the closed original loop does not depend on the
    # diagonal chosen for display. Never integrate the rendering triangles.
    pts=[vertices[j]for j in loop]
    n=len(pts)
    require(n>=3 and len(set(loop))==n,'不完整的原面顶点环。')
    o=[math.fsum(p[k]for p in pts)/n for k in range(3)]
    prev=minus(pts[-1],o)
    vector=[0.,0.,0.]
    bias=[0.,0.,0.]
    denom=0.
    for p in pts:
        nxt=minus(p,o)
        q=cross(prev,nxt)
        weight=math.hypot(*q)
        denom+=weight
        for k in range(3):
            vector[k]+=q[k]*.5
            bias[k]+=weight*(prev[k]+nxt[k])
        prev=nxt
    area=math.hypot(*vector)
    require(math.isfinite(area)and area>1e-30 and denom>0,'面积向量退化。')
    normal=[x/area for x in vector]
    center=[x+bias[k]/(3*denom)for k,x in enumerate(o)]
    return area,normal,center,denom/(area*2)-1


def native_rows(a,s):
    """Join by registered FvBoundary, storage group, original face offset and vertex loop."""
    fv=s['fv_region_id']
    require(a.link(fv,'Region')==s['region_id'] and a.rec(fv).get('is3D') is True,'壁面区域不一致。')
    cell_count=a.rec(fv)['CellCount']
    store=Arrays(a,None)
    plan=store.coordinates(fv)
    slots=stencil.star._Slots(a)
    vpart=slots.partitions(a.link(fv,'vertices'),a.rec(fv)['VertexCount'])
    cpart=slots.partitions(a.link(fv,'cells'),cell_count,vpart.n)
    require(vpart.n==plan['partitions']and cpart.total==cell_count,'邻接体单元归属无效。')
    ng=s['vertex_ids']
    for j in sorted(range(len(ng)),key=ng.__getitem__):
        require(0<=ng[j]<store.vertices and list(store.vertex(ng[j]))==s['vertices'][j],'原面坐标不一致。')
    owners=[]
    shear=[]
    sources=[]
    for g in s['groups']:
        b,fv_b,group=g['boundary_id'],g['fv_boundary_id'],g['group_id']
        n=g['count']
        require(a.link(fv_b,'Parent')==fv and a.link(fv_b,'Boundary')==b and
                boundary_kind(a,b)=='WallBoundary' and a.link(fv_b,'faces')==group and
                n==a.rec(fv_b)['FaceCount'] and len(owners)==g['start'],'壁面分组与原始存储不一致。')
        l,h=store.partition(group,vpart.n)
        require(l==h and sum(h)==n,'面分区记录不符。')
        raw=store.storage(group,'VertexList','ListStorage<Unsigned4>',n)
        widths=store.read(raw['countKey'],'I',n)
        require(sum(widths)==raw['listSize'],'顶点索引长度不符。')
        links=store.read(raw['listKey'],'I',raw['listSize'])
        if vpart.n>1:
            first=base=0
            for rank,size in enumerate(h):
                stop=first+size;end=base+sum(widths[first:stop])
                links[base:end]=vpart.remap(rank,links[base:end]);first=stop;base=end
            require(base==len(links)and first==n,'分区顶点数量错误')
        offset=0
        for j,width in enumerate(widths):
            face=s['faces'][g['start']+j]
            require(len(face)==width and all(ng[k]==links[offset+t]for t,k in enumerate(face)),
                    '壁面原始顶点或绕序不一致。')
            offset+=width
        pr=store.storage(group,'Pressure','SimpleStorage<Float8>',n)
        pv=store.read(pr['dataKey'],'d',n)
        require(all(x==s['fields']['pressure']['values'][g['start']+j]for j,x in enumerate(pv)), '壁面表压未一一对应。')
        ix=store.storage(group,'FaceCellIndex','SimpleStorage<Vector<2,Unsigned4>>',n)
        adjacent=store.read(ix['dataKey'],'I',n*2)
        require(not any(adjacent[1::2])and max(adjacent[::2])<cell_count,'壁面相邻体单元序号无效。')
        first=0
        for rank,size in enumerate(h):
            owners.extend(cpart.remap(rank,adjacent[2*first:2*(first+size):2]))
            first+=size
        mapping=a.rec(group)['map']
        if 'WallShear' in mapping:
            tx=store.storage(group,'WallShear','SimpleStorage<Vector<3,Float8>>',n)
            shear.extend(store.read(tx['dataKey'],'d',3*n))
        sources.append(dict(name=g['name'],boundary=int(b),fv=int(fv_b),group=int(group),start=g['start'],
            count=n,arrays={k:int(mapping[k])for k in ('VertexList','Pressure','WallShear','FaceCellIndex','Ustar')if k in mapping}))
    require(len(owners)==s['face_count'],'未覆盖全部壁面。')
    if len(shear)!=len(owners)*3 or not all(map(math.isfinite,shear)):shear=None
    return owners,shear,sources


def pressure_fields(s,r,fields):
    p=s['fields'].get('pressure',{}).get('values')
    if p and 'Pg' in r and 'q' in r:
        fields['cp']=[(x-r['Pg'])/r['q'] for x in p]
    if p and 'Pref' in r:
        abs_p=[x+r['Pref'] for x in p]
        if min(abs_p)>0:fields['p_abs']=abs_p


def wall(a,d,s,refs):
    require(s['sha256']==d['desktop_source'] and s['step']==a.rec(a.ids('SimulationIterator')[0])['CurrentIteration'],
            '保存步或原档摘要不一致。')
    require(s.get('coordinate_unit')=='m'and s.get('interpolated') is False,'壁面坐标单位或场来源不符。')
    owners,force,groups=native_rows(a,s)
    fields={}
    pressure_fields(s,refs,fields)
    audit=d.get('monitor_review')or{}
    roles={r['role']:r for r in audit.get('inventory',[])if r.get('status')=='paired'}
    confirmed=(audit.get('state')=='paired' and audit.get('source')==d['desktop_source'] and
               audit['step']==s['step'] and set(roles['cl']['selected'])=={g['boundary']for g in groups})
    n=len(s['faces'])
    area=[];normals=[];centers=[];maxwarp=0;degenerate=[]
    for j,face in enumerate(s['faces']):
        try:
            ar,norm,ctr,warp=face_metrics(s['vertices'],face)
            maxwarp=max(maxwarp,warp)
        except (ValueError,ArithmeticError):
            degenerate.append(j)
            ar=norm=ctr=None
        area.append(ar);normals.append(norm);centers.append(ctr)
    info=dict(schema='CFDLens.WallMap/1',source=s['sha256'],step=s['step'],region=s['region_id'],fv=s['fv_region_id'],
            count=n,mode=s['face_id_kind'],groups=groups,areas=area,normals=normals,centers=centers,owners=owners,
            area=sum(x for x in area if x is not None),warp=maxwarp,invalid=degenerate,fields=fields,
            surface_hash=d['surface']['content_sha256'],integrals={},checks=[],forceVerified=False)
    if degenerate or force is None or not confirmed:
        info['forceReason']=('部分原面面积向量退化。' if degenerate else '没有完整的 WallShear，或未核实同范围、同一步的总体力报告。')
        return info
    p=s['fields']['pressure']['values']
    q=refs['q'];scale=q*refs['area']
    fields_t={k:[]for k in ('tau_x','tau_y','tau_z','shear','cf','lift_density','drag_density')}
    loads={k:[]for k in ('cl','cd','cdp','cdf','cm')}
    moment=roles.get('cm',{}).get('reference_values',{})
    length=moment.get('radius_m')
    for j,A in enumerate(area):
        tau=[-force[3*j+k]/A for k in range(3)]
        traction=[(p[j]-refs['force_pressure'])*normals[j][k]+tau[k] for k in range(3)]
        for k,x in zip(('tau_x','tau_y','tau_z'),tau):fields_t[k].append(x)
        fields_t['shear'].append(math.hypot(*tau))
        fields_t['cf'].append(dot(tau,refs['direction'])/q)
        for k,fk in (('cl','lift_density'),('cd','drag_density')):
            value=dot(traction,roles[k]['axis'])
            fields_t[fk].append(value)
            loads[k].append(value*A)
        loads['cdp'].append((p[j]-refs['force_pressure'])*dot(normals[j],roles['cd']['axis'])*A)
        loads['cdf'].append(dot(tau,roles['cd']['axis'])*A)
        if length:
            arm=minus(centers[j],moment['origin_m'])
            loads['cm'].append(dot(cross(arm,traction),roles['cm']['axis'])*A/length)
    for k,arr in loads.items():
        if not arr:continue
        calculated=math.fsum(arr)/scale
        info['integrals'][k]=calculated
        if k in roles:
            old=roles[k]['last']
            delta=abs(old-calculated)
            info['checks'].append(dict(key=k,report=roles[k]['report'],native=old,recomputed=calculated,
                    absError=delta,tolerance=1e-7,passed=delta<=1e-7))
    info['forceVerified']=all(any(t['key']==k and t['passed'] for t in info['checks'])for k in ('cl','cd','cdf','cdp'))
    if info['forceVerified']:
        fields.update(fields_t)
    else:
        info['forceReason']='总升力、总阻力及压差和摩擦分量未全部在同一参考量下通过原面积分核对。'
    return info


def plane_bytes(d):
    f=d['volume_frame']
    r=f['receipt']
    n=r['plane_bytes']
    t=r['skin_bytes']
    require(integer(n)and n>0 and integer(t) and n+t<=70*MIB,'截面大小超限。')
    payload=base64.b64decode(d['volume_frame_blob'],validate=True)
    require(hashlib.sha256(payload).hexdigest()==f['packed_sha256'],'截面压缩包校验失败。')
    z=zlib.decompressobj()
    raw=z.decompress(payload,n+t+1)
    require(z.eof and not z.unused_data and len(raw)==n+t and hashlib.sha256(raw[:n]).hexdigest()==r['plane_sha256'],
            '截面内容摘要不符。')
    if t:require(hashlib.sha256(raw[n:]).hexdigest()==r['skin_sha256'],'截面外壳内容摘要不符。')
    return raw[:n]


def gas_fields(g,r,fields):
    pressure_fields(g,r,fields)
    v=g['fields']
    gamma=r.get('gamma')
    if not (r.get('cp_gas',0)>0 and gamma and 1<gamma<=2 and r.get('R',0)>0 and 'mach'in v and 'temperature'in v):return
    temp=v['temperature']['values']
    ma=v['mach']['values']
    if len(ma)!=len(temp) or not all(number(x) and x>0 for x in temp) or not all(number(x)and x>=0 for x in ma):return
    ratios=[1+0.5*(gamma-1)*x*x for x in ma]
    fields['tt']=[x*y for x,y in zip(temp,ratios)]
    p=fields.get('p_abs',v.get('p_abs',{}).get('values'))
    if p and len(p)==len(ma) and min(p)>0:
        fields['pt']=[x*f**(gamma/(gamma-1)) for x,f in zip(p,ratios)]


def packet(blob):
    raw=json.dumps(blob,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode('utf8')
    require(len(raw)<=32*MIB,'单个后处理数据包超过 32 MiB。')
    return dict(encoding='zlib+base64',sha256=hashlib.sha256(raw).hexdigest(),bytes=len(raw),
                data=base64.b64encode(zlib.compress(raw,2)).decode('ascii'))


def section(g,d,ref):
    rc=d['volume_frame']['receipt']
    require(g['sha256']==rc['source']==d['desktop_source'] and rc['step']==g['step']and
            g['selection']==rc['selection'] and g['cell_id_kind']=='volume_storage_zero_based'and
            g['coordinate_unit']=='m'and g.get('interpolated') is False,'截面与原始体网格未建立可靠对应。')
    result=dict(source=g['sha256'],step=g['step'],region=g['region'],id=g['selection'],
                hash=rc['plane_sha256'],count=g['cell_count'],unique=len(set(g['cell_ids'])),
                cells=g['source_cell_count'],fields={},excluded=g.get('excluded_cell_ids',[]))
    gas_fields(g,ref,result['fields'])
    return result


def gradients(result,g,path,cache,progress=None,executable=None):
    ids=g['cell_ids']
    selected=sorted(set(ids))
    native,stats=stencil.extract(path,g['sha256'],int(g['selection'][1:]),g['step'],selected,cache,
                                 progress=progress,executable=executable)
    index={k:i for i,k in enumerate(selected)}
    rows=list(struct.iter_unpack('<24d',native))
    values=[stencil.physical(row) for row in rows]
    headings=sorted(set().union(*(v.keys()for v in values)))
    for k in headings:
        result['fields'][k]=[values[index[i]].get(k) for i in ids]
    result['centers']=[rows[index[i]][:3] if rows[index[i]][3]>0 else None for i in ids]
    result['neighbours']=[int(rows[index[i]][4]) for i in ids]
    result['quality']=[rows[index[i]][5] for i in ids]
    result['stats']=stats
    return stats


def refresh(d,path,cache,*,derive=False,progress=None,executable=None):
    if d.get('kind')!='STAR-CCM+' or path.suffix.lower()!='.sim':return
    source=d.get('desktop_source')
    if not source or not any(v.get('sha256')==source and v.get('path')==path.name for v in d['evidence']):return
    started=time.monotonic()
    r=identity(d)
    post=dict(schema=SCHEMA,source=source,references=r,notes={})
    prev=d.get('post_fields') or {}
    same=prev.get('schema')==SCHEMA and prev.get('source')==source and r==prev.get('references')
    surf=d.get('surface')or{}
    if surf.get('available') and surf.get('sha256')==source:
        if same and prev.get('wall') and prev.get('wing_tables') and prev.get('wall_hash')==surf['content_sha256']:
            post.update(wall=prev['wall'],wall_hash=prev['wall_hash'],wing_tables=prev['wing_tables'])
        else:
            try:
                s=json.loads(plane_codec.raw_payload(d,'surface'))
                with Archive(path) as a:
                    import native_sections
                    try:
                        tables=native_sections.read(a,s,r)
                        post['wing_tables']=packet(dict(tables,source=source,step=s['step'],surface_hash=surf['content_sha256']))
                    except ERRORS as exc:
                        post['notes']['tables']=str(exc)[:200]
                    post.update(wall=packet(wall(a,d,s,r)),wall_hash=surf['content_sha256'])
                del s
            except ERRORS as e:post['notes']['wall']=str(e)[:220] or '三维原面附加量未通过核验。'
    else:post['notes']['wall']=d.get('display_wall_note')or d.get('surface_reason')or'没有可定位的三维壁面。'
    if d.get('volume_frame'):
        try:
            g=json.loads(plane_bytes(d))
            m=section(g,d,r)
            try:flight_fields.enrich(path,g,m,r)
            except ERRORS as e:post['notes']['extra']=str(e)[:220] or '无法建立原始裸场与截面索引的对应关系。'
            if derive:
                try:gradients(m,g,path,cache,progress,executable)
                except ERRORS as e:post['notes']['stencil']=str(e)[:240] or '三维差分暂不可用。'
            else:post['notes']['stencil']='点击“计算三维梯度”按需读取本截面的三维邻接关系。'
            post.update(plane=packet(m),plane_hash=m['hash'])
        except ERRORS as e:post['notes']['plane']=str(e)[:220] or '原始截面证据不完整。'
    else:post['notes']['plane']='未取得当前体单元截面。'
    require(sha(path)==source,'读取期间原始 SIM 内容改变，本次后处理已停止。')
    post['elapsed']=time.monotonic()-started
    d['post_fields']=post


def retain_section(d):
    """One compact plane per location, newest first. Retain no duplicate wall skin."""
    if not d.get('volume_frame') or d.get('kind')!='STAR-CCM+':return
    r=d['volume_frame']['receipt']
    if r.get('source')!=d.get('desktop_source'):return
    raw=plane_bytes(d)
    rec={k:r.get(k)for k in ('step','axis','coord','normal','region','selection','plane_bytes','plane_sha256','source')}
    ordered=[rec]
    rec['data']=base64.b64encode(zlib.compress(raw,3)).decode('ascii')
    post=d.get('post_fields')or{}
    if post.get('plane_hash')==r['plane_sha256'] and post.get('plane'):rec['extra']=post['plane']
    def signature(x):return (x.get('axis'),x.get('coord'),x.get('normal'))
    for prev in d.get('post_sections',[]):
        if all(prev.get(k)==r.get(k)for k in ('source','step','region','selection')) and signature(prev)!=signature(rec):
            ordered.append(prev)
    d['post_sections']=[]
    size=0
    for prev in ordered[:7]:
        size+=len(prev['data'])+len((prev.get('extra')or{}).get('data',''))
        if size>50*MIB:break
        d['post_sections'].append(prev)


def deduplicate(d):
    rc=(d.get('volume_frame')or{}).get('receipt')or{}
    if not d.get('post_sections'):return
    d['post_sections']=[p for p in d['post_sections'] if p.get('source')==rc.get('source') and p.get('step')==rc.get('step')
                        and p.get('selection')==rc.get('selection') and
                        (p.get('axis'),p.get('coord'),p.get('normal'))!=(rc.get('axis'),rc.get('coord'),rc.get('normal'))]
