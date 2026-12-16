"""Recompute the current V2 overlay and the four related downloads in staging."""
from reconcile import *
from market import cache,base
from verify import verify
from gates import gate
from evidence import add
from tempfile import TemporaryDirectory

def replace(page,name,obj):
    a,b=page.split('id="'+name+'">')
    rest=b.split('</script>',1)[1]
    payload=json.dumps(obj,separators=(',',':'),allow_nan=False).replace('<','\\u003c')
    return a+'id="'+name+'">'+payload+'</script>'+rest

def build(out):
    assert D['fetched']==json.load(open(root/'.github/engine/fundamentals_cache.json'))['fetched']
    meta=dict(date=D['fundamental'],source=E['inputs']['fundamental'],dates={t:resolve(t).get('shares_end') for t in F})
    meta['omit']={}
    for t in F:
     c=resolve(t)
     missing=[]
     if not any(c['bs'].get(k) is not None for k in ['ltdebt','stdebt','shortborrow']):missing.append("debt")
     for key in ['capex','da']:
        if c['ttm'].get(key) is None:missing.append(key)
     if missing:meta['omit'][t]=missing
    review(meta,out)
    meta["features"]=json.loads((cache/"features.json").read_bytes())
    raw=json.loads((cache/'daily.json').read_bytes())
    gate(raw,meta,D,cache/'manifest.json')
    verify(meta,out)
    add(meta,out)
    obs=json.loads((cache/'observations.json').read_bytes())
    meta['ranges']={t:v['rangeSource'] for t,v in obs.items() if 'rangeSource' in v}
    for t,freq in meta['ranges'].items():
        meta['patch'][t]['barNote']='Dated daily recheck' if freq=='1d' else 'High and low from '+freq+' bars, daily volume and closing quote'
    meta['candidate']['version']=E['version']+' · inputs review 2'
    page=(root/'index.html').read_text()
    page=replace(replace(page,'review-dates',meta),'daily-bars',raw)
    (out/'index.html').write_text(page)
    assert (out/'legacy.csv').exists()

if __name__=='__main__':
    with TemporaryDirectory(dir=root.parent) as tmp:
        out=Path(tmp)
        build(out)
        for file in sorted(out.iterdir(),key=lambda p:p.name=='index.html'):
            file.replace(root/file.name)
