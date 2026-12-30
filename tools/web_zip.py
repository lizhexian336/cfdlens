"""Build a static-only archive. Keep desktop binaries and user files out."""
import json,sys,re,zipfile
from pathlib import Path
files=json.loads(Path('release/web-files.json').read_text('utf8'))
assert len(set(files))==len(files)==63
with zipfile.ZipFile(sys.argv[1],'x',zipfile.ZIP_DEFLATED)as out:
    for name in sorted(files):
        assert re.fullmatch(r'[a-z0-9-]+\.(?:js|css|html|svg)',name)
        p=Path(name)
        assert p.is_file() and not p.is_symlink()
        out.writestr(name,p.read_bytes().replace(b'\r\n',b'\n'))
    out.writestr('.nojekyll',b'')
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    assert b'CFDLens-Desktop-0.4.0-win-x64.zip' in z.read('index.html')
    assert b'CFDLens-Desktop-0.4.0-win-x64-Extract.exe' in z.read('index.html')
    assert b'"private":true' not in z.read('knowledge-pack.js')
    for url in ("https://github.com/lizhexian336/cfdlens/releases/download/v0.4.0/CFDLens-Desktop-0.4.0-win-x64.zip","https://github.com/lizhexian336/cfdlens/releases/download/v0.4.0/CFDLens-Desktop-0.4.0-win-x64-Extract.exe"):
        assert ('href="'+url+'"').encode() in z.read('index.html')
    print('Verified local web package and both offline installer filenames')
