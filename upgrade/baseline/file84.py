#!/data/data/com.termux/files/usr/bin/python
"""Phase 8 file companion for ChatGPT Input Bridge 0.4.0.
Install with python -I Bridge84.py --install. No external packages.
Never run a shared file as code. Only the private installed copy receives jobs.
"""
import errno
import fcntl
import os
import select
import stat
import sys
import datetime
import hashlib
import hmac
import json
import mimetypes
import re
import secrets
import subprocess
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HOST, PORT = '127.0.0.1', 18765
MAX_BYTES = 8 * 1024 * 1024
TTL = 300

BASE = Path.home() / 'bridge-test'
INBOX = Path('/storage/emulated/0/Download/ChatGPTBridgeTest/in84')
SAMPLE = INBOX.parents[1] / 'Bridge_Test.csv'
SAMPLE_BYTES = 'id,phase,check\r\n1,8-1,スレッド選択試験\r\n2,8-1,manual-send\r\n'.encode('utf-8-sig')
PREFIX = 'md84_'
MACRO = '{"macroExportVersion":1,"macro":{"m_name":"ChatGPT Bridge ファイル共有","m_description":"共有ファイルを一時保存しFirefoxで登録済みスレッドを選択。最後の送信は手動。","m_GUID":0,"m_enabled":true,"m_completed":true,"aiGenerated":1,"m_triggerList":[{"m_classType":"ShareFileTrigger","m_SIGUID":0,"filePatternToCheck":"*","saveToNewLocation":true,"useAllFilesAccess":true,"allFilesPath":"/storage/emulated/0/Download/ChatGPTBridgeTest/in84","newFilename":"md84_{file_shared_name}"}],"m_actionList":[{"m_classType":"LaunchActivityAction","m_SIGUID":0,"m_packageToLaunch":"com.termux","m_applicationName":"Termux"},{"m_classType":"PauseAction","m_SIGUID":0,"m_delayInSeconds":2},{"m_classType":"SendIntentAction","m_SIGUID":0,"m_target":"Service","m_action":"com.termux.RUN_COMMAND","m_packageName":"com.termux","m_className":"com.termux.app.RunCommandService","m_extra1Name":"com.termux.RUN_COMMAND_PATH","m_extra1Value":"/data/data/com.termux/files/home/bridge-test/file84.py","m_extra1Type":1,"m_extra2Name":"com.termux.RUN_COMMAND_BACKGROUND","m_extra2Value":"true","m_extra2Type":2,"m_extra3Name":"com.termux.RUN_COMMAND_STDIN","m_extra3Value":"{file_shared_count}\\n{file_shared_names}","m_extra3Type":1}],"m_constraintList":[{"m_classType":"DeviceLockedConstraint","m_SIGUID":0,"m_locked":false},{"m_classType":"ScreenOnOffConstraint","m_SIGUID":0,"m_screenOn":true}]},"globalVariables":[],"userIcons":null,"aiFeedback":"既存Termux権限とFirefox拡張v0.4.0を使用。試験用マクロは無効化。"}\n'.encode("utf-8")

def log(message):
    line = datetime.datetime.now().isoformat(timespec='seconds')+' '+message
    with (BASE/'file84.log').open('a',encoding='utf-8') as stream:
        print(line,file=stream)
    print(line,flush=True)

def install():
    BASE.mkdir(exist_ok=True,parents=True)
    INBOX.mkdir(exist_ok=True,parents=True)
    target = BASE/'file84.py'
    raw = Path(__file__).read_bytes()
    if target.exists() and target.read_bytes()!=raw:
        raise ValueError('既存の file84.py と内容が違います。上書きを中止しました')
    if not target.exists():
        with target.open('xb') as out:
            out.write(raw)
    target.chmod(0o700)
    if not SAMPLE.exists():
        with SAMPLE.open('xb') as out:
            out.write(SAMPLE_BYTES)
    if SAMPLE.read_bytes()!=SAMPLE_BYTES:
        raise ValueError('同名の別のCSVが存在します。変更していません')
    macro = SAMPLE.with_name('Bridge84.macro')
    if not macro.exists():
        with macro.open('xb') as out:
            out.write(MACRO)
    if macro.read_bytes()!=MACRO:
        raise ValueError('同名の別のマクロがあります。変更していません')
    print('Bridge 8 READY',macro,SAMPLE,sep='\n')
    if any(p.name.startswith(PREFIX) for p in INBOX.iterdir()):
        print('注意: in84 に前回のコピーがあります。内容を確認してから試験してください。')

def read_ticket():
    if not select.select([sys.stdin],[],[],4)[0]:
        raise ValueError('STDIN_TIMEOUT')
    raw=os.read(sys.stdin.fileno(),4097)
    if not raw or len(raw)>4096:
        raise ValueError('STDIN_EMPTY_OR_LONG')
    fields=raw.decode('utf-8').replace('\r\n','\n').rstrip('\n').split('\n')
    if fields[0] not in ('1','2','3','4','5') or len(fields)-1!=int(fields[0]):
        raise ValueError('CHECK_FILE_COUNT_OR_MAGIC_TEXT')
    names=fields[1:]
    if len(set(names))!=len(names):
        raise ValueError('DUPLICATE_NAMES')
    for name in names:
        if (not name or name in ('.','..') or len((PREFIX+name).encode())>255
                or re.search(r'[/\\\x00-\x1f\x7f]',name)):
            raise ValueError('CHECK_ORIGINAL_NAMES')
    return names

def stamp(s):
    return (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns)

STAMP_FIELDS = ('dev','ino','size','mtime','ctime')

def verify_stamp(expected, actual, stage, index, error):
    if expected != actual:
        fields = ','.join(k for k,a,b in zip(STAMP_FIELDS,expected,actual) if a!=b)
        raise ValueError(f'{error} {stage} file#{index+1} fields={fields}')

def snapshot_once(names):
    if INBOX.is_symlink() or not INBOX.is_dir():
        raise ValueError('CHECK_INBOX')
    wanted = {PREFIX+name for name in names}
    def exact():
        actual={p.name for p in INBOX.iterdir() if p.name not in ('.nomedia',)}
        if actual!=wanted:
            raise ValueError('CHECK_INBOX_CONTENTS')
    exact()
    files, data, copies = [], [], []
    total=0
    for index,name in enumerate(names):
        p=INBOX/(PREFIX+name)
        s=p.lstat()
        if not stat.S_ISREG(s.st_mode) or not -5 <= time.time()-s.st_ctime <= 90:
            raise ValueError('STALE_OR_NOT_REGULAR')
        if s.st_size<1 or total+s.st_size>MAX_BYTES:
            raise ValueError('EMPTY_OR_OVER_8_MIB')
        with os.fdopen(os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as src:
            verify_stamp(stamp(s),stamp(os.fstat(src.fileno())),'open',index,'COPY_REPLACED')
            b=src.read(s.st_size+1)
            if len(b)!=s.st_size:
                raise ValueError(f'COPY_CHANGED read_length file#{index+1}')
            verify_stamp(stamp(s),stamp(os.fstat(src.fileno())),'read',index,'COPY_CHANGED')
        total+=len(b)
        mime=mimetypes.guess_type(name)[0] or 'application/octet-stream'
        files.append(dict(name=name,type=mime,size=len(b),sha256=hashlib.sha256(b).hexdigest()))
        data.append(b)
        copies.append((p,stamp(s)))
    exact()
    for index,(p,mark) in enumerate(copies):
        verify_stamp(mark,stamp(p.lstat()),'final',index,'COPY_CHANGED')
    job=dict(version=2,target=None,text='',files=files)
    return json.dumps(job,ensure_ascii=False).encode('utf-8'),data,copies

def snapshot(names):
    # Wait for the shared-storage provider to settle. Never retry after relay begins.
    time.sleep(0.4)
    for attempt in range(11):
        try:
            result=snapshot_once(names)
            if attempt:
                log(f'STABLE_AFTER_RETRY attempts={attempt+1}')
            return result
        except ValueError as exc:
            if str(exc).split(' ',1)[0] not in ('COPY_CHANGED','COPY_REPLACED'):
                raise
            if attempt==10:
                raise
            log(f'WAIT_STABLE {attempt+1}/10 {exc}')
            time.sleep(0.5)

def cleanup(copies):
    for p, mark in copies:
        try:
            if p.parent==INBOX and p.name.startswith(PREFIX) and stamp(p.lstat())==mark:
                p.unlink()
            else:
                log('COPY_CHANGED_KEPT')
        except OSError:
            log('CHECK_LEFTOVER_COPY')

def relay_files(job,data):
    token = secrets.token_hex(32)
    deadline = time.monotonic()+TTL
    finished = False
    relay = f'http://{HOST}:{PORT}/launch.html#bridge-job-{token}'
    page = b'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Bridge Relay</title><p>ChatGPT Input Bridge</p>'
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            self.request.settimeout(5)
            super().setup()
        def log_message(self, *_): pass
        def reply(self, status, payload=b'', mime='text/plain; charset=utf-8'):
            self.send_response(status)
            self.send_header('Content-Type',mime)
            self.send_header('Content-Length',str(len(payload)))
            self.send_header('Cache-Control','no-store')
            self.send_header('Referrer-Policy','no-referrer')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
            self.end_headers()
            if payload: self.wfile.write(payload)
        def allowed(self):
            return (self.headers.get('Host') == f'{HOST}:{PORT}' and not finished and time.monotonic() < deadline and hmac.compare_digest(self.headers.get('Authorization','').encode(), ('Bearer '+token).encode()))
        def do_GET(self):
            if self.path == '/launch.html' and self.headers.get('Host') == f'{HOST}:{PORT}': return self.reply(200,page,'text/html; charset=utf-8')
            if not self.allowed(): return self.reply(403)
            if self.path == '/job': return self.reply(200,job,'application/json; charset=utf-8')
            if re.fullmatch(r'/file/[0-4]',self.path):
                i=int(self.path[-1]);
                if i<len(data): return self.reply(200,data[i],'application/octet-stream')
            self.reply(404)
        def do_POST(self):
            nonlocal finished
            if not self.allowed(): return self.reply(403)
            if self.path != '/finish': return self.reply(404)
            finished = True
            self.reply(200,b'OK')
    with HTTPServer((HOST,PORT),Handler) as server:
        server.timeout=0.5
        log(f'READY files={len(data)} bytes={sum(map(len,data))}')
        result=subprocess.run(['am','start','-a','android.intent.action.VIEW','-d',relay,'-p','org.mozilla.firefox'],
                              stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=15)
        if result.returncode or b'Error:' in result.stdout or b'Exception' in result.stdout:
            raise ValueError('AM_START_ERROR')
        log('AM_RETURNED')
        while not finished and time.monotonic()<deadline:
            server.handle_request()
    log('FINISH_RECEIVED' if finished else 'TIMEOUT_CHECK_FIREFOX')
    return finished

def recover():
    # Explicit recovery only. Preserve staging files outside the inbox.
    with (BASE/'file84.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if not INBOX.is_dir() or INBOX.is_symlink():
            raise ValueError('CHECK_INBOX')
        entries=[p for p in INBOX.iterdir() if p.name!='.nomedia']
        if any(not p.name.startswith(PREFIX) or p.is_symlink() or not p.is_file() for p in entries):
            raise ValueError('CHECK_INBOX_CONTENTS')
        if entries:
            dest=INBOX.parent/('in84-recover-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S')+'-'+secrets.token_hex(3))
            dest.mkdir()
            for p in entries:
                p.rename(dest/p.name)
            print(f'退避先: {dest}')
        log('RECOVER_READY')

def main():
    os.umask(0o077)
    if sys.argv[1:]==['--recover']:
        try:
            recover()
        except (OSError, ValueError) as exc:
            print(f'RECOVER_ERROR {exc}',file=sys.stderr)
            return 1
        return 0
    if sys.argv[1:]==['--install']:
        install()
        return 0
    if len(sys.argv)!=1 or Path(__file__).resolve()!=BASE.resolve()/'file84.py':
        print('Use python -I Bridge84.py --install')
        return 1
    log('START')
    with (BASE/'file84.lock').open('a') as lock:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            log('BUSY_CHECK_INBOX')
            return 2
        try:
            names=read_ticket()
            job,data,copies=snapshot(names)
            try:
                finished=relay_files(job,data)
            finally:
                cleanup(copies)
            return 0 if finished else 1
        except UnicodeError:
            log('ERROR_BAD_ENCODING')
        except ValueError as exc:
            log('ERROR '+str(exc))
        except subprocess.TimeoutExpired:
            log('ERROR AM_TIMEOUT')
        except OSError as exc:
            log('PORT_BUSY' if exc.errno==errno.EADDRINUSE else 'OS_ERROR '+str(exc.errno))
        return 1

if __name__=='__main__':
    sys.exit(main())
