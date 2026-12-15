"""Build only from a validated independent V2 collection."""
import json, os
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from operational.launch import capture, target
from operational.refresh import refresh
from operational.export import pack, require, c
from operational.movement import changes

marker = b'<script type="application/json" id="snapshot">'
def read(raw):
    return json.loads(raw.split(marker,1)[1].split(b'</script>',1)[0])

def picks(d):
    return [{k:r[k] for k in ('date','rule','picks')} for r in d['cohorts']]

def promote(page, raw, enrich=False):
    original = page.read_bytes()
    old, new = read(original), read(raw)
    a,b = old['monitor']['current'], new['monitor']['current']
    require((b['asof'] > a['asof'] or (enrich and b['asof']==a['asof'])) and b['method']==a['method'], 'Date or methodology mismatch')
    require(new['fetched'] >= old['fetched'] and all(r in picks(new) for r in picks(old)), 'Cache or picks regressed')
    require(len(new['experimental']['weights'])==8 and (not old['confirmed'] or new['confirmed']), 'Coverage')
    sources = {r['name']:r for r in a['sources']}
    require(set(sources)=={r['name'] for r in b['sources']}, 'Source set')
    for r in b['sources']:
        prior = sources[r['name']]
        require(r['date']>=prior['date'] and r['schema']==prior['schema'], 'Source regression')
        if r['sha']!=prior['sha']:
            b['changed'].append(r['name'])
        if r['count']<prior['count']:
            new['monitor']['alerts'].append(r['name']+' row count decreased')
    base=old
    if b['asof']==a['asof']:
        require(new['technical']==old['technical'], 'Session mismatch')
        previous=next(r for r in old['monitor']['history'] if r['asof']<a['asof'])
        base=read((page.parent/'versions'/previous['id']/'index.html').read_bytes())
    new['movement']=changes(base['experimental'],new['experimental'])
    key=c.digest(original)
    new['monitor']['history']=[dict(a,id=key),*old['monitor']['history']]
    before, tail=original.split(marker,1)
    after=tail.split(b'</script>',1)[1]
    payload=json.dumps(new,ensure_ascii=True,separators=(',',':')).replace('<','\\u003c').encode()
    html=before+marker+payload+b'</script>'+after
    require(read(html)==new,'Serialization')
    # Freeze the outgoing UI too, with relative links to sibling snapshots.
    archive=page.parent/'versions'/key
    archive.mkdir()
    for asset in ('app.js','styles.css'):
        (archive/asset).write_bytes((page.parent/asset).read_bytes())
    (archive/'index.html').write_bytes(original.replace(b'<body>',b'<body><p>Archived snapshot</p>').replace(b'"archived":false',b'"archived":true',1))
    page.write_bytes(html)

def run():
    page=Path('index.html')
    day=target(datetime.now(timezone.utc))
    enrich=os.getenv('ENRICH')=='yes'
    current=read(page.read_bytes())['technical']
    if not day or current>day or (current==day and not enrich):
        print('No new session due')
        return
    with TemporaryDirectory() as tmp:
        base=Path(tmp)
        feed=base/'feed'
        feed.mkdir()
        pins,receipt=capture(day,feed)
        (base/'pins').write_bytes(pack(pins))
        refresh(base/'state',feed,base/'pins',receipt=receipt)
        promote(page,(base/'state/index.html').read_bytes(),enrich)

        from shutil import copyfile
        copyfile(feed/'fundamentals_cache.json',Path(__file__).parent/'engine/fundamentals_cache.json')

if __name__=='__main__':
    run()
