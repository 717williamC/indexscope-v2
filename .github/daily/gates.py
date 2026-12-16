"""Checks for a staged private build. Fail closed before promotion."""
import json,hashlib,math
import exchange_calendars as xc
def gate(raw,meta,D,archive):
    if hashlib.sha256(archive.read_bytes()).hexdigest()!=raw['source']:raise ValueError('provider bytes changed')
    if meta.get("yahoo"):
        if meta['yahoo']['source']!=raw['source'] or meta['yahoo']['day']!=D['technical']:raise ValueError("mixed sources")
        if meta['yahoo']['coverage']<.95*len(D['equities']):raise ValueError("insufficient quote coverage")
        known=set(D['library']['stocks'])
        if set(meta['patch'])!=known or set(meta['candidate']['scores'])!=known:raise ValueError("roster changed")
        if meta['candidate']['weights']!=D['experimental']['weights']:raise ValueError("formula change")
        if sum(bool(meta['patch'][t].get('mcap',D['library']['funds'][t]['mcap'])) for t in known)<.90*len(known):raise ValueError('cap coverage')
        seen={}
        for t in known:
            f={**D['library']['funds'][t],**meta['patch'][t]}
            key=f['issuerKey']
            if key in seen and seen[key]!=f['mcap']:raise ValueError('issuer inconsistency')
            seen[key]=f['mcap']
            for k in ('pe','pb','ps','forwardPE','mcap'):
                if f.get(k)!=None and not (math.isfinite(f[k]) and f[k]>0):raise ValueError('invalid valuation')
        for key,pin in json.loads(archive.read_bytes()).items():
            kind,t=key.split('/')
            if kind=="extra":
                if not any(t==s+suffix+".csv" for s in known for suffix in ("1d","1m","5m","15m","30m","quarterly","trailing")) or hashlib.sha256((archive.parent.parent/kind/t).read_bytes()).hexdigest()!=pin:raise ValueError("supplement changed")
                continue
            if kind not in ('history','info','income_stmt','balance_sheet','cashflow') or t not in known:raise ValueError("foreign source")
            if hashlib.sha256((archive.parent.parent/kind/(t+'.json')).read_bytes()).hexdigest()!=pin:raise ValueError("cache changed")
    market=xc.get_calendar('XNYS')
    if not market.is_session(D['technical']) or D['technical']!=D['fundamental']:raise ValueError('incompatible snapshots')
    allowed={D['technical'],market.previous_session(D['technical']).strftime('%Y-%m-%d')}
    if raw['end'] not in allowed:raise ValueError('daily series too old')
    sessions=market.sessions_window(raw['end'],-756).strftime('%Y-%m-%d').tolist()
    if sessions!=raw['dates']:raise ValueError('calendar gap')
    if set(raw['log'])!=set(D['library']['stocks']) or set(raw['bars'])!=set(meta['features']) or len(raw['bars'])<.9*len(raw['log']):raise ValueError('coverage mismatch')
    for t,(start,rows) in raw['bars'].items():
        z=meta['features'][t]
        if start!=sessions[-len(rows)] or z['date']!=sessions[-1] or rows[-1]!=[z[k] for k in 'ohlcv']:raise ValueError('stale feature '+t)
        for o,h,l,c,v in rows:
            if not (all(map(math.isfinite,[o,h,l,c,v])) and 0<l<=min(o,c)<=max(o,c)<=h and v>=0):raise ValueError('invalid bar '+t)
    for t,(start,rows) in raw.get('prior',{}).items():
        if t in raw['bars'] or start!=sessions[-len(rows)-1]:raise ValueError('prior date')
        for o,h,l,c,v in rows:
            if not (all(map(math.isfinite,[o,h,l,c,v])) and 0<l<=min(o,c)<=max(o,c)<=h and v>0):raise ValueError('prior OHLCV')
    for k,v in D['experimental']['eligible'].items():
        if abs(meta['candidate']['eligible'][k]-v)>max(5,v*.2):raise ValueError('review eligibility '+k)
