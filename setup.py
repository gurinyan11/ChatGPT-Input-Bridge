"""Termux offline install and diagnostic for Input Bridge 0.5.0."""
from pathlib import Path
import sys, os, hashlib, fcntl, argparse
KIT=Path(__file__).resolve().parent
BASE=Path.home()/'bridge-test'
INBOX=Path('/storage/emulated/0/Download/ChatGPTBridgeTest/in84')
EXPECTED={'file84.py': '7c3ed1eb2499bb942d027bcea8bc051338071395190f3231b91f4038b41a0787', 'text85.py': 'b2ad38e7d65d0af6ada275c67d11fcb997872c3408c0983df9a60db5fdef9c64'}
def load_files():
    files={}
    for name,digest in EXPECTED.items():
        data=(KIT/'Termux'/name).read_bytes()
        if hashlib.sha256(data).hexdigest()!=digest:
            raise ValueError('KIT_MISMATCH '+name)
        compile(data,name,'exec')
        files[BASE/name]=data
    return files

def check_files(files,install):
    missing=[]
    for p,data in files.items():
        if p.is_symlink() or (p.exists() and (not p.is_file() or p.read_bytes()!=data)):
            raise ValueError('KEEP_DIFFERENT '+p.name)
        if not p.exists():missing.append(p)
    if install:
        if INBOX.is_symlink():raise ValueError('CHECK_INBOX')
        INBOX.mkdir(parents=True,exist_ok=True)
        for p in missing:
            out=p.open('xb')
            try:
                with out:
                    out.write(files[p])
                    out.flush()
                    os.fsync(out.fileno())
                if p.read_bytes()!=files[p]:raise ValueError('WRITE_ERROR '+p.name)
                p.chmod(0o700)
            except BaseException:
                p.unlink(missing_ok=True)
                raise
    elif missing:
        raise ValueError('MISSING '+' '.join(p.name for p in missing))
    for p in files:
        if not os.access(p,os.X_OK):raise ValueError('CHECK_EXEC '+p.name)
    if INBOX.is_symlink() or not INBOX.is_dir() or not os.access(INBOX,os.R_OK|os.W_OK):
        raise ValueError('CHECK_INBOX_ACCESS')
    items=[p for p in INBOX.iterdir() if p.name!='.nomedia']
    if items:
        if all(p.name.startswith('md84_') and not p.is_symlink() and p.is_file() for p in items):
            print('INBOX_PENDING',len(items),'共有が停止中なら python -I ~/bridge-test/file84.py --recover')
        else:
            print('CHECK_INBOX_CONTENTS',len(items))
        return 2
    print('Bridge 8-4 TERMUX READY 64 MiB')
    return 0

def main():
    parser=argparse.ArgumentParser()
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--install',action='store_true')
    group.add_argument('--check',action='store_true')
    args=parser.parse_args()
    os.umask(0o077)
    try:
        files=load_files()
        lock=BASE/'file84.lock'
        if BASE.is_symlink() or lock.is_symlink():raise ValueError('CHECK_BASE')
        if args.install:BASE.mkdir(exist_ok=True,mode=0o700)
        if not BASE.is_dir():raise ValueError('NOT_INSTALLED')
        if not args.install and not lock.exists():
            return check_files(files,False)
        if lock.exists() and not lock.is_file():raise ValueError('CHECK_LOCK')
        with lock.open('a' if args.install else 'r') as f:
            fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
            return check_files(files,args.install)
    except BlockingIOError:
        print('BUSY')
    except (ValueError,OSError,SyntaxError) as exc:
        print('BRIDGE_CHECK',exc)
    return 1
if __name__=='__main__':
    sys.exit(main())
