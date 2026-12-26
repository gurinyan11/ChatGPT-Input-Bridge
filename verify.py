"""Run the offline suite in order. Several tests share 127.0.0.1 port 18765."""
import subprocess, sys
from build import ROOT, EXT, build

def run(*argv):
    subprocess.run(argv, cwd=ROOT, check=True, timeout=150)

if __name__ == '__main__':
    if not __debug__ or sys.flags.optimize:
        raise SystemExit('Assertions must be enabled')
    build()
    for filename in EXT:
        if filename.endswith('.js'):
            run('node','--check','ext/'+filename)
    for filename in ['popup','relay','deadlines','startup']:
        run('node','tests/'+filename+'.cjs')
    for filename in ['install','test_fix1','test85','recovery','test']:
        run(sys.executable, '-I', '-u', 'tests/'+filename+'.py')
    print('PASS all local checks')
