"""One command, after the standard V2 producer. No publishing credentials."""
import os,sys,subprocess,json
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from market import cache,base,day
if not __debug__:raise RuntimeError("Assertions required")
def run(name,*args):
    subprocess.run([sys.executable,'-B','.github/daily/'+name+'.py',*args],check=True)
def collect():
    from datetime import datetime,timezone
    sys.path.insert(0,'.github/engine')
    from operational.schedule import target
    if day!=target(datetime.now(timezone.utc)):raise ValueError("Outside target close")
    base.parent.mkdir(exist_ok=True)
    base.mkdir(exist_ok=True)
    with ThreadPoolExecutor(2) as pool:
        tasks=[pool.submit(run,'collect','--authorized',kind) for kind in ('info','supplement')]
        for task in tasks:task.result()
    run('market')
    run('recover')
    run('sources')
if __name__=='__main__':
    if sys.argv[1:]==['--after-close']:collect()
    elif sys.argv[1:]!=['--cached']:raise SystemExit('Choose --after-close or --cached')
    run('market')
    subprocess.run(['node','.github/daily/features.cjs',str(cache)],check=True)
    run('check',str(cache))
    run('build')
