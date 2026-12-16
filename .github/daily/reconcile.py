"""One reviewed vintage only. Keep source facts, estimates and scores separate."""
import sys,html,hashlib,csv
sys.path[:0]=['audit','.github/engine']
from inventory import *
from research.discovery import analyze
folder=Path('../field')
# Economic equivalence, not a claim of identical votes or trading prices.
rights={
 'NEE':'Issuer common stock only',
 'HRL':'CommonStockMember',
 'RDDT':'Class A and Class B common stock have identical rights except with respect to voting',
 'MA':'convertible on a one-for-one basis into shares of Class A common stock',
 'NKE':'Each share of Class A Common Stock is convertible into one share of Class B Common Stock',
 'BRK-B':'dividend and distribution rights equal to one-fifteen-hundredth',
 'IBKR':'identical rights to earnings and dividends and in liquidation',
 'APP':'Class A and Class B common stock are identical, except with respect to voting',
 'COIN':'Class B common stock are identical, except with respect to voting',
 'DDOG':'Class A and Class B common stock are identical, except with respect to voting',
 'PLTR':'all have the same rights, except with respect to voting and conversion rights',
 'RL':'converted immediately into Class A common stock on a one-for-one basis',
}
def evidence(t,rec):
 assert t in rec['tickers'] and C[rec['cik']] is resolve(t)
 def source(key):
    path=folder/(key['accession']+'.htm')
    return hashlib.sha256(path.read_bytes()).hexdigest(),path
 digest,path=source(rec)
 assert digest==rec['sha256']
 ref=json.loads((folder/(t+'K.json')).read_text()) if t in ('MA','NKE') else rec
 digest,path=source(ref)
 text=' '.join(html.unescape(re.sub('<[^>]+>',' ',path.read_text())).split())
 if t not in ('NEE','HRL'):assert rights[t] in text,t
 classes='ABF' if t=='PLTR' else 'AB'
 rows=rec['cover']
 if t=='NEE':
    assert len(rows)==2 and not rows[0]['dimensions'] and rows[1]['dimensions']==[['dei:LegalEntityAxis','nee:FloridaPowerLightCompanyMember']]
    assert rows[0]['shares']>0 and resolve(t)['shares_end']<rows[0]['end']<=rec['filed']<=D['technical']
    rec.update(reason='Issuer common stock only · excludes utility subsidiary',reference=ref['url'],referenceHash=digest,equivalent=rows[0]['shares'])
    return rows[0]['shares'],rows[0]['end']
 if t=='HRL':
    assert [r['dimensions'] for r in rows]==[[['us-gaap:StatementClassOfStockAxis','us-gaap:'+k+'CommonStockMember']] for k in ('','Nonvoting')]
    assert rows[0]['shares']>0 and rows[1]['shares']==0 and rows[1]['end']==rows[0]['end']<=rec['filed']<=D['technical']
    rec.update(reason='Common stock only · nonvoting shares explicitly zero',reference=ref['url'],referenceHash=digest,equivalent=rows[0]['shares'])
    return rows[0]['shares'],rows[0]['end']
 if t=='RDDT':
    assert len(rows)==3 and rows[2]['shares']==0 and rows[2]['end']==rows[0]['end'] and rows[2]['dimensions']==[['us-gaap:StatementClassOfStockAxis','us-gaap:CommonClassCMember']]
    rows=rows[:2]
 assert len(rows)==len(classes)
 d=rows[0]['end']
 assert d<=rec['filed']<=D['technical'] and (date(D['technical'])-date(d)).days<=120
 count=0
 for k,r in zip(classes,rows):
    axis,name=r['dimensions'][0]
    assert len(r['dimensions'])==1 and axis=='us-gaap:StatementClassOfStockAxis' and name.split(':')[1]=='CommonClass'+k+'Member'
    assert r['end']==d and r['shares']>0
    count+=r['shares']*(1500 if k=='A' and t=='BRK-B' else 1)
 rec.update(reason=rights[t],reference=ref['url'],referenceHash=digest,equivalent=count)
 return count,d
def review(meta,out):
 assert D['technical']==D['fundamental']==E['date']
 et={x['t']:x for x in L['etfs']}
 def run(f):return analyze(S,f,et,date(D['technical']))
 base=run(F)
 assert all(base[k]==E[k] for k in ('weights','scores','top','ranks'))
 docs={};patch={};funds={}
 for t,f in F.items():
    file=folder/(t+'.json');c=resolve(t);b=c['bs'];a=c['ttm']
    if file.exists():
        doc=json.loads(file.read_text())
        if doc['filed']<=D['technical'] and (date(D['technical'])-date(doc['filed'])).days<=120 and doc['cik'] in C and C[doc['cik']] is c and t in doc['tickers']:docs[t]=doc
    r=f.copy();funds[t]=r
    if classification(t)!='usable':
        r.update(dict.fromkeys('mcap pe pb ps ev_ebitda fcf_yield'.split()))
    if t in rights and t in docs and (t not in ("MA","NKE") or (folder/(t+"K.json")).exists()) and all(0<=(date(D['technical'])-date(x['end'])).days<=120 for x in docs[t]['cover']):
        count,d=evidence(t,docs[t])
        cap=count*r['price']
        meta['dates'][t]=d
        def ratio(x):return round(cap/x,4) if x and x>0 else None
        r.update(mcap=cap,pe=ratio(a.get('netinc')),pb=ratio(b.get('equity')))
        if not f['fin']:
            r['ps']=ratio(a.get('revenue'))
            if a.get('ocf')!=None and (a.get('capex') or 0)>=0 and a.get('capex')!=None:r['fcf_yield']=round((a['ocf']-a['capex'])/cap,6)
    if 'debt' in meta['omit'].get(t,[]) or (f['debt_eq'] or 0)<0:r['debt_eq']=None
    if not f['period'] or not 0<=(date(D['technical'])-date(f['period'])).days<=365:r['debt_eq']=None
    aligned=c.get('bs_end')==f['period'] and f['period'] and 0<=(date(D['technical'])-date(f['period'])).days<=365
    if not aligned:r.update(roe=None,roic=None,netdebt_ebitda=None,ev_ebitda=None)
    debt=[b.get(k) for k in ('ltdebt','stdebt','shortborrow')]
    ev=None
    if t in rights and not f['fin']:r['ev_ebitda']=None
    if not f['fin'] and r['mcap'] and all(x!=None and x>=0 for x in debt) and b.get('cash')!=None:
        ev=r['mcap']+sum(debt)-b['cash']
        if aligned and a.get('opinc')!=None and a.get('da')!=None and a['opinc']+a['da']>0:
            r['ev_ebitda']=round(ev/(a['opinc']+a['da']),4)
    patch[t]={k:v for k,v in r.items() if f[k]!=v}
    def pct(n,d):return 100*n/d if n!=None and d and d>0 else None
    patch[t].update(balanceDate=c.get('bs_end'),statement=a,balance=b,evUSD=ev,assetsUSD=b.get('assets'),cashUSD=b.get('cash'),bookUSD=b.get('equity'),roaEnd=pct(a.get('netinc'),b.get('assets')) if aligned else None,shareObs=docs[t]['equivalent'] if docs.get(t,{}).get('equivalent') else c.get('shares') if classification(t)=='usable' else None)
 from finance import enrich
 enrich(meta,docs,patch,funds,out)
 cand=run({t:dict(f,mcap=None) if docs.get(t,{}).get('structuralBreak') else f for t,f in funds.items()})
 cand.update(version=E['version']+' · inputs review 2',inputs={**E['inputs'],'yahoo':meta['yahoo']['source']},code=E['code'])
 meta.update(candidate=cand,docs=docs,patch=patch,baselineDates={t:resolve(t).get('shares_end') for t in F})
 print('docs',len(docs),'usable',sum(bool(x['mcap']) for x in funds.values()))
 def order(x,m):
    return sorted([t for t in S if x['scores'][t][m]!=None],key=lambda t:(-x['scores'][t][m],t))
 with open(out/'changes.csv','w') as file:
    w=csv.writer(file);w.writerow('ticker sector model factor beforeRaw afterRaw beforePct afterPct beforePoints afterPoints beforeScore afterScore beforeRank afterRank beforeCap afterCap cause'.split())
    for m,weights in {**E['weights'],'Legacy':{}}.items():
        p,q=order(E,m),order(cand,m)
        print(m,len(p),len(q),[len(set(p[:n])&set(q[:n])) for n in [10,25,50]],sum(E['scores'][t][m]!=cand['scores'][t][m] for t in S))
        for t in sorted(S):
            direct=any(E['raw'][t][k]!=cand['raw'][t][k] for k in weights)
            for k,v in (weights or {'Legacy':100}).items():
                x,y=[z['ranks'][t].get(k) for z in (E,cand)]
                w.writerow([t,S[t]['s'],m,k,E['raw'][t].get(k),cand['raw'][t].get(k),x,y,*[u*v/100 if u!=None else None for u in (x,y)],E['scores'][t][m],cand['scores'][t][m],p.index(t)+1 if t in p else None,q.index(t)+1 if t in q else None,F[t]['mcap'],funds[t]['mcap'],'direct' if direct else 'peer' if x!=y else 'unchanged'])
