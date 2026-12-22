from pathlib import Path
import os,sys,subprocess,tempfile,shutil
app=Path("dist/Bridge86_fix1.py")
run="""import os,sys,runpy
if hasattr(os,'link'): del os.link
sys.argv=sys.argv[1:]
runpy.run_path(sys.argv[0],run_name="__main__")
"""
with tempfile.TemporaryDirectory() as root:
    base=Path(root)/'bridge-test'
    shutil.copytree('upgrade/baseline',base)
    env=dict(os.environ,HOME=root)
    backup=base/'pre86'
    def invoke(path=app,arg='--upgrade',ok=True):
        r=subprocess.run([sys.executable,'-I','-c',run,path,arg],env=env,capture_output=True,text=True)
        assert (r.returncode==0)==ok,(r.stdout,r.stderr)
        return r
    def verify(old):
        for name in ('file84.py','text85.py'):
            assert (base/name).read_bytes()==(Path('upgrade/baseline' if old else 'Termux')/name).read_bytes()
    if len(sys.argv)>1:
        for _ in range(2):
            err=invoke(sys.argv[1],ok=False).stderr
            assert "has no attribute 'link'" in err,err
            verify(True)
        print("PASS original AttributeError reproduced twice; both runners unchanged")
    else:
        backup.mkdir()
    assert not list(backup.iterdir())
    assert 'Bridge 8-4 READY 64 MiB' in invoke().stdout
    verify(False)
    stamps={}
    for p in backup.iterdir():
        assert p.read_bytes()==(Path("upgrade/baseline")/p.name).read_bytes()
        assert p.stat().st_mode&0o777==0o600
        assert (base/p.name).stat().st_mode&0o777==0o700
        stamps[p.name]=p.stat().st_mtime_ns
    assert len(stamps)==2
    invoke()
    assert {p.name:p.stat().st_mtime_ns for p in backup.iterdir()}==stamps
    invoke(arg='--rollback')
    verify(True)
    (backup/'file84.py').write_bytes(b'unknown')
    assert 'VERSION_MISMATCH' in invoke(ok=False).stdout
    assert (backup/'file84.py').read_bytes()==b'unknown'
    verify(True)
    print('PASS no hard links, existing empty dir, backup, repeat, rollback, mismatched backup')
