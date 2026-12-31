"""Fetch dated quote evidence and complete recent bars independently of the long series."""

import sys, json, time, math
from pathlib import Path
from small_sources import equity_rows
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
import yfinance as yf
from sp500_screener import ETF_ASSETS, ETF_SECTORS

root = Path(sys.argv[1])
day = sys.argv[2]
out = root / "quotes" / day
out.mkdir(exist_ok=True, parents=True)
yf.set_tz_cache_location(str(root / "yfcache"))

symbols = set(equity_rows(root / "spsm.xlsx").Ticker)


def get(t):
    path = out / (t + ".json")
    if path.exists():
        return
    try:
        y = yf.Ticker(t)
        h = y.history(period="1mo", auto_adjust=True, timeout=20)
        assert str(h.index[-1].date()) == day
        cols = ["Open", "High", "Low", "Close", "Volume"]
        bars = {str(i.date()): r.tolist() for i, r in h[cols].iterrows()}
        info = {}
        if t in symbols:
            try:
                q = y.info
                if (
                    q["symbol"] == t
                    and q["currency"] == "USD"
                    and str(pd.Timestamp(q["regularMarketTime"], unit="s").date())
                    == day
                    and abs(q["regularMarketPrice"] - bars[day][3]) < 0.02
                ):
                    info = {
                        k: q.get(k)
                        for k in (
                            "sharesOutstanding",
                            "marketCap",
                            "regularMarketTime",
                            "regularMarketPrice",
                            "totalRevenue",
                            "netIncomeToCommon",
                            "operatingCashflow",
                            "freeCashflow",
                            "mostRecentQuarter",
                            "totalDebt",
                            "totalCash",
                            "trailingPE",
                        )
                    }
            except Exception:
                pass
        path.write_text(json.dumps(dict(t=t, bars=bars, info=info), allow_nan=False))
    except Exception as e:
        print(t, type(e).__name__, flush=True)


with ThreadPoolExecutor(6) as pool:
    for t in sorted(
        symbols | set(ETF_ASSETS) | set(ETF_SECTORS) | {"IJR", "IWD", "IWF", "^IRX"}
    ):
        pool.submit(get, t)
        time.sleep(0.2)
