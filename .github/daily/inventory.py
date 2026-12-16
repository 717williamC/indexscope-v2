import json,re,collections,datetime as dt
from pathlib import Path
root=Path(__file__).resolve().parents[2]
D=json.loads((root/'index.html').read_text().split('id="snapshot">')[1].split('</script>')[0])
L=D['library'];F=L['funds'];S=L['stocks'];E=D['experimental']
C=json.load(open(root/'.github/engine/fundamentals_cache.json'))['companies']
date=dt.date.fromisoformat
def match(f,c):
 return f['period']==c.get('ttm_end') and all(h==c.get('annual',{}).get(k,{}) for k,h in f['hist'].items())
matches={t:[k for k,c in C.items() if match(f,c)] for t,f in F.items()}
def age(c):return (date(D['technical'])-date(c.get('shares_end'))).days if c.get('shares_end') else None
if __name__=='__main__':
 print(collections.Counter(map(len,matches.values())))
 for t,ks in matches.items():
  if len(ks)!=1:print('ambiguous',t,len(ks));continue
  c=C[ks[0]]
  if not c.get('shares') or age(c)>365:print(t,ks[0],c.get('shares'),c.get('shares_end'),F[t]['pe'])
 print('counts',collections.Counter(c.get('shares_end') and c.get('shares_end')[:4] for c in C.values()))
 print('missing',[(t,f['period'],f['mcap']) for t,f in F.items() if not f['period']])
def resolve(t):
    f=F[t]
    ids=matches[t]
    if len(ids)>1:
        ids=[k for k in ids if C[k].get('shares') and abs(f['mcap']/C[k]['shares']-f['price'])<.0051]
    assert len(ids)==1,t
    return C[ids[0]]
def classification(t):
    c=resolve(t); f=F[t]
    if c.get('shares') is None:return 'no count'
    if not c['shares']:return 'zero'
    if c['shares']<1e6:return 'suspect'
    if not c.get('shares_end') or not 0<=age(c)<=365:return 'old'
    return 'usable'
