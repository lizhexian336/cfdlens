"""CFDLens Desktop. One isolated operation per process. Local input only."""
from pathlib import Path
import sys,json,uuid,os,hashlib,re,time,math
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'engine'))
from core import analyze
from adapters import screening,cut_api
from model import sha,local_path
def need(ok,msg):
 if not ok:raise ValueError(msg)
def quality_only(d):
 # Preserve physical maxima and time-series points. Strip only obsolete rating fields.
 r=d.get('aero_review')
 if isinstance(r,dict):
  for key in ('score','maximum'):r.pop(key,None)
  for item in r.get('items',[]):item.pop('points',None)
 return d
def run(q,store):
 key=uuid.uuid4().hex
 store.mkdir(exist_ok=True,parents=True)
 if q['op']=='export':
  parent=q['id'];need(re.fullmatch('[a-f0-9]{32}',parent),'Invalid record')
  path=store/(parent+'.json')
  need(path.resolve()==path and path.stat().st_size<128*1024**2,'Invalid report')
  d=quality_only(json.loads(path.read_bytes()))
  need(d['run_id']==parent,'History mismatch')
  target=Path(q['target'])
  need(target.suffix.lower()=='.json' and target.resolve()==target,'Choose a local JSON destination')
  with target.open('x',encoding='utf8')as f:json.dump(d,f,ensure_ascii=False,allow_nan=False,separators=(',',':'))
  return dict(id=parent)
 if q['op']=='analyze':
  p=local_path(Path(q['path']))
  need((p.is_file() and p.suffix.lower() in ('.sim','.vtu','.vtk','.foam')) or (p.is_dir() and (p/'system/controlDict').is_file()),'Select a saved SIM, VTK, VTU or OpenFOAM case.')
  checksum=sha(p)if p.is_file()else None
  d=analyze(p)
  d.update(run_id=key,project_id=uuid.uuid4().hex,analysis_origin='batch',desktop_version='0.2.1')
  screening.prepare(d,lambda *args:None,retry_until=time.monotonic()+35)
  if checksum:need(sha(p)==checksum,'Source changed during analysis. Save a stationary copy first.')
  d['desktop_source']=checksum
 elif q['op']=='cut':
  parent=q['id'];need(re.fullmatch('[a-f0-9]{32}',parent),'Invalid record')
  path=store/(parent+'.json')
  need(path.resolve()==path and path.stat().st_size<128*1024**2,'Invalid local report')
  d=json.loads(path.read_bytes())
  need(d['run_id']==parent,'History mismatch')
  source=local_path(Path(d['path']))
  if d.get('desktop_source'):need(sha(source)==d['desktop_source'],'Source changed. Import the current file again.')
  req=screening.default_request(d)
  need(req,'No volume data')
  req.update(axis=q['axis'],coord=float(q['coord']),include_skin=False)
  if req['axis']=='n':
   n=[float(x)for x in q['normal'].split(',')]
   need(len(n)==3 and all(math.isfinite(v)for v in n) and math.hypot(*n)>0,'Use a nonzero normal vector.')
   req['normal']=[v/math.hypot(*n)for v in n]
  cut_api.validate(req)
  raw,rc=cut_api.run(req,d)
  d.update(run_id=key,desktop_parent=parent)
  screening._freeze(d,req,raw,rc)
  d.pop('preview',None)
  d['first_review']['run_id']=key
 else:raise ValueError('Unknown operation')
 quality_only(d)
 row=dict(id=key,name=Path(d['path']).name,verdict=d['verdict'],op=q['op'])
 dest=store/(key+'.json')
 with dest.with_suffix('.tmp').open('x',encoding='utf8') as f:json.dump(d,f,ensure_ascii=False,allow_nan=False,separators=(',',':'))
 dest.with_suffix('.tmp').rename(dest)
 with dest.with_suffix('.meta').open('x',encoding='utf8')as f:json.dump(row,f,ensure_ascii=False)
 return row
if __name__=='__main__':
 try:
  request=json.loads(sys.stdin.buffer.readline(65537).decode('utf-8-sig'))
  record=run(request,Path(sys.argv[1]).resolve())
 except Exception as exc:
  print(json.dumps(dict(error=str(exc)[:360]or type(exc).__name__)));sys.exit(1)
 print(json.dumps(record))
