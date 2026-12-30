import json
from pathlib import Path
import hashlib,zipfile,sys,os,shutil,subprocess,urllib.request,re
base=Path(__file__).resolve().parent
repo=Path(sys.argv[1]).resolve()
dest=Path(sys.argv[2]).resolve()
dest.mkdir(parents=True,exist_ok=False)
def verified(file,url,h):
 path=base/file
 if not path.is_file():urllib.request.urlretrieve(url,path)
 if hashlib.sha256(path.read_bytes()).hexdigest()!=h:raise ValueError(file)
 return path
py=verified('python.zip','https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip','4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3')
sdk=verified('webview.nupkg','https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg','ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b')
with zipfile.ZipFile(py)as z:z.extractall(dest/'runtime')
with zipfile.ZipFile(sdk)as z:
 for rel in ['lib/net462/Microsoft.Web.WebView2.WinForms.dll','lib/net462/Microsoft.Web.WebView2.Core.dll','runtimes/win-x64/native/WebView2Loader.dll','LICENSE.txt','NOTICE.txt']:
  (dest/(('WebView2-'if rel.endswith('.txt')else '')+Path(rel).name)).write_bytes(z.read(rel))
if hashlib.sha256((base/'engine.zip').read_bytes()).hexdigest()!='f233c9a2a303a33953e95588d8ea3fdd3bbf9d8dfc17071c637ff25a7576290a':
 raise ValueError('Unexpected desktop reader build')
with zipfile.ZipFile(base/'engine.zip')as z:
 assert all(re.fullmatch(r'[A-Za-z_0-9/]+\.pyc',p)for p in z.namelist())
 z.extractall(dest/'engine')
shutil.copyfile(base/'mesh_archive.py',dest/'engine'/'mesh_archive.py')
shutil.copyfile(base/'wall_geometry.py',dest/'engine'/'wall_geometry.py')
shutil.copyfile(base/'monitor_links.py',dest/'engine'/'adapters'/'monitor_links.py')
shutil.copyfile(base/'polygon_wall.py',dest/'engine'/'polygon_wall.py')
for mod in ('post_fields','native_stencil','lean_slice','native_sections','engineering_meta','curve_identity','flight_fields','volume_job'):
 shutil.copyfile(base/(mod+'.py'),dest/'engine'/(mod+'.py'))
shutil.copyfile(base/'worker.py',dest/'worker.py')
ui=dest/'ui';ui.mkdir()
for name in json.loads((repo/'release/web-files.json').read_text('utf8')):
 shutil.copyfile(repo/name,ui/name)
page=(ui/'index.html').read_text('utf8')
page=re.sub('<a class="ghlink".*?</a>','',page)
page=re.sub(r'<div class="desktopLink">.*?</details>', '', page, count=1, flags=re.S)
page=re.sub(r'<a id="simLink".*?</a>', '', page)
page=page.replace('Web v0.4.0','Desktop 0.4.0 · Aero').replace('<main class="wide">','''<main class="wide">
<section id="desktop">
<div class="deskline"><button id="dselect" class="solid">Analyze CFD case</button><button id="dfolder">OpenFOAM</button>
<select id="dlist" aria-label="History" hidden></select><button id="dopen" hidden>History</button><button id="dexport" hidden>JSON</button><button id="dpdf">PDF</button>
<button id="dexports">Exports</button><span id="dprogress" role="status"></span></div>
<div id="dtask" hidden><progress max="100" id="dbar"></progress><span id="dphase"></span><span id="dusage"></span><button id="dcancel">取消读取</button></div>
<div id="ddesc"></div><div id="derror" role="alert"></div>
<details id="ddetails" hidden><summary><b id="dstatus"></b>　<span id="dinfo"></span></summary><div id="dsource"></div><div id="dgap"></div><div id="ddetail"></div></details>
<div id="dslice" class="deskline" hidden>
<select id="daxis" aria-label="Section axis"><option value="x">X</option><option value="y">Y</option><option value="z">Z</option><option value="n">Oblique</option></select>
<input id="dnormal" value="1,1,0" aria-label="Normal" hidden><input type="number" step="any" id="dcoord" aria-label="Position">
<span id="dspan"></span><button id="drandom"></button><button id="dcut" class="solid"></button></div></section>''')
(ui/'index.html').write_text(page,encoding='utf8')
s=(ui/'app.js').read_text('utf8').replace('0.1.0','0.4.0').replace('v0.4.0','v0.4.0')
s=s.replace("The preview does not open .sim files directly.","For SIM use Analyze CFD case.").replace("浏览器版本不能直接打开 .sim。","SIM 请使用上方专用入口。").replace("浏览器版未复核实验","未独立核实实验").replace("浏览器版读取什么","桌面版读取什么")
s=s.replace('Direct SIM access, new section extraction, solver execution, archived workflows and detailed engineering diagnostics stay in the separate desktop workbench.','Analyze CFD case reads supported local archives. Desktop sections and engineering checks require suitable data. No solver is launched.').replace('直接读 SIM、新切面、求解、历史库和详细工程诊断保留在独立的桌面工作台。','使用上方一键工程分析 按钮读取存档。适用的工程可取面和复核。不会启动求解器。')
s=s.replace('The browser version does not open .sim files directly.','For SIM use Analyze CFD case.').replace('The viewer does not open .sim files directly.','For SIM use Analyze CFD case.').replace('浏览器版不能直接打开 .sim。','SIM 请使用上方专用入口。')
assert s.rstrip().endswith('})();')
s=re.sub(r"   text\('zipText',.*?(?=   document.documentElement.lang=zh)", "", s, count=1, flags=re.S)
s=s.replace('CFDLens Web 0.4.0', 'CFDLens Desktop 0.4.0')
s=s.replace("function showQuality(){", "function showQuality(){ if(code==='custom'){$('screenCard').hidden=true;return}")
s=s.rstrip()[:-5]+'\n'+(base/'bridge.js').read_text('utf8')+'\n})();'
(ui/'app.js').write_text(s,encoding='utf8')
with (ui/'style.css').open('a',encoding='utf8')as f:f.write("""
#desktop{margin-top:16px;background:#fff;border:1px solid #d2dfe5;border-radius:12px;padding:14px 18px;font-size:14px}
.deskline{display:flex;align-items:center;flex-wrap:wrap;gap:9px}.deskline input{padding:7px 9px;border:1px solid #b8ccd6;border-radius:6px;max-width:150px}
#ddesc,#dsource,#dspan{color:#476071;font-size:13px;margin:5px 0;overflow-wrap:anywhere}
#derror,#dgap{white-space:pre-wrap;color:#9e4008;overflow-wrap:anywhere}
#ddetail{max-height:260px;overflow:auto}.desktopRow{font-size:14px;border-top:1px solid #dde5ea;padding:8px;overflow-wrap:anywhere}
#dstatus{color:#0a675c}#dslice{padding-top:9px}#dlist{max-width:min(410px,100%)}#dprogress{overflow-wrap:anywhere}
#dtask:not([hidden]){display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:12px;background:#edf7f8;border-radius:8px;margin-top:8px}
#dbar{accent-color:#087365;flex:1 1 110px;max-width:300px}#dphase{font-weight:600;color:#195163}#dusage{font-size:13px;color:#415e70}
#dcancel{margin-left:auto;color:#933c24}#desktop:has(#dtask:not([hidden])){position:sticky;top:0;z-index:18}
""")
compiler=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
subprocess.run([str(compiler),'/nologo','/codepage:65001','/target:exe','/platform:x64','/optimize+',
                '/r:System.Web.Extensions.dll','/out:engine\\Stencil.exe',str(base/'Stencil.cs'),str(base/'VolumeTopology.cs'),str(base/'VolumeQuality.cs'),str(base/'Trajectories.cs'),str(base/'Isosurfaces.cs')],cwd=dest,check=True)
subprocess.run([str(compiler),'/nologo','/codepage:65001','/target:winexe','/platform:x64','/optimize+','/nowarn:0649','/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/r:System.Web.Extensions.dll','/r:Microsoft.Web.WebView2.WinForms.dll','/r:Microsoft.Web.WebView2.Core.dll','/out:CFDLens.exe',str(base/'Desktop.cs')],cwd=dest,check=True)
print(dest)
