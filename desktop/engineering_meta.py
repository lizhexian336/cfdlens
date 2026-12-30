"""Small, read-only identity records for engineering comparisons. No STAR process or API."""
import hashlib
import json
import re
from adapters import volume_star as star
from adapters.star_archive import Archive,integer
from model import sha


def expressions(a,active):
    result=[]
    for group in a.ids('InitialPressureProfile')[:128]:
        parent=a.link(group,'Parent')
        cont=a.link(parent,'Parent')
        if cont not in active or a.typ(parent)!='ContinuumInitialConditionManager':continue
        method=a.link(group,'Method')
        q=a.link(method,'Quantity')
        f=a.link(q,'FunctionExpression')
        d=a.rec(q)
        if (a.typ(method)!='ConstantScalarProfileMethod' or a.link(method,'Parent')!=group or
            a.link(q,'Parent')!=method or d.get('Active') is not True or
            not f or a.link(f,'Parent')!=q):continue
        expression=d.get('Definition','')
        linked=a.rec(f).get('Definition')
        if not isinstance(expression,str) or expression!=linked or len(expression)>512:continue
        assembly=a.rec(f).get('AssemblyCode','')
        literal=a.quantity(q)
        # Never treat a stale function status as an active expression.
        result.append(dict(object=int(q),continuum=int(cont),profile='InitialPressureProfile',definition=expression,
                           unit=a.rec(a.link(q,'Units')).get('PresentationName'),
                           literal=literal[0] if not expression else None,active=True,
                           assembly='syntax error' if expression and isinstance(assembly,str) and
                           re.search(r'syntax error',assembly,re.I)else None))
    return result


def mesh_digest(a,fv,step):
    d=a.rec(fv);slots=star._Slots(a)
    cells,nv,inside=[d[k]for k in ('CellCount','VertexCount','InteriorFaceCount')]
    if not all(integer(k) and 0<k<=20000000 for k in (cells,nv,inside)):return None
    if d.get('is3D')is not True:return None
    vs=a.link(fv,'vertices');cs=a.link(fv,'cells')
    v=slots.partitions(vs,nv);c=slots.partitions(cs,cells,v.n)
    if c.n!=1 or v.n!=1 or c.ghosts or v.ghosts:return None
    h=hashlib.sha256()
    layout=hashlib.sha256()
    def append(k,p,n):
        h.update((k+'/'+str(n)+'\n').encode())
        layout.update((k+'/'+str(n)+'\n').encode())
        a.file.seek(p)
        while n:
            b=a.file.read(min(256*1024,n))
            if not b:raise ValueError('truncated mesh array')
            h.update(b);layout.update(b);n-=len(b)
    h.update(f'CFDLens.OrderedGrid/1 {cells} {nv} {inside}\n'.encode())
    layout.update(f'CFDLens.Layout/1 {cells} {nv} {inside}\n'.encode())
    append('Coord',slots.field(vs,'Coord','d',nv,3),24*nv)
    boundaries=star._boundaries(a,a.link(fv,'Region'),fv)
    parts=[(a.link(fv,'faces'),None,inside)]
    parts.extend((a.link(b['fv_boundary_id'],'faces'),key,b['face_count'])for key,b in sorted(boundaries.items())if b['face_count'])
    for group,key,n in parts:
        data=star._FaceBlock.build(slots,group,key,n,v.n)
        if data.ranks.ghosts or data.ranks.n!=1:return None
        h.update(('group/'+str(key)+'\n').encode())
        tag=boundaries.get(key)or{}
        layout.update(json.dumps([tag.get('name'),tag.get('type'),tag.get('is_wall'),n],ensure_ascii=False,separators=(',',':')).encode('utf8'))
        append('widths',data.counts_at,4*data.n)
        append('vertices',data.ids_at,4*data.length)
        append('adjacency',data.cells_at,8*data.n)
    return dict(id=h.hexdigest(),layout=layout.hexdigest(),location='cell',ordering='volume_storage_zero_based',cells=int(cells),
       vertices=int(nv),dimension=3,step=step,algorithm='CFDLens.OrderedGrid/1')


def attach(d,p,checksum):
    if d.get('kind')!='STAR-CCM+' or p.suffix.lower()!='.sim' or not checksum:return
    with Archive(p)as a:
        active=[k for k in a.ids('PhysicsContinuum')if a.rec(k).get('IsActive')is True and
            a.links(a.link(a.link(k,'domain'),'regions'),'list')]
        it=a.ids('SimulationIterator')
        if len(it)!=1:return
        step=a.rec(it[0]).get('CurrentIteration')
        if not integer(step):return
        models=[sorted(a.typ(m)for m in a.links(a.link(c,'ModelManager')))for c in active]
        steady=bool(active)and all('SteadyModel'in t for t in models)
        parameters=[]
        for group in ['ScalarGlobalParameter','VectorGlobalParameter']:
            for obj in a.ids(group)[:256]:
                name=a.name(obj)
                if not re.search(r'攻角|迎角|来流方向|升力方向|阻力方向|alpha|aoa|angle.of.attack|flow.direction',name,re.I):continue
                node=a.link(obj,'Quantity')
                if not node or a.link(node,'Parent')!=obj:continue
                meta=a.rec(node)
                value=meta.get('Value')
                if not (type(value)in(int,float)or isinstance(value,list)and len(value)==3 and all(type(v)in(int,float)for v in value)):continue
                parameters.append(dict(name=name[:128],record=int(obj),quantity=int(node),value=value,
                    definition=str(meta.get('Definition')or'')[:480],unit=a.name(a.link(node,'Units'))[:64] if a.link(node,'Units') else ''))
        z=dict(schema='CFDLens.NativeEvidence/1',source=checksum,step=step,solver='STAR-CCM+',version=a.release,
               expressions=expressions(a,active),modelGroups=models,regime='steady' if steady else 'unknown',
               parameters=parameters,regionContinua=[int(i) for i in active])
        try:
            choices=star._active(a)
            if len(choices)==1:z['mesh']=mesh_digest(a,choices[0][2],step)
        except (OSError,ValueError,IndexError,TypeError,KeyError,ArithmeticError):z['mesh']=None
    if sha(p)!=checksum:raise ValueError('The original SIM changed during verification.')
    wire=json.dumps(z,ensure_ascii=False,separators=(',',':'),sort_keys=True,allow_nan=False)
    if len(wire.encode('utf8'))<262144:
        d.update(engineering_native_wire=wire,engineering_native_sha256=hashlib.sha256(wire.encode('utf8')).hexdigest())
