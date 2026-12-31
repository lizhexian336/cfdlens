"""Offline reader. One bounded request per process, local destinations only."""
from pathlib import Path
import sys,json,uuid,os,hashlib,re,time,math,subprocess
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'engine'))
from core import analyze
from adapters import screening,cut_api
from model import sha,local_path,check_path
import mesh_archive
import wall_geometry
import post_fields
import lean_slice

RELEASE='0.4.1'
LIMIT=128*1024**2

_last_update=0
def progress(pct,message):
    global _last_update
    if not message or os.environ.get('CFDLENS_PROGRESS')!='1':return
    now=time.monotonic()
    if now-_last_update<.13 and pct<99:return
    _last_update=now
    line='PROGRESS|'+str(max(0,min(100,int(pct))))+'|'+str(message).replace('\n',' ').replace('|',' ')[:100]+'\n'
    sys.stderr.buffer.write(line.encode('utf8'));sys.stderr.flush()

def with_fields(d,p,store,derive=False):
    if store is None or d.get('kind')!='STAR-CCM+' or not d.get('desktop_source'):return
    target=store.parent/'Cache'/'Post'
    need(target.resolve()==target,'请使用独立的本地缓存目录。')
    post_fields.deduplicate(d)
    def tick(n,what,peak):
        message={'geometry':'重建原始多面体体心','cached':'复核体心缓存','centres':'几何闭合已核对',
                 'scalars':'读入单元标量','stencil':'按三维共享面构建差分邻域','complete':'梯度与旋涡量核验完成'}.get(what,'三维差分')
        progress(10+n*.82,message+' · '+str(peak)+' MiB')
    progress(8 if derive else 87,'核对原面、相邻单元与受力方向')
    post_fields.refresh(d,p,target,derive=derive,progress=tick)
    if not d.get('engineering_native_wire'):
        try:
            import engineering_meta
            engineering_meta.attach(d,p,d['desktop_source'])
        except (ValueError,TypeError,KeyError,IndexError,ArithmeticError,OSError,MemoryError):
            d['engineering_native_note']='原始实体顺序或活动表达式未核实。'
        need(sha(p)==d['desktop_source'],'Source changed during engineering review')
    if d.get('volume_frame')and d.get('surface',{}).get('available'):
        d['volume_frame']['receipt']['surface_sha256']=d['surface']['content_sha256']

def need(ok,msg):
    if not ok:raise ValueError(msg)

def quality_only(d):
    r=d.get('aero_review')
    if isinstance(r,dict):
        for key in ('score','maximum','purpose'):r.pop(key,None)
        for item in r.get('items',[]):item.pop('points',None)
    d.pop('diagnosis',None)
    # Keep the exact Python representation so a browser can verify the old
    # profile hash without reconstructing Python's spelling of floating values.
    d.pop('wall_profile_wire',None)
    if d.get('wall_profiles'):
        wire=json.dumps(d['wall_profiles'],sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False)
        if len(wire)<=2*1024**2 and hashlib.sha256(wire.encode()).hexdigest()==(d.get('wall_profile_status')or{}).get('sha256'):
            d['wall_profile_wire']=wire
    return d

def write_json(target,data):
    with target.open('x',encoding='utf8',newline='\n')as f:
        json.dump(data,f,ensure_ascii=False,allow_nan=False,separators=(',',':'))

def attach_wall_geometry(d, source, checksum):
    """Optional evidence is independent of a section, and never a new solve."""
    if not (d.get('surface') or {}).get('available'):
        return
    try:
        packet=wall_geometry.extract(source,d,checksum)
        if packet.get('state') not in ('ok','partial'):
            d['wall_geometry_status']=packet.get('state','unsupported')
            code=(packet.get('notes')or['unverified'])[0]
            if isinstance(code,str) and re.fullmatch(r'[a-z_]{1,60}',code):d['wall_geometry_reason']=code
            return
        header={k:v for k,v in packet.items() if k!='profile'}
        if 'profile' in packet:
            header['profile']={k:v for k,v in packet['profile'].items() if k!='data'}
        wire=json.dumps(header,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False)
        if len(wire)>512*1024:
            d['wall_geometry_status']='budget'
            return
        d.pop('wall_geometry_status',None)
        d.pop('wall_geometry_reason',None)
        d.update(wall_geometry=packet,wall_geometry_wire=wire,
                 wall_geometry_sha256=hashlib.sha256(wire.encode('utf8')).hexdigest())
    except (MemoryError,OSError,ValueError,TypeError,RuntimeError,KeyError,OverflowError,IndexError):
        d['wall_geometry_status']='unavailable'

def stored(store,parent,expected=None):
    need(type(parent)is str and re.fullmatch('[a-f0-9]{32}',parent),'Invalid record')
    path=store/(parent+'.json')
    need(path.resolve()==path and path.is_file() and path.stat().st_size<=LIMIT,'Invalid report')
    h=sha(path)
    meta=path.with_suffix('.meta')
    if meta.exists():
        need(meta.resolve()==meta and meta.stat().st_size<8192,'Invalid index entry')
        entry=json.loads(meta.read_bytes())
        need(entry.get('id')==parent and entry.get('sha256',h)==h,'History changed / 历史内容已变化')
    if expected is not None:need(expected==h,'History changed / 历史内容已变化')
    d=json.loads(path.read_bytes())
    need(d.get('run_id')==parent and sha(path)==h,'History mismatch')
    return d,h

def receipt_stamp(rec):
    body={k:v for k,v in rec.items()if k!='receipt_sha256'}
    return hashlib.sha256(json.dumps(body,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode('utf8')).hexdigest()

def read_receipt(store,parent,h,stamp=None):
    if stamp is not None:need(re.fullmatch('[a-f0-9]{64}',stamp),'Invalid receipt key')
    p=store/(parent+('.'+stamp if stamp else '')+'.diagnosis')
    if not p.exists() and not stamp:return None
    need(p.resolve()==p and p.stat().st_size<2*1024**2,'Invalid diagnosis receipt')
    rec=json.loads(p.read_bytes())
    need(rec.get('input_sha256')==h and rec.get('record')==parent,'Diagnosis belongs to another record')
    actual=receipt_stamp(rec)
    need(actual==rec.get('receipt_sha256') and (stamp is None or actual==stamp),'Diagnosis receipt changed')
    return rec

def preserve(q,store):
    # WebView2 sends the output of the same rules used by the browser and CLI.
    # Bind the receipt to the immutable report, never to an index or file name alone.
    parent=q['id']
    need(re.fullmatch('[a-f0-9]{32}',parent) and re.fullmatch('[a-f0-9]{64}',q['sha256']),'Invalid receipt')
    path=store/(parent+'.json')
    need(path.is_file() and path.resolve()==path and path.stat().st_size<=LIMIT and sha(path)==q['sha256'],'Diagnosis source changed')
    obj=q['audit']
    need(isinstance(obj,dict)and obj.get('schema')=='CFDLens.Diagnosis/1' and obj.get('version')==RELEASE and
         obj.get('designApproval')is False and obj.get('changesApplied')is False and obj.get('solverStarted')is False,'Invalid diagnosis')
    issues=obj['issues']
    need(isinstance(issues,list)and len(issues)<=300 and obj.get('level')in ('L1','L2','L3'),'Invalid issue count')
    for row in issues:
        need(isinstance(row,dict)and row.get('level')in ('L1','L2','L3') and row.get('severity')in ('fail','warning','missing')
             and re.fullmatch('[A-Z0-9_]{1,72}',row['code']) and row.get('symptom') and row.get('impact') and
             row.get('evidence') and row.get('actions') and row.get('retest'),'Incomplete diagnosis')
        if row['level']=='L3':need(row.get('causes'),'No hypotheses for L3')
    language=q.get('language','en')
    need(language in ('en','zh'),'Invalid receipt language')
    obj=dict(record=parent,input_sha256=q['sha256'],language=language,analysis=obj)
    stamp=receipt_stamp(obj)
    obj['receipt_sha256']=stamp
    immutable=store/(parent+'.'+stamp+'.diagnosis')
    if not immutable.exists():
        tmp=store/(uuid.uuid4().hex+'.tmp')
        write_json(tmp,obj)
        need(tmp.stat().st_size<2*1024**2,'Diagnosis too large')
        tmp.rename(immutable)
    need(read_receipt(store,parent,q['sha256'],stamp)==obj,'Receipt verification failed')
    # The convenience copy is only a latest-result index. The desktop
    # exports the exact immutable receipt selected by this session.
    current=path.with_suffix('.diagnosis')
    need(current.resolve()==current,'Invalid index path')
    if not current.exists() or sha(current)!=sha(immutable):
        tmp=store/(uuid.uuid4().hex+'.tmp')
        write_json(tmp,obj)
        if current.exists():
            old=store/(parent+'.prior-'+sha(current)+'.record')
            if not old.exists():current.rename(old)
        os.replace(tmp,current)
    return dict(id=parent,signature=stamp)

def verify_evidence(doc,source):
    # Verify the already enumerated input files before a new cut. No inferred siblings.
    root=source if source.is_dir() else source.parent
    visited=set()
    for record in doc.get('evidence',[]):
        value=record.get('path','')
        ref=record.get('sha256')
        if not ref:continue
        need(isinstance(value,str) and not Path(value).is_absolute() and '..' not in Path(value).parts and ':' not in value,'Invalid evidence path')
        path=check_path(root/value,root)
        if path==source and doc.get('desktop_source')==ref:continue
        if path in visited:continue
        need(sha(path)==ref,'Related case data changed / 关联文件已变化，请重新分析')
        visited.add(path)

def attach_design(d,p,checksum):
    audit=d.get('monitor_review')
    # Existing body selections (for example, road excluded from vehicle
    # loads) are qualified separately, by full surface integration. The
    # narrower whole-wall fallback must not contradict that evidence.
    if d.get('aero_review') and isinstance(audit,dict) and audit.get('state')!='paired':
        d.pop('monitor_review',None)
        audit=None
    if isinstance(audit,dict) and audit.get('source')==checksum:
        wire=json.dumps(audit,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False)
        if len(wire)<=2*1024**2:
            d.update(monitor_review_wire=wire,monitor_review_sha256=hashlib.sha256(wire.encode('utf8')).hexdigest())
        else:
            d.pop('monitor_review',None)
    mesh=mesh_archive.extract(p,checksum)
    wire=json.dumps(mesh,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False)
    d['mesh_controls']=mesh
    d['mesh_controls_sha256']=hashlib.sha256(wire.encode('utf8')).hexdigest()
    d['mesh_controls_wire']=wire
    attach_display_wall(d,p,checksum)
    attach_wall_geometry(d,p,checksum)

def attach_display_wall(d,p,checksum):
    if d.get('aero_review') or (d.get('surface')or{}).get('available'):return False
    try:
        import polygon_wall
        return polygon_wall.attach(d,p,checksum)
    except (MemoryError,RuntimeError,EOFError,ValueError,KeyError,TypeError,IndexError,ArithmeticError,OSError) as exc:
        d['display_wall_note']=str(exc)[:160] or '三维显示数据未能核实。'
        return False

def recover_plane(d,prior,digest):
    """Reuse only an intact saved plane for this exact file, region and step."""
    if d.get('volume_frame') or prior.get('kind')!='STAR-CCM+' or d.get('kind')!='STAR-CCM+':return False
    from adapters import field_preview
    from copy import deepcopy
    source=d.get('desktop_source')
    packet=d.get('monitor_review') or {}
    step=packet.get('step')
    rc=(prior.get('volume_frame')or{}).get('receipt') or {}
    catalog=prior.get('volume')or{}
    if (not source or not isinstance(step,int) or step<=0 or source!=packet.get('source') or
        source!=prior.get('desktop_source') or rc.get('source')!=source or rc.get('step')!=step or
        rc.get('provider')!='star' or catalog.get('provider')!='star' or prior.get('run_id')==d['run_id'] or
        not all(any(v.get('sha256')==source and str(v.get('path','')).lower().endswith('.sim')
                    for v in x.get('evidence',[])) for x in (d,prior))):return False
    if not(0<rc.get('plane_bytes',0)<=24*1024**2 and rc.get('skin_bytes',0)<=8*1024**2):return False
    selection=rc.get('selection')
    matches=[t for t in catalog.get('sets',[])if t.get('id')==selection and t.get('sha256')==source and
             t.get('region')==rc.get('region')and t.get('step')==step and t.get('coordinate_unit')=='m']
    if len(matches)!=1:return False
    target=matches[0]
    current=(d.get('volume')or{}).get('sets',[])
    if current and not any(all(t.get(k)==target.get(k)for k in ('id','region','sha256','step','volume_cell_count','bounds'))
                           for t in current):return False
    if packet.get('state')=='paired':
        lift=next(t for t in packet['inventory']if t['id']==packet['roles']['cl'])
        for side in lift['mesh']['sides']:
            boundary=target.get('boundaries',{}).get('b'+str(side['boundary_id']),{})
            if (selection!='r'+str(side['region_id']) or not boundary.get('is_wall') or
                    any(boundary.get(k)!=side.get(k)for k in ('fv_boundary_id','face_count'))):return False
    req=dict(selection=selection,expected_sha256=source,axis=rc['axis'],coord=rc['coord'],normal=rc.get('normal'),include_skin=False)
    raw,receipt=screening.saved(req,prior)
    candidate=dict(d,volume=dict(catalog,sets=[target]))
    plane=screening._freeze(candidate,req,raw,receipt)
    if (plane.get('volume_cell_count')!=target['volume_cell_count'] or plane.get('coordinate_unit')!='m' or
            plane.get('interpolated')is not False or not plane.get('fields')):return False
    previous=prior['run_id']
    candidate['plane_origin']=dict(record=previous,report_sha256=digest,source=source,step=step,
            selection=selection,plane_sha256=receipt['plane_sha256'],kind='verified_history')
    candidate.pop('preview',None)
    candidate.pop('evidence_plot',None)
    review=candidate['first_review']=deepcopy(d['first_review'])
    for name in ('snapshot_note','recovery'):review.pop(name,None)
    review['field']=dict(available=True,kind='slice',label='同源封存截面 / Saved cut',source=selection,
       detail=f"{rc['axis'].upper()} = {rc['coord']} m · {plane['cell_count']} 个相交单元 · 第 {step} 步",
       scope='核对 SIM 摘要、区域、保存步和原截面摘要后复用。')
    review['summary']='已复核同一 SIM 和保存步的历史截面，监视器按当前记录另外核实。'
    try:
        candidate['preview']=screening._bind(candidate,field_preview.render(candidate,plane=plane))
    except (RuntimeError,ValueError,KeyError,IndexError,TypeError,MemoryError,OSError):pass
    d.update(candidate)
    if 'preview' not in candidate:d.pop('preview',None)
    d.pop('evidence_plot',None)
    return True

def cached_plane(d,store):
    """Bounded local search. A matching name is only a search hint."""
    if (store is None or d.get('volume_frame') or d.get('kind')!='STAR-CCM+' or not d.get('desktop_source')
        or not d.get('monitor_review') or d.get('desktop_parent')):return False
    from heapq import nlargest
    budget=64*1024**2
    try:
        candidates=nlargest(200,(f for f in store.glob('*.meta') if f.is_file() and not f.is_symlink()),
                            key=lambda p:p.stat().st_mtime_ns)
    except OSError:return False
    for f in candidates:
        try:
            if f.stat().st_size>=8192 or f.resolve()!=f:continue
            t=json.loads(f.read_bytes())
            if (t.get('op') not in ('analyze','monitor','view','wall') or t.get('id')!=f.stem or
                t.get('name')!=Path(d['path']).name or f.stem==d['run_id'] or
                not re.fullmatch('[a-f0-9]{64}',t.get('sha256',''))):continue
            size=f.with_suffix('.json').stat().st_size
            if size>min(budget,32*1024**2):continue
            budget-=size
            prior,pin=stored(store,f.stem,t['sha256'])
            if recover_plane(d,prior,pin):return True
            del prior
        except (ValueError,RuntimeError,IndexError,TypeError,KeyError,MemoryError,OSError,ArithmeticError):continue
    return False

def analyze_archive(p,key,checksum,store=None):
    progress(1,'只读检查存档与文件摘要')
    d=analyze(p,lambda n,t:progress(2+n*.48,t))
    if checksum and p.suffix.lower()=='.sim':
        import curve_identity
        curve_identity.collapse(d,checksum)
    d.update(run_id=key,project_id=uuid.uuid4().hex,analysis_origin='batch',desktop_version=RELEASE)
    if checksum and p.suffix.lower()=='.sim':
        lean_slice.register(d,p,checksum)
    screening.prepare(d,lambda n,t:progress(53+max(0,n-85)*.9,t),retry_until=time.monotonic()+35)
    if checksum and p.suffix.lower()=='.sim':
        progress(73,'只读关联多边形壁面与网格设置')
        attach_design(d,p,checksum)
    if checksum:need(sha(p)==checksum,'Source changed during analysis. Save a stationary copy first. / 分析期间原件发生变化，请重新读档。')
    d['desktop_source']=checksum
    if not cached_plane(d,store) and d.get('kind')=='STAR-CCM+'and not d.get('volume_frame') and checksum:
        req=screening.default_request(d)
        if req:
            try:
                raw,rc=lean_slice.run(dict(req,include_skin=False),d)
                screening._freeze(d,req,raw,rc)
                mark_plane(d,rc,key)
            except (ValueError,TypeError,RuntimeError,OSError,MemoryError,subprocess.TimeoutExpired)as ex:
                d['paged_reason']=str(ex)[:200]
    with_fields(d,p,store)
    return d

def mark_plane(d,rc,key):
    fr=d['first_review']
    fr.pop('snapshot_note',None)
    fr.update(run_id=key,field=dict(available=True,kind='slice',label='当前截面 / Current section',
              source=rc['selection'],detail=f"{rc['axis']} = {rc['coord']} m · {d['volume_frame']['original_cells']} cells",
              scope='截面和三维壁面单独封存，报告仍按原始保存步核对。'))
    if d.get('desktop_basis'):fr['basis_run']=d['desktop_basis']
    fr['summary']='已封存当前原始体网格截面，可在三维后处理中检查。'
    d.pop('evidence_plot',None)
    d.pop('preview',None)

def supplement(parent,store):
    """Reopen a pre-R2 record without replacing its original evidence.

    Only records in the native history participate. A browser import never
    triggers path resolution, and no user-supplied file is executed.
    """
    d,digest=stored(store,parent)
    surf=d.get('surface')or{}
    checksum=d.get('desktop_source')
    if (d.get('kind')!='STAR-CCM+' or not isinstance(checksum,str) or not re.fullmatch('[0-9a-f]{64}',checksum)):
        return dict(id=parent)
    monitors=(not d.get('monitor_review') and not d.get('aero_review') and
              any(x.get('rule')=='STAR.EXCLUDED' for x in d.get('findings',[])))
    display=(d.get('monitor_review') and not d.get('aero_review') and
             (not surf.get('available') or not d.get('volume_frame')))
    wall=(not d.get('wall_geometry') and surf.get('available') and surf.get('sha256')==checksum and
          'yplus' in (surf.get('available_fields') or surf.get('fields') or []))
    post=not d.get('post_fields') and (surf.get('available') or d.get('volume_frame'))
    if d.get('post_fields') and d.get('desktop_version')==RELEASE and not display and d.get('engineering_native_wire'):return dict(id=parent)
    if not monitors and not wall and not display and not post:return dict(id=parent)
    op='monitor' if monitors else 'view' if display or post else 'wall'
    key=hashlib.sha256((RELEASE+'-'+op+'-'+parent+'-'+digest).encode()).hexdigest()[:32]
    if (store/(key+'.meta')).is_file():
        existing,_=stored(store,key)
        need(existing.get(op+'_parent')==parent and existing.get('parent_sha256')==digest and
             existing.get('desktop_source')==checksum,'Unexpected history reference')
        return dict(id=key)
    # Only visit a local regular SIM file already listed in the evidence.
    raw=d.get('path')
    if not isinstance(raw,str)or raw.replace('\\','/').startswith('//')or not Path(raw).is_absolute():
        return dict(id=parent)
    p=Path(raw)
    if p.suffix.lower()!='.sim' or not any(x.get('path')==p.name and x.get('sha256')==checksum for x in d.get('evidence',[])):
        return dict(id=parent)
    try:
        p=local_path(p)
        if not p.is_file()or sha(p)!=checksum:return dict(id=parent)
        if monitors:
            # Re-read the same identified SIM. Never splice histories into a
            # stale result, or change old cuts, exported reports or receipts.
            updated=analyze_archive(p,key,checksum,store)
            if not updated.get('monitor_review_wire'):return dict(id=parent)
            need(sha(store/(parent+'.json'))==digest,'Parent record changed during verification')
            updated.update(monitor_parent=parent,parent_sha256=digest)
            return save_record(updated,key,store,op)
        if display or post:
            changed=attach_display_wall(d,p,checksum)
            if changed:attach_wall_geometry(d,p,checksum)
            changed=cached_plane(d,store) or changed
            if not (changed or post) or sha(p)!=checksum:return dict(id=parent)
            need(sha(store/(parent+'.json'))==digest,'Parent record changed during verification')
            d.setdefault('desktop_basis',parent)
            d.update(view_parent=parent,parent_sha256=digest,desktop_version=RELEASE,run_id=key)
            for name in ('volume_frame','first_review','preview','evidence_plot'):
                if isinstance(d.get(name),dict) and d[name].get('run_id')==parent:d[name]['run_id']=key
            with_fields(d,p,store)
            return save_record(d,key,store,op)
        attach_design(d,p,checksum)
        if d.get('wall_geometry',{}).get('state') not in ('ok','partial') or sha(p)!=checksum:
            return dict(id=parent)
    except (OSError,ValueError,RuntimeError,MemoryError):
        return dict(id=parent)
    need(sha(store/(parent+'.json'))==digest,'Parent record changed during verification')
    d.setdefault('desktop_basis',parent)
    d.update(wall_parent=parent,parent_sha256=digest,desktop_version=RELEASE,run_id=key)
    for k in ('volume_frame','first_review','preview'):
        if isinstance(d.get(k),dict)and d[k].get('run_id')==parent:d[k]['run_id']=key
    with_fields(d,p,store)
    return save_record(d,key,store,'wall')

def run(q,store):
    key=uuid.uuid4().hex
    store.mkdir(exist_ok=True,parents=True)
    if q['op']=='diagnose':return preserve(q,store)
    if q['op']=='reopen':return supplement(q['id'],store)
    if q['op']=='cache':
        folder=store.parent/'Cache'/'Post'
        need(folder.resolve()==folder,'缓存路径异常。')
        if folder.exists():
            import volume_job
            post_fields.stencil.trim(folder,'',limit=0)
            volume_job.trim(folder,limit=0)
        return dict(id='cleared')
    if q['op']=='export':
        parent=q['id']
        d,h=stored(store,parent,q.get('sha256'))
        quality_only(d)
        rec=read_receipt(store,parent,h,q.get('signature'))
        if rec:d['diagnosis']=rec
        target=Path(q['target'])
        need(target.is_absolute() and target.suffix.lower()=='.json' and target.resolve()==target
             and not str(target).replace('\\','/').startswith('//')and ':'not in os.path.splitdrive(str(target))[1]
             and not target.is_relative_to(store),'Choose a new local JSON destination outside History.')
        write_json(target,d)
        return dict(id=parent)
    if q['op']=='analyze':
        p=local_path(Path(q['path']))
        need((p.is_file() and (p.suffix.lower() in ('.sim','.vtu','.vtk','.foam') or p.name in ('star-run.json','star-export.json')))
             or (p.is_dir() and (p/'system/controlDict').is_file()),'Select a saved case or a supported STAR export manifest / 请选择已保存的工程或支持的 STAR 导出清单')
        checksum=sha(p)if p.is_file()else None
        d=analyze_archive(p,key,checksum,store)
    elif q['op'] in ('cut','gradients','spatial','array','qualitycsv'):
        parent=q['id']
        d,h=stored(store,parent,q.get('sha256'))
        source=local_path(Path(d['path']))
        if d.get('desktop_source'):need(sha(source)==d['desktop_source'],'Source changed. Import the current file again. / 原档已变化，请重新导入。')
        verify_evidence(d,source)
        if q['op']=='qualitycsv':
            import volume_job
            folder=store.parent/'Exports'
            need(folder==folder.resolve(),'导出位置不能是链接。')
            folder.mkdir(exist_ok=True)
            dest=folder/('CFDLens-quality-'+key+'.csv')
            rows=volume_job.export_quality(d,source,q['study'],store.parent/'Cache'/'Post',dest,
                       lambda n,t,p:progress(n,'分块导出完整异常单元坐标'))
            return dict(id=parent,name=dest.name,step=rows)
        if q['op']=='spatial':
            import volume_job
            def status(n,t,peak):
                progress(max(2,min(94,int(n*.91))),dict(adjacency='建立实际面邻接',columns='核对壁面至核心网格的层柱',
                    quality='全体网格质量统计',locate='定位三维种子',rk2='追踪速度场与跨面记录',
                    vertex='共享顶点插值',march='在实际体单元内提取等值面').get(t,'三维网格与字段核验')+' · '+str(peak)+' MiB')
            status(3,'begin',0)
            volume_job.attach(d,source,q['study'],store.parent/'Cache'/'Post',status)
            d.update(run_id=key,desktop_version=RELEASE,spatial_parent=parent,parent_sha256=h,spatial_operation=q['study']['task'])
            for k in ('volume_frame','first_review','preview','evidence_plot'):
                if isinstance(d.get(k),dict)and d[k].get('run_id')==parent:d[k]['run_id']=key
            return save_record(d,key,store,'spatial')
        if q['op']=='gradients':
            need(d.get('kind')=='STAR-CCM+' and d.get('volume_frame') and source.suffix.lower()=='.sim','需先取得原始 SIM 截面。')
            d.update(run_id=key,desktop_version=RELEASE,gradient_parent=parent,parent_sha256=h)
            for k in ('volume_frame','first_review','preview','evidence_plot'):
                if isinstance(d.get(k),dict)and d[k].get('run_id')==parent:d[k]['run_id']=key
            with_fields(d,source,store,True)
            post=d.get('post_fields') or {}
            need(post.get('plane')and not post.get('notes',{}).get('stencil'),post.get('notes',{}).get('stencil','三维差分没有足够证据。'))
            return save_record(d,key,store,'gradients')
        if q['op']=='array':
            where=q.get('study')
            need(isinstance(where,dict),'缺少阵列设置')
            axis=where.get('axis');normal=where.get('normal',[]);positions=where.get('positions')
            need(isinstance(positions,list)and 1<=len(positions)<=7 and all(type(t)in(int,float)and math.isfinite(t)for t in positions)
                and len(set(positions))==len(positions)and axis in ('x','y','z','n')and isinstance(normal,list)and len(normal)==3,
                '必须给出 1 至 7 个互异的截面位置。')
        else:
            axis=q['axis'];positions=[float(q['coord'])];normal=q.get('normal','').split(',') if axis=='n' else []
        d.pop('spatial_operation',None)
        d.pop('gradient_parent',None)
        stamps=[]
        for slot,coordinate in enumerate(positions):
            if len(positions)>1:progress(5+slot*80//len(positions),f'实际截面 {slot+1} / {len(positions)}')
            req=screening.default_request(d)
            need(req,'No volume data')
            req.update(axis=axis,coord=coordinate,include_skin=False)
            if req['axis']=='n':
                n=[float(x)for x in normal]
                need(len(n)==3 and all(math.isfinite(v)for v in n) and math.isfinite(math.hypot(*n)) and math.hypot(*n)>0,'Use a nonzero normal vector.')
                req['normal']=[v/math.hypot(*n)for v in n]
            cut_api.validate(req)
            progress(4,'定位真实三维体网格与截面')
            if d.get('kind')=='STAR-CCM+' and source.suffix.lower()=='.sim' and source.stat().st_size<=512*1024**2:
                raw,rc=lean_slice.run(req,d)
            else:
                raw,rc=cut_api.run(req,d)
            post_fields.retain_section(d)
            d.setdefault('desktop_basis',parent)
            d.update(run_id=key,desktop_parent=parent,desktop_version=RELEASE)
            screening._freeze(d,req,raw,rc)
            d.pop('plane_origin',None)
            if not d.get('post_fields',{}).get('wall') and d.get('kind')=='STAR-CCM+' and d.get('monitor_review') and attach_display_wall(d,source,d.get('desktop_source')):
                attach_wall_geometry(d,source,d['desktop_source'])
                need(sha(source)==d['desktop_source'],'Source changed during section read')
            mark_plane(d,rc,key)
            with_fields(d,source,store)
            stamps.append(rc['plane_sha256'])
        if q['op']=='array':
            kept={d['volume_frame']['receipt']['plane_sha256']}|{r['plane_sha256']for r in d.get('post_sections',[])}
            need(set(stamps)<=kept and len(set(stamps))==len(stamps),'未能完整保留阵列，原记录不受影响。请减少截面数量。')
            d['array_receipt']=dict(axis=axis,locations=positions,hashes=stamps,source=d['desktop_source'])
    else:raise ValueError('Unknown operation')
    return save_record(d,key,store,q['op'])

def save_record(d,key,store,operation):
    progress(96,'封存记录并校验摘要')
    quality_only(d)
    row=dict(id=key,name=Path(d['path']).name,verdict=d['verdict'],op=operation,version=RELEASE)
    dest=store/(key+'.json')
    temp=dest.with_suffix('.tmp')
    write_json(temp,d)
    need(temp.stat().st_size<=LIMIT,'Desktop report exceeds the 128 MiB limit / 报告超出本机读取上限')
    row['sha256']=sha(temp)
    temp.rename(dest)
    meta=dest.with_suffix('.part')
    write_json(meta,row)
    meta.rename(dest.with_suffix('.meta'))
    return row
if __name__=='__main__':
    try:
        line=sys.stdin.buffer.readline(2*1024**2+1)
        need(len(line)<=2*1024**2,'Request too large')
        request=json.loads(line.decode('utf-8-sig'))
        record=run(request,Path(sys.argv[1]).resolve())
    except Exception as exc:
        print(json.dumps(dict(error=str(exc)[:360]or type(exc).__name__)));sys.exit(1)
    print(json.dumps(record))
