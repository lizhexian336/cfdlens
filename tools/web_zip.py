"""Build a static-only archive. Keep desktop binaries and user files out."""
import json,sys,re,zipfile
from pathlib import Path
files=json.loads(Path('release/web-files.json').read_text('utf8'))
assert len(set(files))==len(files)==26
with zipfile.ZipFile(sys.argv[1],'x',zipfile.ZIP_DEFLATED)as out:
    for name in sorted(files):
        assert re.fullmatch(r'[a-z0-9-]+\.(?:js|css|html|svg)',name)
        p=Path(name)
        assert p.is_file() and not p.is_symlink()
        out.writestr(name,p.read_bytes().replace(b'\r\n',b'\n'))
    out.writestr('.nojekyll',b'')
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    assert b'CFDLens-Desktop-0.3.0-win-x64.zip' in z.read('index.html')
    assert b'CFDLens-Desktop-0.3.0-win-x64-Extract.exe' in z.read('index.html')
    print('Verified static package and both desktop links')
