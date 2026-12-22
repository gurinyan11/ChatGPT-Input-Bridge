from pathlib import Path
import json,tempfile,sys,subprocess,os,shutil,time,fcntl
from concurrent.futures import ThreadPoolExecutor
from importlib.util import spec_from_file_location,module_from_spec
src=Path('Termux/text85.py')
spec=spec_from_file_location('bridge85',src)
mod=module_from_spec(spec)
spec.loader.exec_module(mod)
macro=json.loads(Path('Bridge85.macro').read_text())['macro']
triggers=macro['m_triggerList']
file_action,text_action=macro['m_actionList'][2:]
for a,t in zip((file_action,text_action),triggers):
    assert a['m_constraintList'][0]['m_siGuidThatInvoked']==t['m_SIGUID']
assert file_action['m_extra3Value']=='{file_shared_count}\n{file_shared_names}'
assert file_action['m_extra1Value'].endswith('/file84.py')
assert text_action['m_extra1Value'].endswith('/text85.py')
def packet(txt):
    return text_action['m_extra3Value'].replace('{shared_text}',txt).encode()+b'\n'
for s in ['テスト\r\n\r\nhttps://example.com/\r\n','a'*32768,'123\n'*199,'\nabc\n\n',"テスト 🐈 $(echo x) '"]:
    assert mod.parse(packet(s))==s.replace('\r\n','\n')
for bad in [packet('{shared_text}'), packet(''),packet('X'*32769),packet('x\n'*200),packet('a\0b'),b'BR85-TEXT\npartial',b'1\na.txt']:
    try:mod.parse(bad);raise AssertionError('accepted bad data')
    except ValueError:pass
fd,wr=os.pipe()
def chunks():
    data=packet('a'*32768)
    for n in range(0,len(data),500):
        os.write(wr,data[n:n+500])
    os.close(wr)
with ThreadPoolExecutor() as pool:
    f=pool.submit(chunks)
    assert mod.read_text(fd)=='a'*32768
    f.result()
os.close(fd)
print('PASS routing, unicode, CRLF, blank lines, fragmented input, 32KiB, malformed and overlong rejection')
with tempfile.TemporaryDirectory() as d:
    root=Path(d)
    env=dict(os.environ,HOME=d,PATH=d+':'+os.environ['PATH'])
    base=root/'bridge-test';base.mkdir()
    dl=root/'Download';dl.mkdir()
    script=dl/'Bridge85.py';script.write_text(src.read_text().replace('Path("/sdcard/Download")','Path('+repr(str(dl))+')'))
    install=[sys.executable,'-I',script,'--install']
    assert subprocess.run(install,env=env,capture_output=True).returncode==1
    shutil.copyfile('Termux/file84.py',base/'file84.py')
    for _ in range(2):subprocess.run(install,env=env,capture_output=True,check=True)
    assert (dl/'Bridge85.macro').read_bytes()==Path('Bridge85.macro').read_bytes()
    assert (base/'file84.py').read_bytes()==Path('Termux/file84.py').read_bytes()
    am=root/'am';am.write_text('#!/bin/sh\nprintf "%s" "$5" > "$HOME/link"\n');am.chmod(0o700)
    cmd=[sys.executable,'-I',base/'text85.py']
    link=root/'link'; expected=root/'expected'
    with (base/'file84.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        r=subprocess.run(cmd,env=env,input=packet('BUSY test'),capture_output=True,timeout=3)
        assert r.returncode and b'ERROR BUSY' in r.stdout and not link.exists()
    for scenario,txt in [('reuse','外部共有試験 8-2\n\nhttps://example.com/?k=1&v=2'),('open','https://example.com/'),('cancel','取り消し'),('draft','下書き保護')]:
        expected.write_text(txt)
        p=subprocess.Popen(cmd,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        try:
            p.stdin.write(packet(txt));p.stdin.flush()
            for _ in range(90):
                if link.exists() and link.stat().st_size:break
                if p.poll()!=None:raise AssertionError(p.communicate())
                time.sleep(.05)
            assert link.exists()
            subprocess.run(['node','tests/compose.cjs',link,scenario,expected],check=True,timeout=8)
            output,err=p.communicate(timeout=3)
            assert p.returncode==0 and b'FINISH_RECEIVED' in output,(output,err)
            logged=(base/'text85.log').read_text()
            assert txt not in logged and link.read_text().split('-')[-1] not in logged
            link.unlink()
            print('PASS',scenario)
        finally:
            if p.poll()==None:p.kill()
    print('PASS installation, shared lock, no text/token in runner log')
