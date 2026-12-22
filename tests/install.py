from pathlib import Path
import os,sys,subprocess as sp,tempfile,shutil,fcntl
kit=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as temp:
    home=Path(temp)
    setup=home/'setup.py'
    setup.write_text((kit/'setup.py').read_text().replace('/storage/emulated/0/',str(home)+'/'))
    shutil.copytree(kit/'Termux',home/'Termux')
    def run(option,result):
        p=sp.run([sys.executable,'-I',setup,option],env=dict(os.environ,HOME=temp),capture_output=True,text=True)
        assert result in p.stdout,(p.stdout,p.stderr)
    base=home/'bridge-test'
    run('--check','NOT_INSTALLED')
    assert not base.exists()
    run('--install','TERMUX READY')
    run('--check','TERMUX READY')
    with (base/'file84.lock').open('a') as f:
        fcntl.flock(f,fcntl.LOCK_EX)
        run('--check','BUSY')
        run('--install','BUSY')
    runner=base/'file84.py'
    stamp=runner.stat().st_mtime_ns
    run('--install','TERMUX READY')
    assert runner.stat().st_mtime_ns==stamp
    for name in ('file84.py','text85.py'):
        assert (base/name).read_bytes()==(kit/'Termux'/name).read_bytes()
        assert (base/name).stat().st_mode&0o777==0o700
    leftover=home/'Download/ChatGPTBridgeTest/in84/md84_test.csv'
    leftover.write_bytes(b'keep')
    run('--check','INBOX_PENDING 1')
    assert leftover.read_bytes()==b'keep'
    runner.write_bytes(b'local')
    run('--install','KEEP_DIFFERENT')
    assert runner.read_bytes()==b'local'
    print('PASS offline setup and non-destructive checks')
