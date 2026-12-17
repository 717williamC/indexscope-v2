"""Use the existing V2 Form 4 pass and retrieve missing EDGAR submissions."""
from inventory import *
from filings import request,run,dest
from market import read,aligned
from finance import within
import re
dest.mkdir(exist_ok=True)
from reuse import eligible
reviewed=eligible()
wanted=[]
for t in F:
    k=next(k for k,c in C.items() if resolve(t) is c)
    if not k.isdecimal():raise ValueError('CIK')
    try:request(k+'.sub','https://data.sec.gov/submissions/CIK'+k.zfill(10)+'.json')
    except ValueError:continue
    quote=read('info',t)
    if t not in reviewed and aligned(quote,t) and (classification(t)!='usable' or not within(quote.get('marketCap'),F[t]['mcap'],.05)):
        wanted.append(t)
if wanted:run(wanted)
# Retain public filing links only. No raw XML or contact information in the app.
cache=Path('.form4/insider_cache.json')
if cache.exists():
    trades=[]
    suggested={str(int(r['cik'])):r['t'] for r in L['lists']['sugg'] if r.get('cik')}
    for acc,row in json.loads(cache.read_bytes()).items():
        k=str(row['cik'])
        if k not in suggested or not re.fullmatch(r'\d{10}-\d\d-\d{6}',acc):continue
        link=f"https://www.sec.gov/Archives/edgar/data/{k}/{acc.replace('-','')}/{acc}-index.html"
        for b in row['buys']:
            trades.append(dict(t=suggested[k],filed=row['filed'],link=link,**b))
    (dest/'buys.json').write_text(json.dumps(trades))
