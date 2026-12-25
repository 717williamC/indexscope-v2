"""Standalone V2 collection. No upstream repository, workflow or published HTML."""
import os, sys, subprocess, shutil, json
from pathlib import Path
from datetime import datetime, timezone, date
from .export import c, require, PAGES, FULL
from .schedule import target

ENGINE=Path(__file__).resolve().parents[1]

def capture(day, folder):
    from refresh import read
    previous=read(Path('index.html').read_bytes())
    warnings=['Tracking cohorts retained · automatic recording disabled']
    def run(script,*args,keys=(),optional=False):
        env={k:v for k,v in os.environ.items() if k not in ('SEC_CONTACT','FRED_API_KEY','ANTHROPIC_API_KEY')}
        env.update({k:os.environ[k] for k in keys if os.environ.get(k)})
        env.update(V2_SUBMISSIONS=str(Path("../field").resolve()),TARGET_CLOSE=day,PYTHONPATH=str(ENGINE),INDEXSCOPE_FULL_WATCHLIST=FULL)
        print('Collecting',script,*args,flush=True)
        result=subprocess.run([sys.executable,str(ENGINE/script),*args],cwd=folder,env=env,
                              stdout=subprocess.DEVNULL if keys else None,
                              stderr=subprocess.DEVNULL if keys else None)
        if not optional:
            require(result.returncode==0,script+' failed')
        return result.returncode==0

    for name in ('fundamentals_cache','track_record','fundamentals_backtest','backtest_summary','etf_summary'):
        shutil.copyfile(ENGINE/(name+'.json'),folder/(name+'.json'))
    (folder/'prior.json').write_text(json.dumps(previous['library']['weekly']['reports']))
    run('sp500_screener.py','--html','index.html')
    cache=folder/'fundamentals_cache.json'
    old=json.loads(cache.read_bytes())
    contact='@' in os.getenv('SEC_CONTACT','')
    print('SEC configured',contact,'FRED configured',bool(os.getenv('FRED_API_KEY')),'AI configured',bool(os.getenv('ANTHROPIC_API_KEY')),flush=True)
    if contact and (os.getenv('ENRICH')=='yes' or (date.fromisoformat(day)-date.fromisoformat(old['fetched'])).days>=7):
        success=run('fundamentals.py','--fetch',keys=('SEC_CONTACT',),optional=True)
        updated=json.loads(cache.read_bytes()) if success else None
        if not updated or len(updated['companies']) != updated['expected'] or updated['fetched'] > day:
            shutil.copyfile(ENGINE/cache.name,cache)
            warnings.append('SEC refresh incomplete · retained financial statements')
    if not contact:
        warnings.append('SEC contact unavailable · cached financial statements, no insider update')
    run('fundamentals.py','--build',keys=('SEC_CONTACT',))
    missing=json.loads((folder/'missing-sec.json').read_bytes())
    added=set(json.loads(cache.read_bytes())['companies'])-set(old['companies'])
    print('SEC new issuers',sorted(added),'unavailable tickers',missing,flush=True)
    require(len(missing)<=5, 'Excessive SEC coverage loss')
    if missing:
        warnings.append('SEC fundamentals unavailable · '+', '.join(missing))
    if added:
        warnings.append('SEC cache supplemented for new issuers · base date shown')
    filings=Path('.form4/insider_cache.json')
    if contact and filings.is_file() and not filings.is_symlink():
        shutil.copyfile(filings,folder/filings.name)
    if contact and not run('insiders.py',keys=('SEC_CONTACT',),optional=True):
        (folder/'insiders_latest.json').unlink(missing_ok=True)
        warnings.append('Insider retrieval failed')
    if contact and (folder/'insiders_latest.json').exists():
        metadata=json.loads((folder/'insiders_latest.json').read_bytes())
        print('SEC Form 4 filings read',metadata['filings_read'],'complete',metadata['complete'])
        filings.parent.mkdir(exist_ok=True)
        shutil.copyfile(folder/filings.name,filings)
    run('watchlist.py')
    run('weekly.py',keys=('FRED_API_KEY','ANTHROPIC_API_KEY'))
    series=json.loads((folder/'fred-status.json').read_text())
    print('FRED series received',series['received'],'of',series['expected'])
    if series['received']<series['expected']:
        warnings.append('Incomplete FRED refresh · retained dated releases where available')
    latest=json.loads((folder/'weekly_latest.json').read_bytes())
    if not latest.get('econ'):
        warnings.append('No economic releases available for latest report')
    if not latest.get('news'):
        warnings.append('No news summary available for latest report')
    names=[k+'.html' for k in PAGES]+[FULL,'track_record.json']
    return {k:c.digest((folder/k).read_bytes()) for k in names},dict(
        session=day,revision=os.getenv('GITHUB_SHA'),run=os.getenv('GITHUB_RUN_ID'),
        checked=datetime.now(timezone.utc).isoformat(),warnings=warnings,
        fred=series,evidence='Independent V2 collection · Yahoo Finance via yfinance, Wikipedia, dated SEC cache · same-run hashes')
