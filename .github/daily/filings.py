"""Read-only, paced SEC filing cover study. Cache original responses outside web root."""
from pathlib import Path
import json,subprocess,sys,time,hashlib,datetime,re
import xml.etree.ElementTree as ET
sys.path.insert(0,'audit')
from inventory import F,C,resolve,classification,D
dest=Path('../field')
def request(name,url):
    file=dest/name
    if file.exists():return file
    stop=dest/"optional-sec-paused"
    if stop.exists():raise ValueError("SEC paused")
    time.sleep(.55)
    ts=datetime.datetime.now(datetime.timezone.utc).isoformat()
    cmd=['curl','-sS','--max-time','35','-A','IndexScope research review https://github.com/717williamC/indexscope-v2',url,'-o',str(file)+'.tmp','-w','%{response_code}']
    code=subprocess.run(cmd,capture_output=True,text=True).stdout
    with (dest/'requests.jsonl').open('a') as handle:handle.write(json.dumps([url,ts,code])+chr(10))
    if code in ['403','429']:
        stop.touch()
        print("::warning::Optional SEC requests stopped on HTTP "+code+". Only existing evidence will be used.")
        raise ValueError("SEC paused")
    if code!='200':raise ValueError(code)
    Path(str(file)+'.tmp').replace(file)
    return file
def covers(file,cik):
    root=ET.parse(file)
    contexts={e.get('id'):e for e in root.iter() if e.tag.endswith('}context')}
    units={e.get('id') for e in root.iter() if e.tag.endswith('}unit') and ''.join(e.itertext()).strip().endswith(':shares')}
    out=[]
    for el in root.iter():
        if el.get('name')!='dei:EntityCommonStockSharesOutstanding':continue
        ctx=contexts[el.get('contextRef')]
        assert int(ctx.find('.//{*}identifier').text)==int(cik) and el.get('unitRef') in units and not el.get('sign')
        dims=[(x.get('dimension'),x.text) for x in ctx.iter() if x.get('dimension')]
        if el.get('format') in ('ixt:fixed-zero','ixt-sec:numwordsen') and ''.join(el.itertext()).strip().lower()=='no':
            out.append(dict(end=ctx.find('.//{*}instant').text,shares=0,dimensions=dims,precision=el.get('decimals')))
            continue
        val=float(''.join(el.itertext()).strip().replace(',',''))*10**int(el.get('scale','0'))
        assert val>=0 and val.is_integer()
        out.append(dict(end=ctx.find('.//{*}instant').text,shares=int(val),dimensions=dims,precision=el.get('decimals')))
    return out
def run(targets=None):
    done={}
    for t in targets or dict.fromkeys('V MA JPM GS AAPL MSFT AMD NVDA NKE BRK-B IBKR WMT NEE CVX XOM MOS NCLH'.split()+[t for t in F if classification(t)!='usable']):
        cik=next(k for k in C if C[k] is resolve(t))
        try:
            if cik in done:record=done[cik]
            else:
                s=json.loads(request(cik+'.sub','https://data.sec.gov/submissions/CIK'+cik.zfill(10)+'.json').read_bytes())
                assert int(s['cik'])==int(cik)
                r=s['filings']['recent']
                i=next(i for i,f in enumerate(r['form']) if f in ('10-K','10-Q','10-K/A','10-Q/A') and r['filingDate'][i]<=D['technical'])
                acc=r['accessionNumber'][i];doc=r['primaryDocument'][i]
                assert re.fullmatch(r'[a-zA-Z0-9._-]+',doc) and re.fullmatch(r'\d{10}-\d\d-\d{6}',acc)
                url='https://www.sec.gov/Archives/edgar/data/'+cik+'/'+acc.replace('-','')+'/'+doc
                f=request(acc+'.htm',url)
                record=dict(cik=cik,tickers=s['tickers'],form=r['form'][i],filed=r['filingDate'][i],accession=acc,url=url,sha256=hashlib.sha256(f.read_bytes()).hexdigest(),cover=covers(f,cik))
                done[cik]=record
            print(t,len(record['cover']),flush=True)
            (dest/(t+'.json')).write_text(json.dumps(record))
        except Exception as e:print(t,'error',str(e)[:65],flush=True)
if __name__=="__main__":run(sys.argv[1:])
