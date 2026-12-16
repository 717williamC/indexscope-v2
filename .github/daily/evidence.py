"""Separate descriptive supplements from legacy scoring inputs."""
from market import day,base,digest,stamp,read
from inventory import F,C,L,resolve,date
import pandas as pd
import json,re,math
from pathlib import Path
from datetime import timedelta

folder=Path('../field')
def statements(t):
    results={}
    for freq in ['trailing','quarterly']:
        file=base/'extra'/f'{t}{freq}.csv'
        if not file.exists() or read('info',t).get('financialCurrency')!='USD':continue
        f=pd.read_csv(file,index_col=0)
        if not len(f.columns) or not f.index.is_unique:continue
        end=f.columns[0]
        if not 0<=(date(day)-date(end)).days<=365:continue
        record={'end':end,'sha256':digest(file)}
        for key in ['OperatingRevenue','NetIncome','OperatingIncome']:
            v=f.iloc[:,0].get(key)
            if v is not None and math.isfinite(v):record[key]=float(v)
        if 'NetIncome' in record:results[freq]=record
    if 'quarterly' in results and 'trailing' not in results:
        result=bridge(t,results['quarterly']['end'])
        if result:results['trailing']=result
    return results

def records(t):
    k=next(k for k,c in C.items() if resolve(t) is c)
    file=folder/(k+'.sub')
    if not file.exists():return []
    sub=json.loads(file.read_bytes())
    if int(k)!=int(sub['cik']) or t not in sub['tickers']:return []
    filings=sub['filings']['recent']
    results=[]
    for form,end,acc,accepted,filed in zip(*(filings[x] for x in ('form','reportDate','accessionNumber','acceptanceDateTime','filingDate'))):
        if form not in ('10-Q','10-K','10-Q/A','10-K/A','4','4/A') or not re.fullmatch(r'\d{10}-\d\d-\d{6}',acc):continue
        if not filed<=day or not accepted or accepted[:10]>day:continue
        if form.startswith('4') and filed<=str(date(day)-timedelta(days=60)):continue
        if not form.startswith('4') and filed<str(date(day)-timedelta(days=365)):continue
        results.append(dict(form=form,end=end,filed=filed,accepted=accepted,link=f"https://www.sec.gov/Archives/edgar/data/{int(k)}/{acc.replace('-','')}/{acc}-index.html"))
    return results

def add(meta,out):
    purchases=folder/'buys.json'
    trades=json.loads(purchases.read_bytes()) if purchases.exists() else []
    result={}
    for t in F:
        forms=records(t)
        filings=[x for x in forms if x['form'].startswith('10')]
        buys=[b for b in trades if b['t']==t and any(b['link'].rsplit('/',1)[0]==x['link'].rsplit('/',1)[0] for x in forms if x['form']=='4')]
        result[t]=dict(latest=filings[0] if filings else None,forms=[x for x in forms if x['form'].startswith('4')],buys=buys,financial=statements(t))
    meta['records']=result
    print('SEC latest, Form 4 links, purchase rows, supplemental statements',sum(bool(x['latest']) for x in result.values()),sum(len(x['forms']) for x in result.values()),sum(len(x['buys']) for x in result.values()),sum(bool(x['financial']) for x in result.values()))
    df=pd.read_csv(out/'financial.csv',dtype=str,keep_default_na=False)
    for t,r in result.items():
        for key,v in (r['latest'] or {}).items():df.loc[df.ticker==t,'sec_'+key]=v
        for freq,rec in r['financial'].items():
            for key,v in rec.items():df.loc[df.ticker==t,freq+'_'+key]=v
    df.to_csv(out/'financial.csv',index=False)

def bridge(t,end):
    """Subsequent YTD plus the prior fiscal stub less the same stub through Q3."""
    from filings import request
    from datetime import date as civil
    k=next(k for k,c in C.items() if resolve(t) is c)
    if not end.endswith('-09-30'):return None
    try:
        f=request(t+'companyfacts.json',f'https://data.sec.gov/api/xbrl/companyfacts/CIK{int(k):010}.json')
        data=json.loads(f.read_bytes())
        if int(data['cik'])!=int(k):return None
        y=int(end[:4])
        out={'end':end,'sha256':digest(f),'basis':'SEC successor stub plus YTD'}
        sources=set()
        for tag,key in [('NetIncomeLoss','NetIncome'),('RevenueFromContractWithCustomerExcludingAssessedTax','Revenue')]:
            facts=data['facts']['us-gaap'][tag]['units']['USD']
            rows={(x['start'],x['end']):x for x in sorted(facts,key=lambda x:x['filed']) if x.get('start') and x['filed']<=day and x['form'] in ('10-Q','10-K')}
            starts=[s for s,e in rows if e==f'{y-1}-12-31' and f'{y-1}-01-01'<s<f'{y-1}-09-30' and (s,f'{y-1}-09-30') in rows]
            if len(starts)!=1:return None
            a,b,c=rows[starts[0],f'{y-1}-12-31'],rows[starts[0],f'{y-1}-09-30'],rows[f'{y}-01-01',end]
            if [r['form'] for r in (a,b,c)]!=['10-K','10-Q','10-Q']:return None
            sources.update(r['accn'] for r in (a,b,c))
            out[key]=a['val']-b['val']+c['val']
        out['accessions']=' '.join(sorted(sources))
        return out
    except (KeyError,ValueError,OSError):return None
