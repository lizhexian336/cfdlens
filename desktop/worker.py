"""Offline reader. One bounded request per process, local destinations only."""
from pathlib import Path
import sys,json,uuid,os,hashlib,re,time,math
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'engine'))
from core import analyze
from adapters import screening,cut_api
from model import sha,local_path,check_path
import mesh_archive

RELEASE='0.3.0'
LIMIT=128*1024**2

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

def run(q,store):
    key=uuid.uuid4().hex
    store.mkdir(exist_ok=True,parents=True)
    if q['op']=='diagnose':return preserve(q,store)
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
        d=analyze(p)
        d.update(run_id=key,project_id=uuid.uuid4().hex,analysis_origin='batch',desktop_version=RELEASE)
        screening.prepare(d,lambda *args:None,retry_until=time.monotonic()+35)
        if checksum and p.suffix.lower()=='.sim':
            # Resolve active mesh controls independently of the solution fields.
            # Keep settings attached to the exact, unmodified file that was read.
            mesh=mesh_archive.extract(p,checksum)
            wire=json.dumps(mesh,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False)
            d['mesh_controls']=mesh
            d['mesh_controls_sha256']=hashlib.sha256(wire.encode('utf8')).hexdigest()
            d['mesh_controls_wire']=wire
        if checksum:need(sha(p)==checksum,'Source changed during analysis. Save a stationary copy first. / 分析期间原件发生变化，请重新读档。')
        d['desktop_source']=checksum
    elif q['op']=='cut':
        parent=q['id']
        d,h=stored(store,parent,q.get('sha256'))
        source=local_path(Path(d['path']))
        if d.get('desktop_source'):need(sha(source)==d['desktop_source'],'Source changed. Import the current file again. / 原档已变化，请重新导入。')
        verify_evidence(d,source)
        req=screening.default_request(d)
        need(req,'No volume data')
        req.update(axis=q['axis'],coord=float(q['coord']),include_skin=False)
        if req['axis']=='n':
            n=[float(x)for x in q['normal'].split(',')]
            need(len(n)==3 and all(math.isfinite(v)for v in n) and math.isfinite(math.hypot(*n)) and math.hypot(*n)>0,'Use a nonzero normal vector.')
            req['normal']=[v/math.hypot(*n)for v in n]
        cut_api.validate(req)
        raw,rc=cut_api.run(req,d)
        d.setdefault('desktop_basis',parent)
        d.update(run_id=key,desktop_parent=parent,desktop_version=RELEASE)
        screening._freeze(d,req,raw,rc)
        d.pop('preview',None)
        fr=d['first_review']
        fr.pop('snapshot_note',None)
        fr['run_id']=key
        fr['basis_run']=d['desktop_basis']
        fr['field']=dict(available=True,kind='slice',label='Current section / 当前截面',source=req['selection'],
                         detail=f"{rc['axis']} = {rc['coord']} m · {d['volume_frame']['original_cells']} cells",
                         scope='Only the field view was updated. Force checks refer to the original saved state.')
    else:raise ValueError('Unknown operation')
    quality_only(d)
    row=dict(id=key,name=Path(d['path']).name,verdict=d['verdict'],op=q['op'],version=RELEASE)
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
