"""Read one STAR section at a time. No simulation session, state edits or solver calls.

The plane owns no wall data. It references a separately sealed surface and can
be replaced without reading or serializing a wall shell on every cut.
"""
from __future__ import annotations
import json
import os
from pathlib import Path
import subprocess
import sys
import time
if __name__=='__main__':
    sys.path.insert(0,str(Path(__file__).resolve().parent))
from adapters import cut_api,cut_worker,volume_geometry,volume_star
from adapters.monitor_links import require,one
from adapters.star_archive import Archive
from model import sha,local_path
import native_stencil

MIB=1024**2
MAX=28*MIB


def available():
    return native_stencil.room()or 0


def run_one(data):
    cap=cut_worker.cap_worker(184)
    require(cap,'无法建立独立的截面进程内存上限。')
    require(available()>400,'内存吃紧，保留已有截面。稍后可重试。')
    path=volume_star._path(local_path(Path(data['path'])))
    stamp=sha(path)
    require(stamp==data['source'] and path.stat().st_size<=3*1024**3, '源文件变化或超出分块模式范围。')
    req=data.get('request')
    if req:
        axis,coord=cut_api.validate(req)
        require(req['expected_sha256']==stamp,'截面来源不符。')
    last=[-2.,0]
    def report(p,msg):
        if time.monotonic()-last[0]>.2:
            if available()<225:raise MemoryError('可用内存下降，已停止本次取面并保留原记录。')
            last[0]=time.monotonic()
            last[1]=max(last[1],int(p))
            if os.environ.get('CFDLENS_PROGRESS')=='1':
                print('PROGRESS|'+str(min(90,last[1]))+'|'+str(msg)[:80],file=sys.stderr,flush=True)
    with Archive(path)as a:
        active=volume_star._active(a)
        selected=one((t for t in active if not req or t[0]==req['selection']),'未确认唯一活动区域。')
        fv=a.rec(selected[2])
        require(0<fv['CellCount']<=2200000 and 0<fv['VertexCount']<=6800000,'该区域超过分块上限。')
        v=volume_star.Volume(a,stamp,selected,volume_star._Progress(report),'paged')
        meta=cut_api.check_meta(v.meta)
        if not req:
            raw=cut_api.packed(meta)
        else:
            volume_geometry.configuration(meta,axis,coord,req.get('normal'))
            require(meta['step']==data['step'] and meta['region']==data['region'],'区域或保存步不一致。')
            plane=volume_geometry.section(v,axis,coord,normal=req.get('normal'),coords=v.coordinates(),progress=report)
            plane['source']='REAL'
            if data.get('focus'):
                from adapters.star_paging import focus
                keys=data['focus']
                require(all(k in meta['boundaries'] and meta['boundaries'][k]['is_wall'] for k in keys),'关注壁面不一致。')
                focus(plane,keys)
            raw=cut_worker.encode_small(plane,MAX,report)
        v._alive=False
        v._coords=None
    require(len(raw)<=MAX and sha(path)==stamp,'截面超出限制或读档期间源文件发生变化。')
    sys.stdout.buffer.write(raw)


def child(data,timeout=200):
    require(available()>415,'可用内存过低，已保留已有场和监视器。')
    proc=subprocess.run([sys.executable,'-I','-B','-X','utf8',str(Path(__file__).resolve())],
        input=json.dumps(data,ensure_ascii=False,allow_nan=False).encode('utf8'),stdout=subprocess.PIPE,
        stderr=None if os.environ.get('CFDLENS_PROGRESS')=='1' else subprocess.PIPE,
        timeout=timeout,creationflags=subprocess.CREATE_NO_WINDOW|subprocess.BELOW_NORMAL_PRIORITY_CLASS)
    if proc.returncode:
        try:msg=proc.stdout.decode('utf8')[:200]
        except UnicodeError:msg=''
        raise ValueError(msg or '截面读取未通过，保留原记录。')
    require(0<len(proc.stdout)<=MAX,'空截面或超过分块预算。')
    return proc.stdout


def register(d,path,digest):
    if d.get('kind')!='STAR-CCM+' or path.suffix.lower()!='.sim' or not digest:return
    old=d.get('volume')or{}
    if old.get('sets'):return
    try:
        meta=json.loads(child(dict(path=str(path),source=digest)))
        cut_api.check_meta(meta)
        require(meta['sha256']==digest and meta.get('step')==(d.get('monitor_review')or{}).get('step'),'保存步未核实。')
        d['volume']=dict(schema=cut_api.FORMAT,provider='star',sets=[meta],target=path.name,reason='')
    except (TypeError,ValueError,KeyError,OSError,MemoryError,subprocess.TimeoutExpired)as ex:
        d['paged_reason']=str(ex)[:220]


def run(req,d):
    started=time.monotonic()
    axis,coord=cut_api.validate(req)
    source=d['desktop_source']
    path=local_path(Path(d['path']))
    catalog=d['volume']
    require(path==Path(d['path']) and catalog['provider']=='star' and catalog['schema']==cut_api.FORMAT and
            catalog.get('target')==path.name and req['expected_sha256']==source and
            any(e.get('sha256')==source and e['path']==path.name for e in d['evidence']),'未核实 SIM 来源。')
    meta=one((x for x in catalog['sets']if x['id']==req['selection'] and x['sha256']==source),'未找到对应区域。')
    payload=dict(path=str(path),request=req,step=meta['step'],region=meta['region'],source=source,
                 focus=meta.get('focus_boundaries')or[])
    raw=child(payload)
    receipt=dict(mode='computed',provider='star',selection=meta['id'],region=meta['region'],source=source,step=meta['step'],
             time_name=meta.get('time_name'),axis=axis,coord=coord,normal=req.get('normal'),plane_sha256=cut_api.h(raw),
             plane_bytes=len(raw),skin_bytes=0,skin_sha256=None,memory_mode='paged-cut',coordinate_cache_bytes=2048*48*24,
             process_cap_mib=184,elapsed_s=time.monotonic()-started,
             warning='截面按原始体网格求交，壁面单独封存。')
    return raw,receipt


if __name__=='__main__':
    try:
        run_one(json.loads(sys.stdin.buffer.read(65536)))
    except Exception as exc:
        sys.stdout.buffer.write((str(exc)[:200] or '内存或几何检查未通过，本次取面已停止。').encode('utf8'))
        sys.exit(2)
