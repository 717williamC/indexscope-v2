"""Cache parsed Form 4 purchases by accession. One shared SEC request clock."""

import os, json, time, threading, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import pandas as pd
import insiders as ins

root = Path(sys.argv[1])
day = pd.Timestamp(sys.argv[2])
folder = root / "forms"
folder.mkdir(exist_ok=True)
hold = pd.read_excel(root / "spsm.xlsx", header=4).iloc[:604]
ids = {
    r["ticker"]: r["cik_str"] for r in json.loads((root / "ciks").read_text()).values()
}
table = pd.DataFrame(
    [
        dict(ticker=t, name=n, cik=ids[t])
        for t, n in zip(hold.Ticker, hold.Name)
        if t != "-"
    ]
)
lock = threading.Lock()
local = threading.local()
since = str((day - pd.Timedelta(days=60)).date())


def fetch(url):
    if not hasattr(local, "s"):
        local.s = ins.session(os.environ["SEC_CONTACT"])
    with lock:
        time.sleep(0.14)
    response = local.s.get(url, timeout=24)
    response.raise_for_status()
    return response


def filings(c):
    d = fetch(f"https://data.sec.gov/submissions/CIK{c:010d}.json").json()
    if int(d["cik"]) != c:
        raise ValueError()
    r = d["filings"]["recent"]
    return [
        (c, a, f, p)
        for a, f, p, k in zip(
            r["accessionNumber"],
            r["filingDate"],
            r["primaryDocument"],
            r["form"],
            strict=True,
        )
        if k == "4" and since < f <= str(day.date())
    ]


def parse(row):
    c, a, f, p = row
    if not a.replace("-", "").isdigit():
        raise ValueError()
    path = folder / (a + ".json")
    if not path.exists():
        xml = fetch(ins.xml_url(c, a, p)).text
        if "ownershipDocument" not in xml:
            raise ValueError()
        path.write_text(json.dumps(dict(cik=c, filed=f, buys=ins.parse_form4(xml))))
    item = json.loads(path.read_text())
    if item["cik"] != c or item["filed"] != f:
        raise ValueError()
    return item


def safe(fn, x):
    try:
        return fn(x)
    except Exception as e:
        print(type(e).__name__, str(x)[:24], flush=True)


with ThreadPoolExecutor(6) as pool:
    lists = list(pool.map(lambda c: safe(filings, c), sorted(set(table.cik))))
    rows = {v[1]: v for l in lists if l for v in l}
    print("issuers", len(lists) - lists.count(None), "forms", len(rows), flush=True)
    results = dict(zip(rows, pool.map(lambda v: safe(parse, v), rows.values())))
cache = {a: v for a, v in results.items() if v}
ins.save_cache(cache, root / "parsed.json")
ins.TIME_BUDGET = -1
out = root / "insiders.json"
data = ins.live(os.environ["SEC_CONTACT"], table, root / "parsed.json", out, day)
data.update(
    complete=None not in lists and len(cache) == len(rows),
    expected=len(rows),
    issuers=len(lists) - lists.count(None),
)
out.write_text(json.dumps(data))
