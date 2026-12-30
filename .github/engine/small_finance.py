"""Retrieve issuer fiscal-year supplements only for gaps in SEC coverage."""

from pathlib import Path
import sys, json, time
from concurrent.futures import ThreadPoolExecutor
import yfinance as yf
import pandas as pd

root = Path(sys.argv[1])
day = sys.argv[2]
facts = root / "facts" / sys.argv[3]
dest = root / "statements" / day
dest.mkdir(exist_ok=True, parents=True)
yf.set_tz_cache_location(str(root / "yfcache"))


def fetch(pair):
    t, (cik, _) = pair
    path = dest / (t + ".json")
    if path.exists():
        return
    p = facts / ("s" + str(cik) + ".json")
    c = json.loads(p.read_text()) if p.exists() else {}
    if (
        c.get("ttm_end")
        and c["ttm_end"] >= str((pd.Timestamp(day) - pd.Timedelta(days=365)).date())
        and c.get("annual", {}).get("revenue")
    ):
        return
    try:
        y = yf.Ticker(t)
        info = y.info
        if info["symbol"] != t or info.get("financialCurrency") != "USD":
            return
        result = {}
        for frame, keys in [
            (
                y.income_stmt,
                {
                    "Total Revenue": "revenue",
                    "Operating Income": "opinc",
                    "Net Income": "netinc",
                    "Diluted EPS": "eps",
                },
            ),
            (
                y.cashflow,
                {"Operating Cash Flow": "ocf", "Capital Expenditure": "capex"},
            ),
        ]:
            for k, name in keys.items():
                if k in frame.index:
                    result[name] = {
                        str(d.date()): float(-v if name == "capex" else v)
                        for d, v in frame.loc[k].dropna().sort_index().items()
                        if str(d.date()) <= day
                    }
        if result.get("revenue"):
            path.write_text(json.dumps(result, allow_nan=False))
    except Exception as e:
        print(t, type(e).__name__)


with ThreadPoolExecutor(4) as pool:
    for pair in json.loads(
        Path(__file__).with_name("small_map.json").read_text()
    ).items():
        pool.submit(fetch, pair)
        time.sleep(0.07)
