"""Verify the distributed worker on a generated 3D scalar/vector volume."""
from pathlib import Path
import subprocess,sys,tempfile,json,hashlib,zipfile
app=Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory()as temp:
 root=Path(temp)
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
