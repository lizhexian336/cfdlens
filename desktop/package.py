"""Clean Windows x64 distribution. Pass fresh build dir, output dir."""
from pathlib import Path
import sys,subprocess,os,hashlib,zipfile,shutil,tempfile,json
here=Path(__file__).resolve().parent
src=Path(sys.argv[1]).resolve()
out=Path(sys.argv[2]).resolve()
out.mkdir(exist_ok=True)
def sha(f):return hashlib.sha256(f.read_bytes()).hexdigest()
def check(ok,why):
 if not ok:raise ValueError(why)
check(not(src/'LocalData').exists(),'Only package a fresh build')
for name in ('CFDLens.exe','worker.py','engine/core.pyc','engine/mesh_archive.py','engine/wall_geometry.py','engine/adapters/monitor_links.py','engine/polygon_wall.py','engine/Stencil.exe','engine/post_fields.py','engine/native_stencil.py','engine/lean_slice.py','engine/native_sections.py','engine/engineering_meta.py','engine/curve_identity.py','engine/flight_fields.py','engine/volume_job.py','ui/rotor.js','ui/flight-ui.js','ui/duct-core.js','ui/report-files.js','ui/engineering-table.js','ui/engineering-ui.js','ui/knowledge-pack.js','ui/wall-feedback.js','ui/wall-ui.js','ui/wall-feedback.css','ui/app.js','ui/mesh.js','ui/mesh-ui.js','ui/mesh-ui.css','ui/mesh-plots.js','ui/mesh-design.js','ui/mesh-report.js','runtime/python.exe','runtime/LICENSE.txt','WebView2-LICENSE.txt','WebView2-NOTICE.txt'):
 check((src/name).is_file(),name)
subprocess.run([str(src/'runtime/python.exe'),'-I','-B','-X','utf8','-c',"import sys;sys.path.insert(0,'engine');import core,curve_identity,flight_fields,volume_job,wall_geometry,polygon_wall,engineering_meta,native_sections,native_stencil,post_fields,lean_slice,adapters.cut_worker,adapters.volume_star,adapters.screening,adapters.aero_metrics,adapters.wall_archive,adapters.volume_vtk,adapters.volume_foam"],cwd=src,check=True)
shutil.copyfile(here/'START-AERO.md',src/'START-HERE.md')
files=[p for p in src.rglob('*') if p.is_file()]
blocked={'.sim','.key','.pem','.sqlite','.db','.csv','.log','.meta','.json','.jsonl','.diagnosis','.record','.vtk','.vtu','.foam','.pdf'}
check(all(p.suffix.lower() not in blocked and not p.is_symlink() and p.resolve()==p for p in files),'Unexpected member')
check('"private":true'not in (src/'ui/knowledge-pack.js').read_text('utf8'),'Private library detected')
static=json.loads((here.parent/'release/web-files.json').read_text('utf8'))
check({p.relative_to(src/'ui').as_posix()for p in (src/'ui').rglob('*')if p.is_file()}==set(static),'Unexpected UI payload')
check(not any(p.name.lower()=='localdata' for p in src.rglob('*')),'Private history detected')
files=[p for p in files if p != src/'SHA256SUMS.txt']
items={p.relative_to(src).as_posix():sha(p) for p in files}
manifest=src/'SHA256SUMS.txt';manifest.write_bytes(''.join(v+'  '+k+'\n'for k,v in sorted(items.items())).encode())
version=(here/'VERSION').read_text('utf8').strip()
check(len(version.split('.'))==3 and all(s.isascii() and s.isdigit() for s in version.split('.')), 'Invalid VERSION')
check(('AssemblyVersion("'+version+'.0")') in (here/'Desktop.cs').read_text('utf8'), 'Desktop assembly and VERSION disagree')
check(('Desktop '+version+' · Aero') in (src/'ui/index.html').read_text('utf8'), 'Desktop UI and VERSION disagree')
prefix=f'CFDLens-Desktop-{version}-win-x64'
target=out/(prefix+'.zip');exe=out/(prefix+'-Extract.exe')
with zipfile.ZipFile(target,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6)as z:
 for p in sorted(files+[manifest]):z.write(p,p.relative_to(src).as_posix())
with zipfile.ZipFile(target)as z:
 check(not z.testzip() and len(z.infolist())==len(items)+1,'CRC')
 for key,value in items.items():check(hashlib.sha256(z.read(key)).hexdigest()==value,key)
compiler=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
with tempfile.TemporaryDirectory() as tmp:
 code=Path(tmp)/'extract.cs'
 code.write_bytes((here/'Extract.cs').read_text('utf8').replace('REPLACE_HASH',sha(target)).encode())
 subprocess.run([str(compiler),'/nologo','/codepage:65001','/target:winexe','/platform:x64','/optimize+','/r:System.Windows.Forms.dll','/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll','/resource:'+str(target)+',payload','/out:'+str(exe),str(code)],check=True)
subprocess.run([str(exe),'--verify'],check=True,timeout=60)
(out/'SHA256SUMS.txt').write_bytes(''.join(sha(x)+'  '+x.name+'\n'for x in (exe,target)).encode())
print('PASS',len(items),'files checked; no user library; payload SHA-256 verified')
