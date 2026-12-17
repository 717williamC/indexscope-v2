"""Reprice reviewed share evidence only against matching SEC submissions."""
import json
from pathlib import Path
from datetime import date

def current(doc, sub, ticker, day):
    if int(doc['cik']) != int(sub['cik']) or ticker not in sub['tickers']:
        return False
    recent=sub['filings']['recent']
    for form,acc,when in zip(recent['form'],recent['accessionNumber'],recent['filingDate']):
        if when<=day and form in ('10-K','10-Q','10-K/A','10-Q/A'):
            return acc==doc['accession'] and 0<=(date.fromisoformat(day)-date.fromisoformat(doc['filed'])).days<=120
    return False

def reuse(t, group, a, sub, day, stock, item):
    doc=item['doc']
    if not current(doc,sub,t,day) or not item.get('units'):
        return None
    if not a.get('sharesOutstanding') or a['sharesOutstanding'] != item['shares']:
        return None
    if not a.get('marketCap') or abs(a['marketCap']/stock[t]['c']/item['implied']-1)>.002:
        return None
    if set(item['units'])!=set(group):
        return None
    cap=sum(stock[k]['c']*n for k,n in sorted(item['units'].items()))
    # A provider-based estimate still uses today's actual provider value.
    if item['basis'].startswith('Yahoo'):
        cap=a['marketCap']
    return cap, item['basis']+' · matching SEC filing reused',doc

def eligible():
    from inventory import C,resolve,S
    from market import read,aligned,day
    evidence=json.loads(Path(__file__).with_name('reviewed.json').read_bytes())
    valid={}
    for t,item in evidence.items():
        path=Path('../field')/(item['doc']['cik']+'.sub')
        if t not in S or not path.exists() or C.get(item['doc']['cik']) is not resolve(t): continue
        group=[k for k in S if resolve(k) is resolve(t)]
        a=read('info',t)
        if not aligned(a,t):continue
        result=reuse(t,group,a,json.loads(path.read_bytes()),day,S,item)
        if result:valid[t]=result
    return {t:r for t,r in valid.items() if all(k in valid for k in evidence[t]['units'])}
