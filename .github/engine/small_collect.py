"""Private dated trial. Pass holdings, SEC ticker file, market close, cache root and contact."""

import sys, json, time, concurrent.futures as cf, requests, pandas as pd
from pathlib import Path
from small_sources import equity_rows
from fundamentals import extract
from research.discovery import SECTORS

hold, issuers, day, root, contact = sys.argv[1:]
if contact == "env":
    contact = __import__("os").environ["SEC_CONTACT"]
root = Path(root) / day
root.mkdir(parents=True, exist_ok=True)

symbols = equity_rows(hold).Ticker.tolist()
ids = {v["ticker"]: v["cik_str"] for v in json.load(open(issuers)).values()}


def get(job, attempt=0):
    k, t = job
    if (k == "p" and root.parent.name == "facts") or (
        k == "s" and root.parent.name == "sc5"
    ):
        return
    path = root / (k + str(t) + ".json")
    if path.exists():
        return
    try:
        if k == "s":
            data = requests.get(
                f"https://data.sec.gov/api/xbrl/companyfacts/CIK{t:010d}.json",
                headers={"User-Agent": "IndexScope " + contact},
                timeout=25,
            ).json()
            assert int(data["cik"]) == t
            result = extract(data, day)
        else:
            data = requests.get(
                f"https://query2.finance.yahoo.com/v8/finance/chart/{t}?range=5y&interval=1d",
                headers={"User-Agent": "Mozilla/5.0"},
                timeout=20,
            ).json()["chart"]["result"][0]
            assert data["meta"]["symbol"] == t and data["meta"]["currency"] == "USD"
            result = data
        path.write_text(json.dumps(result))
    except Exception as e:
        if attempt < 3 and isinstance(e, (requests.RequestException, ValueError, KeyError, TypeError)):
            time.sleep(4 * (attempt + 1))
            return get(job, attempt + 1)
        print(k, t, type(e).__name__, flush=True)


with cf.ThreadPoolExecutor(10) as pool:
    for t, c in __import__("itertools").zip_longest(
        [
            "IJR",
            "IWD",
            "IWF",
            "^IRX",
            *__import__("sp500_screener").ETF_ASSETS,
            *set(SECTORS.values()),
            *symbols,
        ],
        sorted({ids[t] for t in symbols}),
    ):
        if t:
            pool.submit(get, ("p", t))
        if c:
            pool.submit(get, ("s", c))
        time.sleep(0.25)
