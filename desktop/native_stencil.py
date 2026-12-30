"""Small-target 3D derivatives, with hash-bound cell-centre caches.
The archived zero-based volume IDs are the only accepted query keys.
"""
from __future__ import annotations
import hashlib,base64
import json
import math
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import time
from adapters import volume_star as star
from adapters.star_archive import Archive, integer
from adapters.monitor_links import complete, member, typed, volume_proof, require
from model import sha

DIRECTIONS = ('Pressure','Density','U_Velocity','V_Velocity','W_Velocity')
VERSION = 'closed-centroids-1'
WIDTH = 24
MAX_SELECT = 60000
MIB=1024**2


def plan(a,region,step):
    require(a.release=='2510 (20.06.007)','三维差分仅核实了 2510 存档。')
    current=a.ids('SimulationIterator')
    require(len(current)==1 and a.rec(current[0]).get('CurrentIteration')==step and integer(step) and step>0,
            '缺少当前保存步。')
    active = [row for row in star._active(a) if row[0]=='r'+str(region)]
    require(len(active)==1,'没有唯一的活动体网格。')
    key,r,fv,pc=active[0]
    rep=a.link(a.link(fv,'Parent'),'Parent')
    member(a,rep,'RepresentationManager')
    complete(a,rep)
    require(typed(a,rep,'FvRepresentation') and volume_proof(a,rep).get(r)==fv,'体网格未核实。')
    geom=a.rec(fv)
    nv=geom['VertexCount']
    nc=geom['CellCount']
    ni=geom['InteriorFaceCount']
    require(0<nc<=2200000 and 0<nv<=6800000 and ni>0,'体网格超过单次三维梯度的内存预算。')
    slots=star._Slots(a)
    vg,cg,fg=[a.link(fv,k) for k in ('vertices','cells','faces')]
    v=slots.partitions(vg,nv); c=slots.partitions(cg,nc,v.n)
    require(v.n==c.n and v.total==nv and c.total==nc,'分区归属不完整')
    def remap(z):
        return dict(owned=list(z.owned),aliases=[base64.b64encode(x.tobytes()).decode('ascii')for x in z.alias])
    pos=slots.field(vg,'Coord','d',nv,3)
    parts=star._boundaries(a,r,fv)
    groups=[star._FaceBlock.build(slots,fg,None,ni,v.n)]
    for b,x in parts.items():
        n=x['face_count']
        if n:groups.append(star._FaceBlock.build(slots,a.link(x['fv_boundary_id'],'faces'),b,n,v.n))
    require(all(g.ranks.n==v.n and g.ranks.total==g.n for g in groups),'存在未消解的面副本。')
    require(0<sum(g.length for g in groups)<=96000000 and len(groups)<=512,'面连接规模超出预算。')
    fields=a.rec(cg)['map']
    locs=[slots.field(cg,k,'d',nc) if k in fields else 0 for k in DIRECTIONS]
    apparent=0
    if 'ApparentPressureGradient' in fields:
        try:apparent=slots.field(cg,'ApparentPressureGradient','d',nc,3)
        except (ValueError,TypeError,KeyError):pass
    return dict(source=str(a.path),size=a.path.stat().st_size,nc=nc,nv=nv,xyz=pos,apparent=apparent,
                vertexRanks=remap(v),cellRanks=remap(c),variables=locs,blocks=[dict(rankCounts=list(g.ranks.owned),n=g.n,links=g.length,counts=g.counts_at,ids=g.ids_at,
                                         pairs=g.cells_at,boundary=g.key is not None) for g in groups])


def room():
    from adapters.cut_memory import sample
    return sample()['available_mib']


def guard(mb):
    free=room()
    require(free is not None and free>mb,'三维邻域内存暂不足，保留原始云图，可稍后重试。')


def checked_cache(folder,stamp,source,nc):
    path=folder/(stamp+'.centres')
    note=folder/(stamp+'.index')
    if path.is_file() and note.is_file() and path.resolve()==path and note.resolve()==note and note.stat().st_size<=4096:
        try:
            obj=json.loads(note.read_bytes())
            if (obj.get('source')==source and obj.get('version')==VERSION and obj.get('count')==nc and
                    path.stat().st_size==32*nc and sha(path)==obj['sha256'] and obj.get('invalid')==0):
                return path,obj
        except (KeyError,TypeError,ValueError,OSError):pass
    return None,None


def trim(folder,keep,limit=512*MIB):
    # Only the private, reproducible centroid cache is subject to eviction.
    spent=0
    import re
    items=[f for f in folder.glob('*.centres') if re.fullmatch(r'[a-f0-9]{64}',f.stem) and
           f.resolve()==f and f.is_file()]
    for f in sorted(items,key=lambda p:(p.stem==keep,p.stat().st_mtime_ns),reverse=True):
        size=f.stat().st_size
        if f.stem!=keep and spent+size>limit:
            note=f.with_suffix('.index')
            try:
                if not note.is_file() or note.resolve()!=note or note.stat().st_size>4096:continue
                if json.loads(note.read_bytes()).get('version')!=VERSION:continue
                f.unlink()
                note.unlink()
            except (OSError,TypeError,ValueError):pass
        else:spent+=size


def extract(path,source,region,step,selection,cache,progress=None,executable=None):
    opened=time.monotonic()
    executable=executable or Path(__file__).resolve().with_name('Stencil.exe')
    require(executable.is_file() and executable.resolve()==executable,'离线三维差分组件缺失。')
    require(0<len(selection)<=MAX_SELECT and all(integer(i)for i in selection) and len(set(selection))==len(selection),'查询的原单元序号重复或超限。')
    require(path==star._path(path) and sha(path)==source,'体场与记录不是同一份 SIM。')
    cache=cache.resolve()
    cache.mkdir(exist_ok=True,parents=True)
    with Archive(path) as a:
        cfg=plan(a,region,step)
    nc=cfg['nc']
    require(max(selection)<nc,'原始单元序号越界。')
    stamp=hashlib.sha256(f'{VERSION}:{source}:{region}:{step}:{nc}'.encode()).hexdigest()
    old,meta=checked_cache(cache,stamp,source,nc)
    # Geometry peaks while the node coordinates and compact moments coexist.
    budget=max((58 if old else 73)+(nc*(96 if old else 124)+(0 if old else cfg['nv']*24))//MIB,96)
    guard(200+budget)
    with tempfile.TemporaryDirectory(prefix='query-',dir=cache)as sub:
        temp=Path(sub)
        target=temp/'rows.bin'
        center=old or temp/'new.bin'
        cfg.update(centres=str(center),output=str(target),reuse=bool(old),select=list(selection))
        job=temp/'layout.json'
        job.write_text(json.dumps(cfg,ensure_ascii=False,allow_nan=False,separators=(',',':')),'utf8')
        peak=0;missing=None
        args=[str(executable),str(job)]
        with subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                    text=True,encoding='utf8',errors='replace',creationflags=subprocess.CREATE_NO_WINDOW|
                    subprocess.BELOW_NORMAL_PRIORITY_CLASS)as proc:
            last=''
            try:
                for line in proc.stdout:
                    values=line.strip().split()
                    if not values:continue
                    if values[0]=='geometry_result':
                        meta=dict(source=source,version=VERSION,count=nc,orientation=int(values[1]),
                                  invalid=int(values[2]),maxClosure=float(values[3]))
                    elif values[0]=='selected_result':
                        require(int(values[1])==len(selection),'三维查询行数不符。')
                        missing=int(values[2])
                    elif values[0].isdigit()and len(values)==4:
                        peak=max(peak,int(values[2]))
                        if progress:progress(int(values[0]),values[1],peak)
                        if time.monotonic()-opened>240:raise TimeoutError('三维邻域读取超时。')
                    else:last=line[:220]
                rc=proc.wait(timeout=4)
            except BaseException:
                if proc.poll()is None:proc.terminate()
                raise
        require(rc==0 and meta and missing is not None and target.stat().st_size==WIDTH*8*len(selection),
                '三维邻接关系或几何未通过核对。'+last)
        require(sha(path)==source,'读取期间原始 SIM 已变化。')
        if not old:
            require(center.stat().st_size==nc*32,'体心缓存大小不符。')
            meta['sha256']=sha(center)
            if meta['invalid']==0:
                tag=temp/'tag.json'
                tag.write_text(json.dumps(meta,allow_nan=False),'utf8')
                try:
                    os.replace(center,cache/(stamp+'.centres'))
                    os.replace(tag,cache/(stamp+'.index'))
                    trim(cache,stamp)
                except OSError:pass
        blob=target.read_bytes()
    stats=dict(meta,neighbours=cfg['blocks'][0]['n'],elapsed=time.monotonic()-opened,
               peakMiB=peak,reused=bool(old),missing=missing,selected=len(selection),
               variables=[name for name,n in zip(DIRECTIONS,cfg['variables'])if n],
               apparent=bool(cfg['apparent']),cacheKey=stamp)
    return blob,stats


def physical(row):
    """Pass a single 24-double result to the review formulas."""
    import math
    result={}
    def v(start):return row[start:start+3]
    def valid(x):return all(math.isfinite(t) and abs(t)<1e55 for t in x)
    if valid(v(21)):result['grad_p_apparent']=math.hypot(*v(21))
    if row[3]<=0 or row[4]<3 or row[5]<=1e-10:return result
    if valid(v(6)):result['grad_p']=math.hypot(*v(6))
    if valid(v(9)):result['grad_rho']=math.hypot(*v(9))
    for prefix,j in [('p',6),('rho',9),('u',12),('v',15),('w',18)]:
        if valid(v(j)):
            result.update({prefix+'_'+k:row[j+i] for i,k in enumerate('xyz')})
    if valid(row[12:21]):
        ux,uy,uz,vx,vy,vz,wx,wy,wz=row[12:21]
        curl=(wy-vz,uz-wx,vx-uy)
        strain=ux*ux+vy*vy+wz*wz+0.5*((uy+vx)**2+(uz+wx)**2+(vz+wy)**2)
        rotation=0.5*sum(t*t for t in curl)
        result.update(vort=math.hypot(*curl),vort_x=curl[0],vort_y=curl[1],vort_z=curl[2],
                      qcriterion=0.5*(rotation-strain),divergence=ux+vy+wz,grad_v=math.hypot(*row[12:21]))
    return result
