"""Build Firefox and Android packages offline from explicitly selected files."""
from pathlib import Path
import ast
from hashlib import sha256
import json
import zipfile

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'dist'
EXT = ('background.js', 'manifest.json', 'registry.js', 'relay.js', 'status.html', 'status.js')
RUNNERS = ('file84.py','text85.py')

def digest(data):
    return sha256(data).hexdigest()

def files(base, names):
    result = {}
    for name in names:
        path = base / name
        if path.is_symlink() or not path.is_file():
            raise ValueError(f'Invalid source file {name}')
        result[name] = path.read_bytes()
    return result

def archive(path, contents, when):
    with zipfile.ZipFile(path, 'w') as z:
        for name, data in sorted(contents.items()):
            entry = zipfile.ZipInfo(name, when)
            entry.external_attr = 0o100644 << 16
            z.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(path) as z:
        if z.testzip() or set(z.namelist()) != set(contents):
            raise ValueError('Archive check failed')
        for name, data in contents.items():
            if z.read(name) != data:
                raise ValueError('Content mismatch '+name)

def literal(src, key):
    for node in ast.parse(src).body:
        if isinstance(node, ast.Assign) and any(getattr(k,'id',None)==key for k in node.targets):
            return ast.literal_eval(node.value)
    raise ValueError('Missing constant '+key)

def build():
    OUT.mkdir(exist_ok=True)
    ext = files(ROOT/'ext', EXT)
    version = json.loads(ext['manifest.json'])['version']
    prefix = 'ChatGPT-Input-Bridge-v'+version
    kit = files(ROOT, ('setup.py','Bridge85.macro','LICENSE'))
    kit['README.md'] = (ROOT/'docs/INSTALL.md').read_bytes()
    current = files(ROOT/'Termux', RUNNERS)
    old = files(ROOT/'upgrade/baseline', RUNNERS)
    hashes = {k:digest(v) for k,v in current.items()}
    if literal(kit['setup.py'],'EXPECTED') != hashes:
        raise ValueError('Check setup.py EXPECTED before packaging modified runners')
    if literal(current['text85.py'],'RELAY_SHA') != hashes['file84.py']:
        raise ValueError('Relay and text runner do not match')
    if not kit['Bridge85.macro'].decode().strip():
        raise ValueError('Missing macro')
    json.loads(kit['Bridge85.macro'])
    template = (ROOT/'upgrade/installer.in').read_text(encoding='utf-8')
    installer = template.replace('@@OLD@@',repr({k:digest(v) for k,v in old.items()}))
    installer = installer.replace('@@NEW@@',repr(hashes)).replace('@@FILES@@',repr(current))
    compile(installer, 'Bridge86_fix1.py','exec')
    updater = OUT/'Bridge86_fix1.py'
    updater.write_bytes(installer.encode('utf-8'))
    kit.update({'Termux/'+k:v for k,v in current.items()})
    kit['SHA256SUMS'] = ''.join(f'{digest(v)}  {k}\n' for k,v in sorted(kit.items())).encode()
    android = OUT/(prefix+'-Android.zip')
    amo = OUT/(prefix+'-AMO.zip')
    archive(android, {'BridgeKit/'+k:v for k,v in kit.items()}, (2026,12,22,0,0,0))
    archive(amo, ext, (2026,12,21,0,0,0))
    sums = ''.join(f'{digest(p.read_bytes())}  {p.name}\n' for p in (android, amo, updater))
    (OUT/'SHA256SUMS').write_bytes(sums.encode())
    print(sums, end='')

if __name__ == '__main__':
    build()
