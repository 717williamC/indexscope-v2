"""Recheck daily range errors against same-session data. Never clip prices."""
import pandas as pd
import numpy as np
import hashlib
from datetime import date,timedelta
from pathlib import Path
import json,time

def recovery(t,last,log):
    from market import base,day,cal,positive
    for freq in ('1d','1m','5m','15m','30m'):
        path=base/'extra'/f'{t}{freq}.csv'
        if not path.exists(): continue
        x=pd.read_csv(path,index_col=0)
        if x.empty:continue
        if freq=='1d':
            if len(x)!=1 or str(pd.Timestamp(x.index[0]).date())!=day:continue
            row=x.iloc[0]
            if abs(row.Close-last['Close'])>.0051 or row.Volume!=last['Volume']:continue
        else:
            axis=pd.date_range(cal.session_open(day),cal.session_close(day),freq=freq[:-1]+'min',inclusive='left')
            if not pd.to_datetime(x.index,utc=True).equals(axis):continue
        if not np.isfinite(x[['Open','High','Low','Close']]).all().all() or (x.Low<=0).any() or (x.Low>x[['Open','Close']].min(axis=1)).any() or (x.High<x[['Open','Close']].max(axis=1)).any():continue
        hi,lo=x.High.max(),x.Low.min()
        if freq=="1d":
            if abs(row.Open-last["Open"])>.0051:continue
            log.update(rangeSource=freq,rangeHash=hashlib.sha256(path.read_bytes()).hexdigest())
            return dict(last,Open=float(row.Open),High=float(hi),Low=float(lo),Close=float(row.Close))
        if abs(x.Open.iloc[0]-last['Open'])>1e-6:continue
        last=dict(last,Open=float(x.Open.iloc[0]))
        if not lo<=min(last['Open'],last['Close'])<=max(last['Open'],last['Close'])<=hi:continue
        log.update(rangeSource=freq,rangeHash=hashlib.sha256(path.read_bytes()).hexdigest())
        return dict(last,High=float(hi),Low=float(lo))
    return None

def fetch():
    from market import day,base
    import collect,yfinance as yf
    from inventory import S,F
    collect.dest=base
    session=collect.Trial(impersonate='chrome')
    folder=base/'extra'
    folder.mkdir(exist_ok=True)
    observations=json.loads((base/'built/observations.json').read_bytes())
    for t in S:
        modes=[]
        if observations[t].get('excluded')=='Invalid daily range':modes+=['1d','1m','5m','15m','30m']
        if (F[t].get('period') or '')<(date.fromisoformat(day)-timedelta(days=365)).isoformat():modes+=['quarterly','trailing']
        for freq in modes:
            path=folder/f'{t}{freq}.csv'
            if path.exists():continue
            time.sleep(1)
            try:
                obj=yf.Ticker(t,session=session)
                frame=obj.get_income_stmt(freq=freq) if freq in ('quarterly','trailing') else obj.history(start=day,end=str(date.fromisoformat(day)+timedelta(days=1)),interval=freq,auto_adjust=False,actions=True,keepna=True)
                if not frame.empty:frame.to_csv(path)
            except Exception as exc:print(t,freq,type(exc).__name__)

if __name__=='__main__':fetch()
