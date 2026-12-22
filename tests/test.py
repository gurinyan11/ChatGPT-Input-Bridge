from pathlib import Path
import tempfile,os,subprocess,sys,shutil,time,fcntl,urllib.request,urllib.error,json
M=1024**2
with tempfile.TemporaryDirectory() as root:
    tmp=Path(root)
    env=dict(os.environ,HOME=root,PATH=root+':'+os.environ['PATH'])
    base=tmp/'bridge-test'
    shutil.copytree('upgrade/baseline',base)
    folder=tmp/'Download'
    inbox=folder/'ChatGPTBridgeTest/in84'
    inbox.mkdir(parents=True)
    app=base/'file84.py'
    txt=base/'text85.py'
    def update(undo=False,ok=True):
        r=subprocess.run([sys.executable,'-I','dist/Bridge86_fix1.py','--rollback' if undo else '--upgrade'],env=env,capture_output=True)
        assert (r.returncode==0)==ok,r
        if ok:
            for p in (app,txt):
                assert p.read_bytes()==(Path('upgrade/baseline' if undo else 'Termux')/p.name).read_bytes()
    with (base/'file84.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        update(ok=False)
    txt.write_bytes(b'modified')
    update(ok=False)
    assert txt.read_bytes()==b'modified' and app.read_bytes()==Path('upgrade/baseline/file84.py').read_bytes()
    shutil.copyfile('upgrade/baseline/text85.py',txt)
    update();update();update(True);update(True);update()
    shutil.copyfile('upgrade/baseline/text85.py',txt)
    update()
    print('PASS upgrade, busy and unknown versions refused, restore, partial upgrade repair')
    am=tmp/'am'
    am.write_text('#!/bin/sh\nprintf "%s" "$5" > "$HOME/link"\n')
    am.chmod(0o700)
    link=tmp/'link'
    normal=app.read_text().replace('/storage/emulated/0/Download/',str(folder)+'/')
    url='http://127.0.0.1:18765/'
    def status(path,auth,expected):
        headers={'Authorization':'Bearer '+auth} if auth else {}
        try:
            with urllib.request.urlopen(urllib.request.Request(url+path,headers=headers),timeout=3) as r:
                assert r.status==expected
                return r.read()
        except urllib.error.HTTPError as e:assert e.code==expected,(path,e)
    def run(scenario,sizes):
        legacy=normal.replace("version=2,target=None","version=1,target='https://chatgpt.com/c/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'")
        app.write_text(legacy if scenario=='legacy' else normal)
        names=['テスト 音源.mp3','ログ 2.csv','動画.mp4','4.bin','5.jpg'][:len(sizes)]
        files=[folder/name for name in names]
        for f,size in zip(files,sizes):
            with f.open('wb') as dst:
                for pos in range(0,size,M):
                    dst.write(os.urandom(min(size-pos,M)))
            shutil.copyfile(f,inbox/('md84_'+f.name))
        ticket=str(len(files))+'\n'+'\n'.join(names)
        p=subprocess.Popen([sys.executable,'-I',app],env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        try:
            if scenario=='overflow':
                out,err=p.communicate(ticket,timeout=8)
                assert p.returncode==1 and 'EMPTY_OR_OVER_64_MIB' in out and not link.exists(),(out,err)
                subprocess.run([sys.executable,'-I',app,'--recover'],env=env,check=True,capture_output=True)
                assert not list(inbox.iterdir())
                print('PASS 64 MiB + 1 refused before Firefox, recovery')
                return
            p.stdin.write(ticket);p.stdin.flush()
            for _ in range(120):
                if link.exists() and link.stat().st_size:break
                if p.poll() is not None:raise AssertionError(p.communicate())
                time.sleep(.05)
            assert link.exists(),p.poll()
            token=link.read_text().split('#bridge-job-')[1]
            status('job',None,403)
            j=json.loads(status('job',token,200))
            if sum(sizes)>8*M:
                assert j['version']==3
                status('file/0/chunk/0',None,403)
                status('file/0',token,404)
                status('file/0/chunk/64',token,404)
            else:assert j['version']==(1 if scenario=='legacy' else 2)
            proc_status=Path('/proc',str(p.pid),'status')
            if proc_status.exists() and sum(sizes)>=33*M:
                print('Relay peak at READY',sum(sizes),[v for v in proc_status.read_text().splitlines() if v.startswith('VmHWM')])
            if scenario=='large':
                (inbox/('md84_'+names[0])).write_bytes(b'new version')
            subprocess.run(['node','tests/bridge.cjs',link,scenario,*files],timeout=45,check=True)
            out,err=p.communicate(timeout=3)
            assert p.returncode==0 and 'FINISH_RECEIVED' in out and not err,(out,err)
            if scenario=='large':
                leftover=inbox/('md84_'+names[0])
                assert leftover.read_bytes()==b'new version' and 'COPY_CHANGED_KEPT' in out
                leftover.unlink()
            assert not list(inbox.iterdir())
            link.unlink()
        finally:
            if p.poll() is None:p.kill();p.wait()
    for scenario in ['reuse','wrong','legacy']:
        run(scenario,[30,400])
    run('reuse',[8*M])
    for scenario in ['duplicate','cancel','corrupt','switch','draft','drop']:
        run(scenario,[8*M+1])
    run('large',[33*M])
    run('open',[33*M+3,73,29*M+7,M, M-83])
    run('reuse',[64*M])
    run('overflow',[64*M,1])
    print('PASS unauthenticated requests rejected, temporary copies cleaned, snapshot verified')
