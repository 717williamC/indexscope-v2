"""Private operational cache. Original bytes retained outside the website."""
from pathlib import Path
import json,sys,time,hashlib,zipfile
import pandas as pd,numpy as np,exchange_calendars as xc
sys.path.insert(0,'audit')
from inventory import S,F,D
def validated(frame,dates):
    if frame.index.has_duplicates or not frame.index.is_monotonic_increasing:raise ValueError('duplicate or unsorted')
    if len(frame.index.difference(dates)):raise ValueError('off calendar')
    b=frame.reindex(dates)
    invalid=(~np.isfinite(b).all(axis=1))|(b.iloc[:,:4].min(axis=1)<=0)|(b.volume<0)|(b.low>b[['open','close']].min(axis=1))|(b.high<b[['open','close']].max(axis=1))
    shock=b.close.pct_change(fill_method=None).abs()>.35
    start=max(np.flatnonzero(invalid|shock),default=-1)+1
    return b.iloc[start:],int(shock.sum()),int(invalid.sum())
def build(file,folder):
    start=time.monotonic()
    z=zipfile.ZipFile(file); identity=pd.read_csv(z.open('sp500_companies.csv')).set_index('symbol')
    identity.index=identity.index.str.replace('.','-',regex=False)
    assert identity.index.is_unique
    dates=xc.get_calendar('XNYS').sessions_in_range('2023-01-01',D['technical']).strftime('%Y-%m-%d')
    cutoff=dates[-2]
    data=pd.concat([chunk[chunk.date.between(dates[0],cutoff)] for chunk in pd.read_csv(z.open('sp500_stocks.csv'),chunksize=150000)])
    data.symbol=data.symbol.str.replace('.','-',regex=False)
    dates=dates[:-1];assert data.date.max()==cutoff
    print('sectors',[(t,identity.loc[t,'sector'],r['s']) for t,r in S.items() if t in identity.index and identity.loc[t,'sector']!=r['s']][:6])
    bars={};log={};out=folder/'daily.json'
    for t,r in S.items():
        a=data[data.symbol==t].set_index('date').drop(columns='symbol')
        if a.empty:log[t]='No series';continue
        if t not in identity.index or identity.loc[t,'sector']!=r['s']:log[t]='Sector mismatch';continue
        try:b,shock,invalid=validated(a,dates)
        except ValueError as e:log[t]=str(e);continue
        check=b.close.reindex(dates[-125::2]); px=np.array(r['px'],dtype=float)
        keep=check.notna()&np.isfinite(px)
        if keep.sum()<10 or max(abs(check[keep]-px[keep]))>.0051:log[t]='Close reconciliation failed';continue
        b=b.tail(756)
        bars[t]=[b.index[0],[[round(float(v),5) for v in row[:4]]+[int(row[4])] for row in b.values]]
        log[t]=[len(b),shock,invalid,int(keep.sum())]
    record=dict(end=cutoff,dates=dates[-756:].tolist(),bars=bars,source=hashlib.sha256(file.read_bytes()).hexdigest(),log=log)
    print(len(bars),{n:sum(len(v[1])>=n for v in bars.values()) for n in [20,50,200,253,500,756]},[t for t in log if t not in bars][:14],time.monotonic()-start)
    assert len(bars)>=.90*len(S)
    tmp=out.with_suffix('.tmp');tmp.write_text(json.dumps(record,separators=(',',':'),allow_nan=False));tmp.replace(out)
if __name__=='__main__':build(Path('../latest.zip'),Path('../field'))

def append_sessions(cached, incoming, sessions, basis, incoming_basis):
    """Stage a same-provider delta with overlap. Never splice revised series."""
    if not basis or basis != incoming_basis or cached.empty or incoming.empty:
        raise ValueError('provider or basis mismatch')
    if not incoming.columns.equals(cached.columns) or not incoming.index.is_unique or not incoming.index.is_monotonic_increasing:
        raise ValueError('schema or ordering mismatch')
    overlap=cached.index.intersection(incoming.index)
    if not len(overlap) or cached.index[-1] not in overlap:
        raise ValueError('no overlap at cutoff')
    if not np.array_equal(cached.loc[overlap].values,incoming.loc[overlap].values):
        raise ValueError('revised basis or values, reconcile before use')
    merged=pd.concat([cached,incoming.loc[incoming.index>cached.index[-1]]])
    result,shocks,invalid=validated(merged,sessions)
    if shocks or invalid or len(merged)!=len(sessions):
        raise ValueError('gap, suspect split or invalid observation')
    return result
