import json,re,collections,datetime as dt
from pathlib import Path
root=Path(__file__).resolve().parents[2]
D=json.loads((root/'index.html').read_text().split('id="snapshot">')[1].split('</script>')[0])
L=D['library'];F=L['funds'];S=L['stocks'];E=D['experimental']
cache_data=json.loads((root/'.github/engine/fundamentals_cache.json').read_bytes())
C=cache_data['companies']
date=dt.date.fromisoformat
def match(f,c):
 return f['period']==c.get('ttm_end') and all(h==c.get('annual',{}).get(k,{}) for k,h in f['hist'].items())
def issuer_matches(funds, companies, membership):
    if membership is None:  # Older snapshots have no explicit identity map.
        return {t:[k for k,c in companies.items() if match(f,c)] for t,f in funds.items()}
    if set(membership) != set(funds):
        raise ValueError('SEC roster mismatch')
    result = {}
    for t,f in funds.items():
        k = membership[t]
        if not k.isdecimal() or int(k)<=0:
            raise ValueError('Invalid SEC issuer')
        if k not in companies:
            if 'SEC fundamentals unavailable' not in f['flags'] or f['mcap'] is not None:
                raise ValueError('Unexpected missing SEC record: '+t)
            # In-memory only. Never cache this as a successful retrieval.
            companies[k] = {'ttm':{}, 'annual':{}, 'bs':{}, 'unavailable':True}
        if not match(f,companies[k]) or (companies[k].get('unavailable') and
                ('SEC fundamentals unavailable' not in f['flags'] or f['mcap'] is not None)):
            raise ValueError('SEC statement mismatch: '+t)
        result[t] = [k]
    return result

matches=issuer_matches(F,C,cache_data.get('membership'))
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
