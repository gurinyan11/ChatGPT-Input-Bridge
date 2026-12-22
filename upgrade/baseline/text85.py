#!/data/data/com.termux/files/usr/bin/python
"""ChatGPT Input Bridge 8-2. Requires installed Phase 8-1 file84.py and extension 0.4.0."""
import datetime
import errno
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import select
import subprocess
import sys
import time

BASE = Path.home() / "bridge-test"
RELAY = BASE / "file84.py"
RUNNER = BASE / "text85.py"
DOWNLOAD = Path("/sdcard/Download")
RELAY_SHA = "06291eace222c7622e0b173ff2582508a868094cc5cf4dfafa4db8aecf5fb3b9"
MACRO = '{"macroExportVersion":1,"macro":{"m_name":"ChatGPT Bridge 統合共有 8-2","m_description":"テキスト・URL・ファイルをFirefoxの登録先選択画面へ渡す。送信は手動。","m_GUID":0,"m_enabled":true,"m_completed":true,"aiGenerated":1,"m_triggerList":[{"m_classType":"ShareFileTrigger","m_SIGUID":112233445566771,"filePatternToCheck":"*","saveToNewLocation":true,"useAllFilesAccess":true,"allFilesPath":"/storage/emulated/0/Download/ChatGPTBridgeTest/in84","newFilename":"md84_{file_shared_name}"},{"m_classType":"ShareTextTrigger","m_SIGUID":112233445566772,"textToCheck":"*"}],"m_actionList":[{"m_classType":"LaunchActivityAction","m_SIGUID":0,"m_packageToLaunch":"com.termux","m_applicationName":"Termux"},{"m_classType":"PauseAction","m_SIGUID":0,"m_delayInSeconds":2},{"m_classType":"SendIntentAction","m_SIGUID":0,"m_target":"Service","m_action":"com.termux.RUN_COMMAND","m_packageName":"com.termux","m_className":"com.termux.app.RunCommandService","m_extra1Name":"com.termux.RUN_COMMAND_PATH","m_extra1Value":"/data/data/com.termux/files/home/bridge-test/file84.py","m_extra1Type":1,"m_extra2Name":"com.termux.RUN_COMMAND_BACKGROUND","m_extra2Value":"true","m_extra2Type":2,"m_extra3Name":"com.termux.RUN_COMMAND_STDIN","m_extra3Value":"{file_shared_count}\\n{file_shared_names}","m_extra3Type":1,"m_constraintList":[{"m_classType":"TriggerThatInvokedConstraint","m_SIGUID":0,"m_siGuidThatInvoked":112233445566771,"m_triggerName":"MacroDroidへのファイル共有"}]},{"m_classType":"SendIntentAction","m_SIGUID":0,"m_target":"Service","m_action":"com.termux.RUN_COMMAND","m_packageName":"com.termux","m_className":"com.termux.app.RunCommandService","m_extra1Name":"com.termux.RUN_COMMAND_PATH","m_extra1Value":"/data/data/com.termux/files/home/bridge-test/text85.py","m_extra1Type":1,"m_extra2Name":"com.termux.RUN_COMMAND_BACKGROUND","m_extra2Value":"true","m_extra2Type":2,"m_extra3Name":"com.termux.RUN_COMMAND_STDIN","m_extra3Value":"BR85-TEXT\\n{shared_text}\\nBR85-END","m_extra3Type":1,"m_constraintList":[{"m_classType":"TriggerThatInvokedConstraint","m_SIGUID":0,"m_siGuidThatInvoked":112233445566772,"m_triggerName":"MacroDroidへのテキスト共有"}]}],"m_constraintList":[{"m_classType":"DeviceLockedConstraint","m_SIGUID":0,"m_locked":false},{"m_classType":"ScreenOnOffConstraint","m_SIGUID":0,"m_screenOn":true}],"loggingLevel":1},"globalVariables":[],"userIcons":null,"aiFeedback":"既存のファイル用、中継試験用、旧テキスト用の各Bridgeマクロは無効化して使用。"}\n'.encode('utf-8')
BEGIN = b"BR85-TEXT\n"
END = b"\nBR85-END"
LIMIT = 32768
MAX_WIRE = LIMIT + 512

def relay():
    if RELAY.is_symlink() or not RELAY.is_file():
        raise ValueError("PHASE_8_1_MISSING")
    if hashlib.sha256(RELAY.read_bytes()).hexdigest()!=RELAY_SHA:
        raise ValueError("FILE84_VERSION_MISMATCH")
    spec=importlib.util.spec_from_file_location("bridge_phase81", RELAY)
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

def install():
    relay()
    macro_path=DOWNLOAD/"Bridge85.macro"
    entries=((RUNNER,Path(__file__).read_bytes()),(macro_path,MACRO))
    for p,data in entries:
        if p.is_symlink() or (p.exists() and (not p.is_file() or p.read_bytes()!=data)):
            raise ValueError("EXISTING_DIFFERENT_FILE "+p.name)
    for p,data in entries:
        if not p.exists():
            with p.open("xb") as f:
                f.write(data)
        if p.read_bytes()!=data:
            raise ValueError("WRITE_CHECK_FAILED "+p.name)
    RUNNER.chmod(0o700)
    print("Bridge 8-2 READY",macro_path,sep="\n")

def record(msg):
    with (BASE/"text85.log").open("a",encoding="utf-8") as out:
        print(datetime.datetime.now().isoformat(timespec="seconds"),msg,file=out)
    print(msg,flush=True)

def parse(raw):
    if len(raw)>MAX_WIRE:
        raise ValueError("TEXT_TOO_LARGE")
    raw=raw.replace(b"\r\n",b"\n").replace(b"\r",b"\n").rstrip(b"\n")
    if not raw.startswith(BEGIN) or not raw.endswith(END):
        raise ValueError("BAD_OR_INCOMPLETE_STDIN")
    text=raw[len(BEGIN):-len(END)].decode("utf-8-sig")
    if text.strip() in ("","{shared_text}","{text_shared}","{share_text}"):
        raise ValueError("CHECK_SHARED_TEXT")
    if "\x00" in text or len(text.encode("utf-8"))>LIMIT or text.count("\n")>=200:
        raise ValueError("TEXT_LIMIT_OR_NUL")
    return text

def read_text(fd):
    buf=bytearray()
    deadline=time.monotonic()+5
    while True:
        remaining=deadline-time.monotonic()
        if remaining<=0:
            raise ValueError("STDIN_TIMEOUT")
        framed=buf.rstrip(b"\r\n").endswith(b"BR85-END")
        delay=min(remaining,0.2) if framed else remaining
        if not select.select([fd],[],[],delay)[0]:
            if framed:
                break
            raise ValueError("STDIN_TIMEOUT")
        chunk=os.read(fd, min(8192,MAX_WIRE+1-len(buf)))
        if not chunk:
            break
        buf.extend(chunk)
        if len(buf)>MAX_WIRE:
            raise ValueError("TEXT_TOO_LARGE")
    return parse(bytes(buf))

def run():
    record("START")
    text=read_text(sys.stdin.fileno())
    service=relay()
    service.log=record
    job=json.dumps(dict(version=2,target=None,text=text,files=[]),ensure_ascii=False).encode("utf-8")
    with (BASE/"file84.lock").open("a") as lock:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError("BUSY")
        record("TEXT_READY")
        return 0 if service.relay_files(job,[]) else 1

def main():
    os.umask(0o077)
    if sys.argv[1:]==["--install"]:
        try:
            install()
            return 0
        except (OSError,ValueError) as exc:
            print("INSTALL_ERROR",exc,file=sys.stderr)
            return 1
    if len(sys.argv)!=1 or Path(__file__).resolve()!=RUNNER.resolve():
        print("python -I /sdcard/Download/Bridge85.py --install")
        return 1
    try:
        return run()
    except UnicodeError:
        record("ERROR BAD_ENCODING")
    except ValueError as exc:
        record("ERROR "+str(exc))
    except subprocess.TimeoutExpired:
        record("ERROR AM_TIMEOUT")
    except OSError as exc:
        record("ERROR PORT_BUSY" if exc.errno==errno.EADDRINUSE else "OS_ERROR "+str(exc.errno))
    return 1

if __name__=="__main__":
    sys.exit(main())
