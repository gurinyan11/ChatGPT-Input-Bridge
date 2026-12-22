"""Run on a test host with Python, using a mock Android launcher and temporary HOME."""
from pathlib import Path
import os, sys, hashlib, time, json, subprocess as sp, tempfile, urllib.request
from contextlib import contextmanager
root=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    tmp=Path(tmp)
    env=dict(os.environ,HOME=str(tmp),PATH=str(tmp)+':'+os.environ['PATH'])
    base=tmp/'bridge-test'
    base.mkdir()
    inbox=tmp/'Download/ChatGPTBridgeTest/in84'
    inbox.mkdir(parents=True)
    f=base/'file84.py'
    t=base/'text85.py'
    original=(root/'Termux/file84.py').read_text()
    f.write_text(original.replace('/storage/emulated/0/Download/',str(tmp)+'/Download/').replace('TTL = 300','TTL = 3'))
    t.write_text((root/'Termux/text85.py').read_text().replace(hashlib.sha256(original.encode()).hexdigest(),hashlib.sha256(f.read_bytes()).hexdigest()))
    am=tmp/'am'
    am.write_text('#!/bin/sh\n[ -e "$HOME/fail" ] && exit 1\nprintf "%s" "$5" > "$HOME/link"\n')
    am.chmod(0o700)
    link=tmp/'link'
    x=inbox/'md84_A.csv'
    y=inbox/'md84_B.csv'
    a=b'1\nA.csv'
    b=b'1\nB.csv'
    text=b'BR85-TEXT\nTesting\nBR85-END'
    def call(script=f,data=a,args=(),expect=0):
        p=sp.run([sys.executable,'-I',script,*args],input=data,env=env,timeout=7,capture_output=True)
        assert p.returncode==expect,(p.stdout,p.stderr)
        return p.stdout+p.stderr
    @contextmanager
    def running(script=f,data=a):
        link.unlink(missing_ok=True)
        p=sp.Popen([sys.executable,'-I',script],env=env,stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.PIPE)
        try:
            p.stdin.write(data)
            p.stdin.close()
            for _ in range(100):
                if link.exists() and link.stat().st_size:break
                if p.poll()!=None:raise AssertionError(p.stdout.read())
                time.sleep(.03)
            token=link.read_text().split('#bridge-job-')[1]
            def get(endpoint):
                q=urllib.request.Request('http://127.0.0.1:18765/'+endpoint,headers={'Authorization':'Bearer '+token},method='POST' if endpoint=='finish' else 'GET')
                with urllib.request.urlopen(q,timeout=2) as r:return r.read()
            yield p,get
        finally:
            if p.poll()==None:p.kill()
            p.wait()
    def finish(p,get):
        assert get('finish')==b'OK' and p.wait(timeout=2)==0
    def send(data):
        x.write_bytes(data)
        with running() as (p,get):
            assert get('file/0')==data
            finish(p,get)
        assert not x.exists()
    send(b'first')
    send(b'second')
    print('PASS sequential with reused filename')
    x.write_bytes(b'original')
    with running() as (p,get):
        y.write_bytes(b'other')
        assert b'BUSY_CHECK_INBOX' in call(f,b,expect=2)
        assert b'BUSY' in call(t,text,expect=1)
        assert b'RECOVER_ERROR' in call(args=['--recover'],expect=1)
        assert get('file/0')==b'original'
        finish(p,get)
    assert not x.exists() and y.read_bytes()==b'other'
    x.write_bytes(b'next')
    assert b'CHECK_INBOX_CONTENTS' in call(expect=1)
    assert b'RECOVER_READY' in call(args=['--recover'])
    assert not list(inbox.iterdir())
    assert next(inbox.parent.glob('in84-recover-*/md84_B.csv')).read_bytes()==b'other'
    send(b'after overlap')
    print('PASS overlap blocked; second copy retained, unrelated share blocked, recover, resume')
    x.write_bytes(b'old')
    with running() as (p,get):
        x.write_bytes(b'same name changed')
        assert b'BUSY_CHECK_INBOX' in call(expect=2)
        assert get('file/0')==b'old'
        finish(p,get)
    assert x.read_bytes()==b'same name changed'
    call(args=['--recover'])
    print('PASS active snapshot unchanged on same-name collision after READY')
    x.write_bytes(b'killed')
    with running() as (p,get):
        p.kill()
        p.wait()
    assert x.read_bytes()==b'killed'
    call(args=['--recover'])
    send(b'after kill')
    print('PASS forced process stop, recovery and replay with new input')
    x.write_bytes(b'abandoned')
    with running() as (p,get):
        assert p.wait(timeout=6)==1 and b'TIMEOUT_CHECK_FIREFOX' in p.stdout.read()
    assert not x.exists()
    (tmp/'fail').touch()
    x.write_bytes(b'launch fails')
    assert b'AM_START_ERROR' in call(expect=1)
    assert not x.exists()
    (tmp/'fail').unlink()
    with running(t,text) as (p,get):
        assert json.loads(get('job'))['text']=='Testing'
        finish(p,get)
    send(b'after timeout')
    print('PASS shortened timeout, launcher error, text and file restart')
