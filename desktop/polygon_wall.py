"""Display-only original STAR wall polygons for records without integrated surfaces.

Use face order, vertex lists and storage arrays from one uniquely registered
volume. Do not pass this evidence to the force integrator or a force gate.
"""
from __future__ import annotations
from collections import Counter
from pathlib import Path
import base64
import math
from adapters import component_loads, field_surface, plane_codec
from adapters.star_archive import Archive, integer, number
from adapters.monitor_links import (complete, member, owners, volume_proof, resolve_representation,
                                    require, typed, one, boundary_kind, storage)
from model import sha


def surface_fields(a, d, digest):
    saved = d.get('monitor_review') or {}
    it = one(a.ids('SimulationIterator'), 'iterator')
    step = a.rec(it).get('CurrentIteration')
    require(integer(step) and step > 0 and step == saved.get('step') and saved.get('source') == digest, 'source')
    rep = one(a.ids('FvRepresentation'), 'volume')
    member(a,rep,'RepresentationManager')
    require(typed(a,rep,'FvRepresentation'), 'volume')
    complete(a,rep)
    regions = volume_proof(a,rep)
    region = one(regions,'region')
    fv = regions[region]
    require(a.rec(fv).get('is3D') is True and list(a.ids('FvRegion')) == [fv], 'volume')
    cont = one(owners(a)[region], 'continuum')
    m = a.link(cont,'ModelManager')
    require(a.rec(m).get('IsStaged') is False and a.link(m,'Parent')==cont, 'staged')
    blocks = a.link(fv,'BoundaryMeshes')
    bm = a.link(region,'BoundaryManager')
    require(a.link(blocks,'Parent')==fv and a.link(bm,'Parent')==region, 'boundary_manager')
    walls = [b for b in a.links(bm) if boundary_kind(a,b)=='WallBoundary']
    require(0<len(walls)<=field_surface.MAX_GROUPS and len(set(walls))==len(walls), 'walls')
    wall_blocks = []
    for b in walls:
        f = one((k for k in a.links(blocks) if a.link(k,'Boundary')==b),'wall')
        n = a.rec(f).get('FaceCount')
        require(typed(a,f,'FvBoundary') and typed(a,b,'Boundary') and a.link(f,'Parent')==fv and
                a.link(b,'Region')==region and a.link(b,'Parent')==bm and integer(n) and n>0,'wall')
        wall_blocks.append((b,f,storage(a,f,'faces',n),n))
    count = sum(n for *_,n in wall_blocks)
    require(count<=field_surface.MAX_FACES, 'face_budget')
    require(len(set(g for _,_,g,_ in wall_blocks))==len(wall_blocks),'duplicate_storage')
    store = component_loads.Arrays(a,None)
    plan = store.coordinates(fv)
    vertices, compact, groups, faces, ids, seen = [], {}, [], [], [], set()
    fields = {'pressure':[], 'temperature':[], 'density':[]}
    owners_list, friction = [], []
    near = plan['partitions']==1 and not plan['ghosts']
    for b, f, group, n in wall_blocks:
        local, owned = store.partition(group,len(store.maps))
        require(local==owned and sum(owned)==n,'partition')
        store.read(a.rec(group)['mapHdKey'],'I',0)
        index = store.storage(group,'VertexList','ListStorage<Unsigned4>',n)
        sizes = store.read(index['countKey'],'I',n)
        require(0<sum(sizes)==index['listSize']<=900000 and max(sizes)<=128 and min(sizes)>=3,'polygon_widths')
        nodes = store.read(index['listKey'],'I',index['listSize'])
        start, cursor = len(faces), 0
        for rank, num in enumerate(owned):
            offset, ghost, width, real = store.maps[rank]
            for _ in range(num):
                k = sizes[len(faces)-start]
                face = []
                for v in nodes[cursor:cursor+k]:
                    require(v<width,'vertex_partition')
                    vi = offset+v if v<real else store.ghost[ghost+v-real]
                    if vi not in compact:
                        require(vi<store.vertices and len(vertices)<field_surface.MAX_VERTICES,'vertex_budget')
                        compact[vi]=len(vertices)
                        xyz=store.vertex(vi)
                        require(all(math.isfinite(x) and abs(x)<1e40 for x in xyz),'coordinates')
                        vertices.append(list(xyz))
                    face.append(compact[vi])
                identity=tuple(sorted(face))
                require(len(set(face))==k and identity not in seen,'duplicate_face')
                seen.add(identity)
                faces.append(face)
                cursor+=k
        require(cursor==len(nodes) and len(faces)-start==n,'ownership')
        maps = a.rec(group)['map']
        native = field_surface._raw_ids(store,group,n)
        if native is not None:ids.extend(native)
        for name, label in (('pressure','Pressure'),('temperature','Temperature'),('density','Density')):
            if label not in maps or name not in fields:
                fields.pop(name,None)
                continue
            obj=store.storage(group,label,'SimpleStorage<Float8>',n)
            vals=store.read(obj['dataKey'],'d',n)
            require(all(math.isfinite(x) and abs(x)<1e45 for x in vals),'field')
            fields[name].extend(vals)
        if near and 'Ustar' in maps and 'FaceCellIndex' in maps:
            uv=store.storage(group,'Ustar','SimpleStorage<Float8>',n)
            pair=store.storage(group,'FaceCellIndex','SimpleStorage<Vector<2,Unsigned4>>',n)
            u=store.read(uv['dataKey'],'d',n)
            adjacent=store.read(pair['dataKey'],'I',2*n)
            near=all(math.isfinite(x) and x>=0 for x in u) and all(x==0 for x in adjacent[1::2])
            friction.extend(u)
            owners_list.extend(adjacent[::2])
        else:near=False
        groups.append(dict(name=a.name(b),start=start,count=n,type='WallBoundary',boundary_id=int(b),
                           fv_boundary_id=int(f),group_id=int(group),
                           source_objects={k:int(maps[k]) for k in ('Pressure','Density','Temperature','Ustar',
                             'VertexList','FaceCellIndex','ProstarFaceId') if k in maps}))
    require(len(faces)==count and sum(map(len,faces))<=900000 and fields,'coverage')
    del seen
    topology=field_surface._edge_check(faces)
    face_ids,mode=field_surface._complete_ids(ids,count)
    data=dict(schema='FoamLab.FieldSurface/1',version=a.release,source='REAL',region=a.name(region),
              region_id=int(region),fv_region_id=int(fv),step=int(step),sha256=digest,coordinate_unit='m',
              coordinate_system='Laboratory XYZ',coverage=1.,coverage_basis='当前活动区域已核实的全部原始壁面',
              interpolated=False,location='face',display_only=True,vertices=vertices,vertex_ids=list(compact),
              vertex_count=len(vertices),bounds=field_surface._bounds(vertices),faces=faces,face_ids=face_ids,
              face_id_kind=mode,face_count=count,expected_faces=count,groups=groups,topology=topology,
              partitions=plan['partitions'],ghosts=plan['ghosts'],fields={},unavailable={})
    for key,vals in fields.items():
        require(len(vals)==count,'field_width')
        label=key.capitalize()
        data['fields'][key]=field_surface._field(key,vals,False,'逐面存档值 '+label+'，保留原始多边形，不用于载荷复积分。',[label])
    if 'pressure' in fields and saved.get('state')=='paired':
        row=one((x for x in saved['inventory'] if x['id']==saved['roles']['cl']),'cl')
        proof=resolve_representation(a,row['report'],walls)
        require(proof['representation']==rep and proof['cells']==a.rec(fv)['CellCount'],'representation')
        refs=row['reference_values']
        q=0.5*refs['density_kg_m3']*refs['velocity_m_s']**2
        if number(q) and q>0 and number(refs['pressure_Pa']):
            vals=[(p-refs['pressure_Pa'])/q for p in fields['pressure']]
            data['fields']['cp']=field_surface._field('cp',vals,True,
                '按已验证报告的压力零点和参考动压复算 (p_gauge − p_ref)/q，不替代原厂场函数或独立积分。',
                ['Pressure','ReferencePressure','ReferenceDensity','ReferenceVelocity'],
                denominator_Pa=q,method='report_reference',report_reference_q_Pa=q)
    if near and len(owners_list)==count:
        try:
            vals=wall_units(a,store,fv,cont,d,owners_list,friction)
            data['fields']['yplus']=field_surface._field('yplus',vals,True,
                '由原面 Ustar 和相邻单元 ρ、壁面距离及常数 μ 复算 ρ u* y/μ。未读取直接导出的 Wall Y+。',
                ['Ustar','FaceCellIndex','WallDistance','Density','DynamicViscosityProperty'],method='owner_cells')
        except (ValueError,ArithmeticError,KeyError,IndexError,TypeError,RuntimeError):
            data['unavailable']['yplus']='相邻单元、壁面距离或常黏度证据未齐全。'
    data['available']=list(data['fields'])
    return data


def wall_units(a,store,fv,cont,d,ids,u):
    mu=d['mesh_controls']['values']['mu']
    q=mu['record']
    method=a.link(q,'Parent')
    prop=a.link(method,'Parent')
    material=a.link(a.link(prop,'Parent'),'Parent')
    models=a.link(cont,'ModelManager')
    require(a.typ(prop)=='DynamicViscosityProperty' and a.typ(method)=='ConstantMaterialPropertyMethod' and
            method==a.link(prop,'ActiveMethod') and a.link(method,'Quantity')==q and
            a.link(material,'Parent') in a.links(models) and a.quantity(q)==(mu['value'],'Pa-s') and
            not mu.get('derived') and number(mu['value']) and mu['value']>0,'viscosity')
    cells=a.link(fv,'cells')
    n=a.rec(fv)['CellCount']
    local, owned=store.partition(cells,1)
    require(local==owned and sum(owned)==n and max(ids)<n,'owners')
    # Read sparse owner values in bounded pages even on a large volume.
    def selected(label):
        import struct
        obj=store.storage(cells,label,'SimpleStorage<Float8>',n)
        at=store.position(obj['dataKey'],'d',n)
        cache={}
        page=-1
        for i in sorted(set(ids)):
            pg,offset=divmod(i,4096)
            if pg!=page:
                start=pg*4096
                a.file.seek(at+start*8)
                block=a.file.read(min(4096,n-start)*8)
                page=pg
            val=struct.unpack_from('<d',block,offset*8)[0]
            require(math.isfinite(val) and val>0, label)
            cache[i]=val
        return [cache[i] for i in ids]
    density,distance=selected('Density'),selected('WallDistance')
    values=[rho*speed*height/mu['value'] for rho,speed,height in zip(density,u,distance)]
    require(len(values)==len(ids) and all(0<=x<1e15 for x in values),'yplus')
    return values


def attach(d, path, digest):
    if (not isinstance(path,Path) or path.suffix.lower()!='.sim' or d.get('source')!='REAL' or
            (d.get('surface')or{}).get('available') or d.get('aero_review') or
            (d.get('monitor_review')or{}).get('source')!=digest):return False
    require(sha(path)==digest,'source')
    with Archive(path) as a:
        data=surface_fields(a,d,digest)
    require(sha(path)==digest,'source')
    desc=plane_codec.surface_summary(data,path.name)
    raw,packed=plane_codec.packed(data,limit=plane_codec.SURFACE_LIMIT,packed_limit=plane_codec.SURFACE_PACKED)
    desc.update(content_sha256=plane_codec.digest(raw),encoding='zlib+base64',bytes=len(raw),compressed_bytes=len(packed),
                display_only=True,scope='原面场显示，未接受独立积分')
    d.update(surface=desc,surface_blob=base64.b64encode(packed).decode('ascii'))
    if d.get('surface_reason'):d['surface_integration_reason']=d.pop('surface_reason')
    for metric in d.get('metrics',[]):
        if metric.get('key')=='surface_unavailable':
            metric.update(key='integration_unavailable',label='三维壁面已读取，独立积分未核实')
    return True
