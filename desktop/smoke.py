"""Verify the distributed worker on a generated 3D scalar/vector volume."""
from pathlib import Path
import subprocess,sys,tempfile,json,hashlib,zipfile
app=Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory()as temp:
 root=Path(temp).resolve(strict=True)
 grid=root/'box.vtk'
 n=6
 points=[(x,y,z) for z in range(n+1)for y in range(n+1)for x in range(n+1)]
 def i(x,y,z):return x+(n+1)*(y+(n+1)*z)
 def lines(items):return '\n'.join(' '.join(map(str,p)) for p in items)+'\n'
 cells=[[8]+[i(x+a,y+b,z+c)for c in (0,1)for a,b in [(0,0),(1,0),(1,1),(0,1)]]for z in range(n)for y in range(n)for x in range(n)]
 grid.write_bytes(('# vtk DataFile Version 3.0\nCFDLens test\nASCII\nDATASET UNSTRUCTURED_GRID\nPOINTS %d double\n'%len(points)+lines(points)+'CELLS %d %d\n'%(len(cells),9*len(cells))+lines(cells)+'CELL_TYPES %d\n'%len(cells)+'12\n'*len(cells)+'CELL_DATA %d\n'%len(cells)+'SCALARS pressure double 1\nLOOKUP_TABLE default\n'+''.join(str(j)+'\n'for j in range(len(cells)))+'VECTORS velocity double\n'+'1 0 0\n'*len(cells)).encode('ascii'))
 def run(inp):
  p=subprocess.run([str(app/'runtime/python.exe'),'-I','-B','-X','utf8','worker.py',str(root/'records')],input=json.dumps(inp).encode(),capture_output=True,cwd=app,timeout=90)
  data=json.loads(p.stdout)
  if p.returncode:raise RuntimeError(data)
  return json.loads((root/'records'/(data['id']+'.json')).read_bytes())
 h=hashlib.sha256(grid.read_bytes()).hexdigest()
 a=run(dict(op='analyze',path=str(grid)))
 print(a['kind'],str(a.get('first_review',{}).get('snapshot_note'))[:150],str(a.get('volume_frame',{}).get('original_cells')))
 if not a.get('volume_frame'):raise ValueError(str(a['findings'])[:650])
 b=run(dict(op='cut',axis='y',coord='2.25',normal='0,1,0',id=a['run_id']))
 assert a['run_id']!=b['run_id'] and b['volume_frame']['original_cells']==36 and b['volume_frame']['receipt']['coord']==2.25
 assert hashlib.sha256(grid.read_bytes()).hexdigest()==h
 grid.write_bytes(grid.read_bytes()+b'\n')
 try:run(dict(op='cut',axis='y',coord='1.25',id=a['run_id']))
 except RuntimeError as e:assert 'Source changed' in str(e)
 else:raise AssertionError('changed input accepted')
 print('PASS: VTK import, 36 cells on requested plane, distinct history, unchanged source, stale source rejection.')

# Re-export an older record without damaging physical maxima or monitor samples.
with tempfile.TemporaryDirectory() as temp:
 root=Path(temp).resolve(strict=True)/'History'
 root.mkdir()
 key='a'*32
 archive=root/(key+'.json')
 legacy={'run_id':key,'curves':[{'points':[[1,0.2]]}],'aero_review':{'score':10,'maximum':200,'items':[{'status':'PASS','points':10,'observed':'ok'}],'pressure_screen':{'maximum':1.4}}}
 archive.write_bytes(json.dumps(legacy).encode())
 target=root.parent/'new.json'
 p=subprocess.run([str(app/'runtime/python.exe'),'-I','-B','-X','utf8','worker.py',str(root)],input=json.dumps(dict(op='export',id=key,target=str(target))).encode(),capture_output=True,cwd=app,timeout=40)
 assert p.returncode==0,(p.stdout[:350],p.stderr[:350])
 assert json.loads(archive.read_bytes())==legacy
 redone=json.loads(target.read_bytes())
 assert redone['curves']==legacy['curves']
 assert redone['aero_review']=={'items':[{'status':'PASS','observed':'ok'}],'pressure_screen':{'maximum':1.4}}
 audit=dict(schema='CFDLens.Diagnosis/1',level='L2',version='0.4.1',designApproval=False,changesApplied=False,solverStarted=False,issues=[])
 signature=hashlib.sha256(archive.read_bytes()).hexdigest()
 def send(obj):
  return subprocess.run([str(app/'runtime/python.exe'),'-I','-B','-X','utf8','worker.py',str(root)],input=json.dumps(obj).encode(),capture_output=True,cwd=app,timeout=40)
 info=dict(op='diagnose',id=key,audit=audit,sha256=signature)
 assert send(dict(info,sha256='1'*64)).returncode!=0
 assert send(dict(info,audit=dict(audit,designApproval=True))).returncode!=0
 a=send(info)
 assert a.returncode==0
 first=json.loads(a.stdout)['signature']
 assert send(dict(op='export',id=key,target=str(root.parent/'verified.json'),sha256=signature)).returncode==0
 verified=json.loads((root.parent/'verified.json').read_bytes())
 assert verified['diagnosis']['analysis']==audit and verified['diagnosis']['input_sha256']==signature
 assert verified['diagnosis']['receipt_sha256']==first
 alt=dict(audit,scope='Another scope')
 second=json.loads(send(dict(info,audit=alt,language='zh')).stdout)['signature']
 assert second!=first
 for token,expected in [(first,audit),(second,alt)]:
  dest=root.parent/(token+'.json')
  assert send(dict(op='export',id=key,signature=token,target=str(dest),sha256=signature)).returncode==0
  assert json.loads(dest.read_bytes())['diagnosis']['analysis']==expected
 assert json.loads(archive.with_suffix('.diagnosis').read_bytes())['analysis']==alt
 change=root/(key+'.'+first+'.diagnosis')
 change.write_bytes(change.read_bytes().replace(b'L2',b'L1'))
 assert send(dict(op='export',id=key,signature=first,target=str(root.parent/'corrupt.json'),sha256=signature)).returncode!=0
 assert send(dict(op='export',id=key,target=str(root/'in-history.json'))).returncode!=0
 assert send(dict(op='export',id=key,target=str(target))).returncode!=0
 assert json.loads(archive.read_bytes())==legacy
 print('PASS: historical records preserved, individual observations and physical maxima retained')
